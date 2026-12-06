import { db } from '../config/database';
import {
    klasifikasiArsip,
    jadwalRetensiArsip,
    NewKlasifikasiArsip,
    NewJadwalRetensiArsip,
    klasifikasiJraMapping,
    regulatoryRuleSets,
} from '../db/schema';
import { eq, and, like, or, sql } from 'drizzle-orm';
import { memuatTeks } from '../utils/cari-teks.js';
import { regulatoryCatalogCache } from '../utils/memory-cache.js';
import { CatalogNotReadyError, ConflictError, NotFoundError, ValidationError } from '../utils/errors';
import {
    appendRegulatoryEvents,
    type GovernanceAuditContext,
} from './regulatory-audit.service';

interface KlasifikasiTreeNode {
    id: number;
    kode: string;
    jenis: string;
    keterangan: string | null;
    kategori: string | null;
    parentKode: string | null;
    tipe: string;
    level: number;
    isActive: boolean;
    isSelectable: boolean;
    ruleSet?: any;
    children?: KlasifikasiTreeNode[];
}

const MAX_TREE_DEPTH = 16;

function buildSafeTree<T extends { kode: string; parentKode: string | null }>(
    items: T[],
    rootParent: string | null = null,
): Array<T & { children: any[] }> {
    const byParent = new Map<string | null, T[]>();
    for (const item of items) {
        const key = item.parentKode ?? null;
        const list = byParent.get(key);
        if (list) list.push(item);
        else byParent.set(key, [item]);
    }
    const visit = (parentKode: string | null, ancestors: Set<string>, depth: number): Array<T & { children: any[] }> => {
        if (depth >= MAX_TREE_DEPTH) return [];
        const children = byParent.get(parentKode) ?? [];
        const nodes: Array<T & { children: any[] }> = [];
        for (const item of children) {
            if (ancestors.has(item.kode)) continue;
            const nextAncestors = new Set(ancestors);
            nextAncestors.add(item.kode);
            nodes.push({
                ...item,
                children: visit(item.kode, nextAncestors, depth + 1),
            });
        }
        return nodes;
    };
    return visit(rootParent, new Set<string>(), 0);
}

function buildTree(items: KlasifikasiTreeNode[], parentKode: string | null = null): KlasifikasiTreeNode[] {
    return buildSafeTree(items, parentKode);
}

const RULE_SET_LIGHT_COLUMNS = {
    id: regulatoryRuleSets.id,
    instrumentType: regulatoryRuleSets.instrumentType,
    version: regulatoryRuleSets.version,
    name: regulatoryRuleSets.name,
    legalBasis: regulatoryRuleSets.legalBasis,
    regulationNumber: regulatoryRuleSets.regulationNumber,
    status: regulatoryRuleSets.status,
    effectiveFrom: regulatoryRuleSets.effectiveFrom,
    effectiveTo: regulatoryRuleSets.effectiveTo,
    sourceDocumentSha256: regulatoryRuleSets.sourceDocumentSha256,
    sourceDocumentBlobUrl: regulatoryRuleSets.sourceDocumentBlobUrl,
    metadata: regulatoryRuleSets.metadata,
};

// A requested edition other than the active one (a draft under review, or a
// past edition) is readable only by callers that pass includeInactive (the
// super_admin catalog editor). Others get the same answer as an unknown id.
async function resolveRuleSet(
    instrumentType: 'klasifikasi' | 'jra',
    ruleSetId?: string,
    executor: any = db,
    lock = false,
    includeInactive = true,
) {
    const fetchRuleSet = async () => {
        const conditions = [eq(regulatoryRuleSets.instrumentType, instrumentType)];
        if (ruleSetId) conditions.push(eq(regulatoryRuleSets.id, ruleSetId));
        if (!ruleSetId || !includeInactive) conditions.push(eq(regulatoryRuleSets.status, 'active'));
        let query = executor.select(RULE_SET_LIGHT_COLUMNS).from(regulatoryRuleSets).where(and(...conditions)).limit(1);
        if (lock) query = query.for('update');
        const [ruleSet] = await query;
        if (!ruleSet) {
            if (!ruleSetId) throw new CatalogNotReadyError();
            throw new NotFoundError(`Versi ${instrumentType}`);
        }
        return ruleSet;
    };
    if (!ruleSetId && !lock && executor === db) {
        return regulatoryCatalogCache.getOrLoad(`activeRuleSet:${instrumentType}`, fetchRuleSet);
    }
    return fetchRuleSet();
}

async function assertDraft(
    ruleSetId: string | undefined,
    instrumentType: 'klasifikasi' | 'jra',
    executor: any = db,
) {
    const ruleSet = await resolveRuleSet(instrumentType, ruleSetId, executor, true);
    if (ruleSet.status !== 'draft') {
        throw new ConflictError('Versi yang sudah dipublikasikan tidak dapat diubah. Buat atau salin versi draf terlebih dahulu.');
    }
    return ruleSet;
}

function auditSnapshot(row: Record<string, any> | null | undefined) {
    if (!row) return null;
    const {
        ruleSet: _ruleSet,
        version: _version,
        reference: _reference,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        ...snapshot
    } = row;
    return snapshot;
}

async function invalidateGovernanceEvidence(tx: any, ruleSetId: string) {
    await tx.update(regulatoryRuleSets).set({
        completenessManifest: null,
        completenessManifestSha256: null,
        completenessVerifiedAt: null,
        completenessVerifiedBy: null,
        impactReport: null,
        impactReportSha256: null,
        impactReportGeneratedAt: null,
        impactReportGeneratedBy: null,
        updatedAt: new Date(),
    }).where(and(
        eq(regulatoryRuleSets.id, ruleSetId),
        eq(regulatoryRuleSets.status, 'draft'),
    ));
}

function presentMasterRuleSet(ruleSet: any) {
    // Catalog rows repeat this summary. Full publication evidence belongs to
    // the rule-set detail endpoint; repeating its impact report for every item
    // makes the seeded catalogs exceed the serverless response-size limit.
    const identifierSemantics = ruleSet.metadata?.identifierSemantics;
    return {
        id: ruleSet.id,
        instrumentType: ruleSet.instrumentType,
        version: ruleSet.version,
        name: ruleSet.name,
        legalBasis: ruleSet.legalBasis,
        regulationNumber: ruleSet.regulationNumber,
        status: ruleSet.status,
        effectiveFrom: ruleSet.effectiveFrom,
        effectiveTo: ruleSet.effectiveTo,
        sourceDocumentSha256: ruleSet.sourceDocumentSha256,
        sourceDocumentStored: Boolean(ruleSet.sourceDocumentBlobUrl),
        metadata: typeof identifierSemantics === 'string' && identifierSemantics.length <= 1000
            ? { identifierSemantics }
            : {},
    };
}

function withRuleSet<T extends Record<string, any>>(rows: T[], ruleSet: any) {
    const presentedRuleSet = presentMasterRuleSet(ruleSet);
    return rows.map(row => ({
        ...row,
        version: ruleSet.version,
        reference: ruleSet.legalBasis,
        ruleSet: presentedRuleSet,
    }));
}

class KlasifikasiService {
    async getAll(filters: {
        tipe?: string;
        search?: string;
        activeOnly?: boolean;
        ruleSetId?: string;
        organizationalScope?: 'kementerian' | 'kanwil' | 'kantah';
        includeInactive?: boolean;
    } = {}) {
        const scope = filters.organizationalScope || 'kementerian';
        const cacheable = !filters.search && !filters.ruleSetId && filters.activeOnly !== false && !filters.includeInactive;
        const load = async () => {
            const ruleSet = await resolveRuleSet('klasifikasi', filters.ruleSetId, db, false, filters.includeInactive ?? false);
            const conditions = [
                eq(klasifikasiArsip.ruleSetId, ruleSet.id),
                eq(klasifikasiArsip.organizationalScope, scope),
            ];
            if (filters.tipe) conditions.push(eq(klasifikasiArsip.tipe, filters.tipe));
            if (filters.activeOnly !== false) conditions.push(eq(klasifikasiArsip.isActive, true));
            if (filters.search) {
                conditions.push(or(
                    memuatTeks(klasifikasiArsip.kode, filters.search, { pekaHuruf: true }),
                    memuatTeks(klasifikasiArsip.jenis, filters.search, { pekaHuruf: true }),
                )!);
            }
            const rows = await db.select().from(klasifikasiArsip)
                .where(and(...conditions)).orderBy(klasifikasiArsip.kode);
            return withRuleSet(rows, ruleSet);
        };
        if (cacheable) {
            return regulatoryCatalogCache.getOrLoad(`klasifikasi:all:${scope}:${filters.tipe ?? '*'}`, load);
        }
        return load();
    }

    async getTree(
        tipe?: string,
        ruleSetId?: string,
        organizationalScope: 'kementerian' | 'kanwil' | 'kantah' = 'kementerian',
        includeInactive = false,
    ) {
        const build = async () => {
            const flatData = await this.getAll({ tipe, ruleSetId, organizationalScope, activeOnly: true, includeInactive });
            return buildTree(flatData as KlasifikasiTreeNode[], null);
        };
        if (!ruleSetId && !includeInactive) {
            return regulatoryCatalogCache.getOrLoad(`klasifikasi:tree:${organizationalScope}:${tipe ?? '*'}`, build);
        }
        return build();
    }

    async getByKode(
        kode: string,
        ruleSetId?: string,
        organizationalScope: 'kementerian' | 'kanwil' | 'kantah' = 'kementerian',
        includeInactive = false,
    ) {
        const ruleSet = await resolveRuleSet('klasifikasi', ruleSetId, db, false, includeInactive);
        const matches = await db.select().from(klasifikasiArsip).where(and(
            eq(klasifikasiArsip.ruleSetId, ruleSet.id),
            eq(klasifikasiArsip.organizationalScope, organizationalScope),
            eq(klasifikasiArsip.kode, kode),
        )).limit(2);
        if (matches.length > 1) {
            throw new ConflictError('Kode klasifikasi tidak unik pada lingkup ini. Gunakan ID/source record butir resmi.');
        }
        const [item] = matches;
        return item ? withRuleSet([item], ruleSet)[0] : null;
    }

    async getChildren(
        parentKode: string,
        ruleSetId?: string,
        organizationalScope: 'kementerian' | 'kanwil' | 'kantah' = 'kementerian',
        includeInactive = false,
    ) {
        const ruleSet = await resolveRuleSet('klasifikasi', ruleSetId, db, false, includeInactive);
        const rows = await db.select().from(klasifikasiArsip).where(and(
            eq(klasifikasiArsip.ruleSetId, ruleSet.id),
            eq(klasifikasiArsip.organizationalScope, organizationalScope),
            eq(klasifikasiArsip.parentKode, parentKode),
            eq(klasifikasiArsip.isActive, true),
        )).orderBy(klasifikasiArsip.kode);
        return withRuleSet(rows, ruleSet);
    }

    async create(data: NewKlasifikasiArsip, auditContext: GovernanceAuditContext = {}) {
        if (data.parentKode && data.parentKode === data.kode) {
            throw new ValidationError('Kode induk tidak boleh merujuk kode sendiri.');
        }
        return db.transaction(async (tx: any) => {
            const ruleSet = await assertDraft(data.ruleSetId, 'klasifikasi', tx);
            const [created] = await tx.insert(klasifikasiArsip)
                .values({ ...data, ruleSetId: ruleSet.id }).returning();
            await invalidateGovernanceEvidence(tx, ruleSet.id);
            await appendRegulatoryEvents(tx, [{
                ruleSetId: ruleSet.id,
                instrumentType: 'klasifikasi',
                entityType: 'item',
                itemId: created.id,
                itemCode: created.kode,
                action: 'create',
                before: null,
                after: auditSnapshot(created),
                reason: auditContext.reason || 'Menambahkan butir klasifikasi pada draft.',
            }], auditContext);
            return withRuleSet([created], ruleSet)[0];
        });
    }

    async updateById(
        id: number,
        data: Partial<NewKlasifikasiArsip>,
        auditContext: GovernanceAuditContext = {},
    ) {
        return db.transaction(async (tx: any) => {
            const ruleSet = await assertDraft(data.ruleSetId, 'klasifikasi', tx);
            const [before] = await tx.select().from(klasifikasiArsip).where(and(
                eq(klasifikasiArsip.id, id), eq(klasifikasiArsip.ruleSetId, ruleSet.id),
            )).limit(1).for('update');
            if (!before) return null;
            const nextKode = data.kode ?? before.kode;
            const nextParent = data.parentKode !== undefined ? data.parentKode : before.parentKode;
            if (nextParent && nextParent === nextKode) {
                throw new ValidationError('Kode induk tidak boleh merujuk kode sendiri.');
            }
            const [updated] = await tx.update(klasifikasiArsip)
                .set({ ...data, ruleSetId: ruleSet.id, contentHash: null, updatedAt: new Date() })
                .where(and(eq(klasifikasiArsip.id, id), eq(klasifikasiArsip.ruleSetId, ruleSet.id)))
                .returning();
            await invalidateGovernanceEvidence(tx, ruleSet.id);
            await appendRegulatoryEvents(tx, [{
                ruleSetId: ruleSet.id,
                instrumentType: 'klasifikasi',
                entityType: 'item',
                itemId: id,
                itemCode: updated.kode,
                action: 'update',
                before: auditSnapshot(before),
                after: auditSnapshot(updated),
                reason: auditContext.reason || 'Mengubah butir klasifikasi pada draft.',
            }], auditContext);
            return withRuleSet([updated], ruleSet)[0];
        });
    }

    async update(_kode: string, _data: Partial<NewKlasifikasiArsip>) {
        throw new ConflictError('Mutasi berdasarkan kode dinonaktifkan. Gunakan updateById agar audit item tidak ambigu.');
    }

    async delete(_kode: string, _ruleSetId?: string) {
        throw new ConflictError('Mutasi berdasarkan kode dinonaktifkan. Gunakan deleteById agar audit item tidak ambigu.');
    }

    async deleteById(id: number, ruleSetId?: string, auditContext: GovernanceAuditContext = {}) {
        return db.transaction(async (tx: any) => {
            const ruleSet = await assertDraft(ruleSetId, 'klasifikasi', tx);
            const [before] = await tx.select().from(klasifikasiArsip).where(and(
                eq(klasifikasiArsip.id, id), eq(klasifikasiArsip.ruleSetId, ruleSet.id),
            )).limit(1).for('update');
            if (!before) return null;
            const [deleted] = await tx.update(klasifikasiArsip)
                .set({ isActive: false, isSelectable: false, contentHash: null, updatedAt: new Date() })
                .where(and(eq(klasifikasiArsip.id, id), eq(klasifikasiArsip.ruleSetId, ruleSet.id)))
                .returning();
            await invalidateGovernanceEvidence(tx, ruleSet.id);
            await appendRegulatoryEvents(tx, [{
                ruleSetId: ruleSet.id,
                instrumentType: 'klasifikasi',
                entityType: 'item',
                itemId: id,
                itemCode: deleted.kode,
                action: 'deactivate',
                before: auditSnapshot(before),
                after: auditSnapshot(deleted),
                reason: auditContext.reason || 'Menonaktifkan butir klasifikasi pada draft.',
            }], auditContext);
            return withRuleSet([deleted], ruleSet)[0];
        });
    }

    async getStats(
        ruleSetId?: string,
        includeInactive = false,
        organizationalScope: 'kementerian' | 'kanwil' | 'kantah' = 'kementerian',
    ) {
        const compute = async () => {
            const ruleSet = await resolveRuleSet('klasifikasi', ruleSetId, db, false, includeInactive);
            const aggRows = await db
                .select({
                    total: sql<number>`count(*)::int`,
                    fasilitatif: sql<number>`count(*) FILTER (WHERE ${klasifikasiArsip.tipe} = 'fasilitatif')::int`,
                    substantif: sql<number>`count(*) FILTER (WHERE ${klasifikasiArsip.tipe} = 'substantif')::int`,
                    rootFasilitatif: sql<number>`count(*) FILTER (WHERE ${klasifikasiArsip.tipe} = 'fasilitatif' AND ${klasifikasiArsip.level} = 0)::int`,
                    rootSubstantif: sql<number>`count(*) FILTER (WHERE ${klasifikasiArsip.tipe} = 'substantif' AND ${klasifikasiArsip.level} = 0)::int`,
                })
                .from(klasifikasiArsip)
                .where(and(
                    eq(klasifikasiArsip.ruleSetId, ruleSet.id),
                    eq(klasifikasiArsip.organizationalScope, organizationalScope),
                    eq(klasifikasiArsip.isActive, true),
                ));
            const [agg] = aggRows;
            if (typeof agg?.total === 'number') {
                return {
                    total: agg.total,
                    fasilitatif: agg.fasilitatif ?? 0,
                    substantif: agg.substantif ?? 0,
                    rootFasilitatif: agg.rootFasilitatif ?? 0,
                    rootSubstantif: agg.rootSubstantif ?? 0,
                    ruleSet: presentMasterRuleSet(ruleSet),
                };
            }
            const rawItems = aggRows as unknown as Array<{ tipe?: string; level?: number }>;
            const fasilitatif = rawItems.filter(i => i.tipe === 'fasilitatif');
            const substantif = rawItems.filter(i => i.tipe === 'substantif');
            return {
                total: rawItems.length,
                fasilitatif: fasilitatif.length,
                substantif: substantif.length,
                rootFasilitatif: fasilitatif.filter(i => i.level === 0).length,
                rootSubstantif: substantif.filter(i => i.level === 0).length,
                ruleSet: presentMasterRuleSet(ruleSet),
            };
        };
        if (!ruleSetId && !includeInactive) {
            return regulatoryCatalogCache.getOrLoad(`klasifikasi:stats:${organizationalScope}`, compute);
        }
        return compute();
    }
}

class JRAService {
    async getAll(filters: {
        tipe?: string; search?: string; activeOnly?: boolean; ruleSetId?: string; includeInactive?: boolean;
    } = {}) {
        const cacheable = !filters.search && !filters.ruleSetId && filters.activeOnly !== false && !filters.includeInactive;
        const load = async () => {
            const ruleSet = await resolveRuleSet('jra', filters.ruleSetId, db, false, filters.includeInactive ?? false);
            const conditions = [eq(jadwalRetensiArsip.ruleSetId, ruleSet.id)];
            if (filters.tipe) conditions.push(eq(jadwalRetensiArsip.tipe, filters.tipe));
            if (filters.activeOnly !== false) conditions.push(eq(jadwalRetensiArsip.isActive, true));
            if (filters.search) {
                conditions.push(or(
                    memuatTeks(jadwalRetensiArsip.kode, filters.search, { pekaHuruf: true }),
                    memuatTeks(jadwalRetensiArsip.uraian, filters.search, { pekaHuruf: true }),
                )!);
            }
            const rows = await db.select().from(jadwalRetensiArsip)
                .where(and(...conditions)).orderBy(jadwalRetensiArsip.kode);
            return withRuleSet(rows, ruleSet);
        };
        if (cacheable) {
            return regulatoryCatalogCache.getOrLoad(`jra:all:${filters.tipe ?? '*'}`, load);
        }
        return load();
    }

    async getTree(tipe?: string, ruleSetId?: string, includeInactive = false) {
        const flatData = await this.getAll({ tipe, ruleSetId, activeOnly: true, includeInactive });
        return buildSafeTree(flatData as Array<{ kode: string; parentKode: string | null }>, null);
    }

    async getByKode(kode: string, ruleSetId?: string, includeInactive = false) {
        const ruleSet = await resolveRuleSet('jra', ruleSetId, db, false, includeInactive);
        const [item] = await db.select().from(jadwalRetensiArsip).where(and(
            eq(jadwalRetensiArsip.ruleSetId, ruleSet.id),
            eq(jadwalRetensiArsip.kode, kode),
        )).limit(1);
        return item ? withRuleSet([item], ruleSet)[0] : null;
    }

    async create(data: NewJadwalRetensiArsip, auditContext: GovernanceAuditContext = {}) {
        if (data.parentKode && data.parentKode === data.kode) {
            throw new ValidationError('Kode induk tidak boleh merujuk kode sendiri.');
        }
        return db.transaction(async (tx: any) => {
            const ruleSet = await assertDraft(data.ruleSetId, 'jra', tx);
            const [created] = await tx.insert(jadwalRetensiArsip)
                .values({ ...data, ruleSetId: ruleSet.id }).returning();
            await invalidateGovernanceEvidence(tx, ruleSet.id);
            await appendRegulatoryEvents(tx, [{
                ruleSetId: ruleSet.id,
                instrumentType: 'jra',
                entityType: 'item',
                itemId: created.id,
                itemCode: created.kode,
                action: 'create',
                before: null,
                after: auditSnapshot(created),
                reason: auditContext.reason || 'Menambahkan butir JRA pada draft.',
            }], auditContext);
            return withRuleSet([created], ruleSet)[0];
        });
    }

    async updateById(
        id: number,
        data: Partial<NewJadwalRetensiArsip>,
        auditContext: GovernanceAuditContext = {},
    ) {
        return db.transaction(async (tx: any) => {
            const ruleSet = await assertDraft(data.ruleSetId, 'jra', tx);
            const [before] = await tx.select().from(jadwalRetensiArsip).where(and(
                eq(jadwalRetensiArsip.id, id), eq(jadwalRetensiArsip.ruleSetId, ruleSet.id),
            )).limit(1).for('update');
            if (!before) return null;
            const nextKode = data.kode ?? before.kode;
            const nextParent = data.parentKode !== undefined ? data.parentKode : before.parentKode;
            if (nextParent && nextParent === nextKode) {
                throw new ValidationError('Kode induk tidak boleh merujuk kode sendiri.');
            }
            const [updated] = await tx.update(jadwalRetensiArsip)
                .set({ ...data, ruleSetId: ruleSet.id, contentHash: null, updatedAt: new Date() })
                .where(and(eq(jadwalRetensiArsip.id, id), eq(jadwalRetensiArsip.ruleSetId, ruleSet.id)))
                .returning();
            await invalidateGovernanceEvidence(tx, ruleSet.id);
            await appendRegulatoryEvents(tx, [{
                ruleSetId: ruleSet.id,
                instrumentType: 'jra',
                entityType: 'item',
                itemId: id,
                itemCode: updated.kode,
                action: 'update',
                before: auditSnapshot(before),
                after: auditSnapshot(updated),
                reason: auditContext.reason || 'Mengubah butir JRA pada draft.',
            }], auditContext);
            return withRuleSet([updated], ruleSet)[0];
        });
    }

    async update(_kode: string, _data: Partial<NewJadwalRetensiArsip>) {
        throw new ConflictError('Mutasi berdasarkan kode dinonaktifkan. Gunakan updateById agar audit item tidak ambigu.');
    }

    async delete(_kode: string, _ruleSetId?: string) {
        throw new ConflictError('Mutasi berdasarkan kode dinonaktifkan. Gunakan deleteById agar audit item tidak ambigu.');
    }

    async deleteById(id: number, ruleSetId?: string, auditContext: GovernanceAuditContext = {}) {
        return db.transaction(async (tx: any) => {
            const ruleSet = await assertDraft(ruleSetId, 'jra', tx);
            const [before] = await tx.select().from(jadwalRetensiArsip).where(and(
                eq(jadwalRetensiArsip.id, id), eq(jadwalRetensiArsip.ruleSetId, ruleSet.id),
            )).limit(1).for('update');
            if (!before) return null;
            const [deleted] = await tx.update(jadwalRetensiArsip)
                .set({ isActive: false, isSelectable: false, contentHash: null, updatedAt: new Date() })
                .where(and(eq(jadwalRetensiArsip.id, id), eq(jadwalRetensiArsip.ruleSetId, ruleSet.id)))
                .returning();
            await invalidateGovernanceEvidence(tx, ruleSet.id);
            await appendRegulatoryEvents(tx, [{
                ruleSetId: ruleSet.id,
                instrumentType: 'jra',
                entityType: 'item',
                itemId: id,
                itemCode: deleted.kode,
                action: 'deactivate',
                before: auditSnapshot(before),
                after: auditSnapshot(deleted),
                reason: auditContext.reason || 'Menonaktifkan butir JRA pada draft.',
            }], auditContext);
            return withRuleSet([deleted], ruleSet)[0];
        });
    }
}

export const klasifikasiService = new KlasifikasiService();
export const jraService = new JRAService();

class MappingService {
    private async activeRuleSets() {
        const [classification, retention] = await Promise.all([
            resolveRuleSet('klasifikasi'),
            resolveRuleSet('jra'),
        ]);
        return { classification, retention };
    }

    async getAllMappings() {
        return regulatoryCatalogCache.getOrLoad('mapping:all', async () => {
            const { classification, retention } = await this.activeRuleSets();
            return db.select().from(klasifikasiJraMapping).where(and(
                eq(klasifikasiJraMapping.klasifikasiRuleSetId, classification.id),
                eq(klasifikasiJraMapping.jraRuleSetId, retention.id),
                eq(klasifikasiJraMapping.isActive, true),
            )).orderBy(klasifikasiJraMapping.tema);
        });
    }

    async getSuggestedJRA(klasifikasiKode: string) {
        const normalizedKey = klasifikasiKode.trim();
        return regulatoryCatalogCache.getOrLoad(`mapping:suggest:${normalizedKey}`, async () => {
            const { classification, retention } = await this.activeRuleSets();
            const prefix = this.extractPrefix(normalizedKey);
            const lookup = async (candidate: string) => db.select().from(klasifikasiJraMapping).where(and(
                eq(klasifikasiJraMapping.klasifikasiRuleSetId, classification.id),
                eq(klasifikasiJraMapping.jraRuleSetId, retention.id),
                eq(klasifikasiJraMapping.klasifikasiPrefix, candidate),
                eq(klasifikasiJraMapping.isActive, true),
            ));
            let mappings = await lookup(prefix);
            const rootPrefix = normalizedKey.split('.')[0];
            if (mappings.length === 0 && rootPrefix !== prefix) mappings = await lookup(rootPrefix);
            if (mappings.length === 0) return { mappings: [], suggestedJRA: [] };
            return this.fetchJRAByPrefixes(mappings, retention);
        });
    }

    private async fetchJRAByPrefixes(mappings: any[], ruleSet: any) {
        const prefixes = [...new Set(mappings.map((mapping) => String(mapping.jraPrefix || '').trim()).filter(Boolean))];
        const rows = prefixes.length > 0
            ? await db.select().from(jadwalRetensiArsip).where(and(
                eq(jadwalRetensiArsip.ruleSetId, ruleSet.id),
                // Prefixes represent complete code segments. Without the dot
                // boundary, the S.VI recommendation also returned S.VII,
                // which could lead an archivist to select an unrelated JRA.
                or(...prefixes.flatMap((prefix) => [
                    eq(jadwalRetensiArsip.kode, prefix),
                    like(jadwalRetensiArsip.kode, `${prefix}.%`),
                ])),
                eq(jadwalRetensiArsip.isActive, true),
            )).orderBy(jadwalRetensiArsip.kode)
            : [];
        const uniqueJRA = withRuleSet(rows, ruleSet);
        return {
            mappings: mappings.map(mapping => ({
                tema: mapping.tema,
                klasifikasiPrefix: mapping.klasifikasiPrefix,
                jraPrefix: mapping.jraPrefix,
                keterangan: mapping.keterangan,
            })),
            suggestedJRA: uniqueJRA,
        };
    }

    private extractPrefix(kode: string): string {
        if (kode.startsWith('TU.02')) return 'TU.02';
        return kode.split('.')[0];
    }
}

export const mappingService = new MappingService();
export default klasifikasiService;
