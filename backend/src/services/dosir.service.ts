import { db } from '../config/database';
import { auditLog, dosir, dosirSuratMasuk, dosirSuratKeluar, dosirRangkaian, dosirArsip, suratMasuk, suratKeluar, Dosir } from '../db/schema';
import { eq, and, desc, asc, ilike, or, sql, inArray, exists } from 'drizzle-orm';
import { cocokTeksCari } from '../utils/cari-teks.js';
import { klasifikasiInSql } from './access/visibility-spec.js';
import { SURAT_KELUAR_KOLOM_DAFTAR, SURAT_MASUK_KOLOM_DAFTAR } from './access/kolom-rekaman.js';
import {
    scopedRecordByIdWhere,
    type RecordUnitScope,
} from '../utils/record-unit-scope.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import { ConflictError, ValidationError } from '../utils/errors';
import { jakartaYearMonth } from '../utils/jakarta-date.js';
import { pastikanBelumBerubah } from '../utils/versi-rekaman.js';

interface CreateDosirInput {
    unitKerjaId: string;
    /** Tanpa kode, server membuat kode berikutnya untuk unit itu. */
    kode?: string;
    judul: string;
    deskripsi?: string;
    kategori?: string;
    tanggalMulai?: string;
    createdBy?: string;
}

interface UpdateDosirInput {
    judul?: string;
    deskripsi?: string;
    status?: string;
    kategori?: string;
    tanggalMulai?: string | null;
    tanggalSelesai?: string | null;
    /** updatedAt yang dimuat formulir; perubahan orang lain sejak itu ditolak 409. */
    expectedUpdatedAt?: Date;
}

interface DosirFilters {
    /** null is the explicit all-unit scope reserved for super_admin. */
    unitKerjaId?: RecordUnitScope;
    status?: string;
    kategori?: string;
    search?: string;
    limit?: number;
    offset?: number;
    securityClassifications?: string[] | null;
}

// Linked surat that is soft-deleted or outside the caller's classes is never
// read, counted, linked, or unlinked through a dosir. Omitted classes fail
// closed; null (super_admin) means every recognized class.
function suratMasukTerlihat(classes: string[] | null | undefined) {
    return and(
        sql`${suratMasuk.isDeleted} IS NOT TRUE`,
        klasifikasiInSql(suratMasuk.sifatSurat, classes === undefined ? [] : classes),
    );
}

// Legacy surat keluar without a classification is treated as terbatas.
function suratKeluarTerlihat(classes: string[] | null | undefined) {
    return and(
        sql`${suratKeluar.isDeleted} IS NOT TRUE`,
        klasifikasiInSql(sql`coalesce(${suratKeluar.klasifikasiKeamanan}, 'terbatas')`, classes === undefined ? [] : classes),
    );
}

// Dosir dihapus permanen; kodenya tetap tercatat di audit_log (after pada
// 'create', before pada 'delete'). Kode yang pernah dipakai unit tidak
// dibagikan lagi agar satu kode tidak merujuk dua dosir di jejak audit.
// Perlindungan ini bergantung pada baris audit: dosir yang dihapus tanpa
// meninggalkan baris audit (mis. sebelum jejak audit hapus ada) tidak
// terlihat di sini, sehingga nomornya masih dapat dibagikan satu kali.
const kodeDiAudit = sql<string | null>`coalesce(${auditLog.changes}->'after'->>'kode', ${auditLog.changes}->'before'->>'kode')`;
const unitDiAudit = sql<string | null>`coalesce(${auditLog.changes}->'after'->>'unitKerjaId', ${auditLog.changes}->'before'->>'unitKerjaId')`;

/** Kode dosir unit (yang masih ada atau sudah dihapus) yang diawali `awalan`, tanpa membedakan huruf besar. */
async function kodeDosirTerpakai(
    executor: Pick<typeof db, 'select'>,
    unitKerjaId: string,
    awalan: string,
): Promise<string[]> {
    const masihAda = await executor
        .select({ kode: dosir.kode })
        .from(dosir)
        .where(and(
            eq(dosir.unitKerjaId, unitKerjaId),
            sql`starts_with(lower(${dosir.kode}), lower(${awalan}))`,
        ));
    const tercatat = await executor
        .select({ kode: kodeDiAudit })
        .from(auditLog)
        .where(and(
            eq(auditLog.entityType, 'dosir'),
            inArray(auditLog.action, ['create', 'delete']),
            sql`${unitDiAudit} = ${unitKerjaId}`,
            sql`starts_with(lower(${kodeDiAudit}), lower(${awalan}))`,
        ));
    return [...masihAda, ...tercatat]
        .map((baris) => baris.kode)
        .filter((kode): kode is string => typeof kode === 'string');
}

/** UNIT-TAHUN-NNN dengan nomor setelah nomor terbesar yang pernah dipakai unit pada tahun berjalan. */
async function kodeDosirBerikutnya(executor: Pick<typeof db, 'select'>, unitKerjaId: string): Promise<string> {
    const awalan = `${unitKerjaId}-${jakartaYearMonth().year}-`;
    let terbesar = 0;
    for (const kode of await kodeDosirTerpakai(executor, unitKerjaId, awalan)) {
        const nomor = kode.slice(awalan.length);
        if (/^\d+$/.test(nomor)) terbesar = Math.max(terbesar, Number(nomor));
    }
    return `${awalan}${String(terbesar + 1).padStart(3, '0')}`;
}

export function pesanKodeDosirTerpakai(kode: string): string {
    return `Kode dosir ${kode} sudah pernah dipakai di unit kerja ini. Silakan coba lagi.`;
}

export async function findAccessibleDosir(
    id: string,
    unitScope: RecordUnitScope,
    executor: Pick<typeof db, 'select'> = db,
    lockForUpdate = false,
) {
    const query = executor
        .select()
        .from(dosir)
        .where(scopedRecordByIdWhere(
            dosir.id,
            id,
            dosir.unitKerjaId,
            unitScope,
        ))
        .limit(1);

    const [result] = await (lockForUpdate ? query.for('update') : query);

    return result || null;
}

export const dosirService = {
    /**
     * Create a new dosir (case file)
     */
    async create(data: CreateDosirInput, auditContext?: CriticalAuditContext) {
        return db.transaction(async (tx) => {
        // Tanpa indeks unik, kode dibagikan berurutan di bawah kunci per unit
        // sampai transaksi selesai.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`simsa:dosir-kode:${data.unitKerjaId}`}, 0))`);
        const kodeDiminta = data.kode?.trim();
        let kode: string;
        // API tidak pernah menerima kode pilihan klien (skema membuangnya);
        // penolakan 409 ini menjaga pemanggil layanan langsung.
        if (kodeDiminta) {
            const sama = (await kodeDosirTerpakai(tx, data.unitKerjaId, kodeDiminta))
                .some((terpakai) => terpakai.toLowerCase() === kodeDiminta.toLowerCase());
            if (sama) throw new ConflictError(pesanKodeDosirTerpakai(kodeDiminta));
            kode = kodeDiminta;
        } else {
            kode = await kodeDosirBerikutnya(tx, data.unitKerjaId);
        }
        const [newDosir] = await tx.insert(dosir).values({
            unitKerjaId: data.unitKerjaId,
            kode,
            judul: data.judul,
            deskripsi: data.deskripsi || null,
            kategori: data.kategori || null,
            tanggalMulai: data.tanggalMulai || null,
            createdBy: data.createdBy || null,
        }).returning();
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'create',
                entityType: 'dosir',
                entityId: newDosir.id,
                changes: { after: newDosir },
            }, tx);
        }
        return newDosir;
        });
    },

    /**
     * Update dosir details
     */
    async update(
        id: string,
        data: UpdateDosirInput,
        unitScope: RecordUnitScope,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
        // Serialize partial edits so validation uses the latest committed pair.
        const before = await findAccessibleDosir(id, unitScope, tx, true);
        if (!before) return undefined;
        const { expectedUpdatedAt, ...perubahan } = data;
        // Baris sudah dikunci: perubahan orang lain sejak formulir dibuka tidak ditimpa.
        pastikanBelumBerubah(before.updatedAt, expectedUpdatedAt);
        const start = perubahan.tanggalMulai === undefined ? before.tanggalMulai : perubahan.tanggalMulai;
        const end = perubahan.tanggalSelesai === undefined ? before.tanggalSelesai : perubahan.tanggalSelesai;
        if (start && end && end < start) {
            throw new ValidationError('Tanggal selesai tidak boleh sebelum tanggal mulai.');
        }
        const [updated] = await tx.update(dosir)
            .set({
                ...perubahan,
                updatedAt: new Date(),
            })
            .where(scopedRecordByIdWhere(
                dosir.id,
                id,
                dosir.unitKerjaId,
                unitScope,
            ))
            .returning();
        if (updated && auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'dosir',
                entityId: id,
                changes: { before, after: updated, fields: Object.keys(perubahan) },
            }, tx);
        }
        return updated;
        });
    },

    /**
     * Delete dosir (cascade deletes junction table entries)
     */
    async delete(id: string, unitScope: RecordUnitScope, auditContext?: CriticalAuditContext) {
        return db.transaction(async (tx) => {
        // Kunci baris dosir agar tidak ada tautan baru di antara pencatatan dan penghapusan.
        const before = await findAccessibleDosir(id, unitScope, tx, true);
        if (!before) return null;
        // FK cascade ikut menghapus semua tautan, termasuk ke surat yang tidak
        // terlihat oleh penghapus. Semuanya dicatat di audit agar bisa dipulihkan.
        const tautanMasuk = await tx
            .select({ suratMasukId: dosirSuratMasuk.suratMasukId, addedAt: dosirSuratMasuk.addedAt, notes: dosirSuratMasuk.notes })
            .from(dosirSuratMasuk)
            .where(eq(dosirSuratMasuk.dosirId, id));
        const tautanKeluar = await tx
            .select({ suratKeluarId: dosirSuratKeluar.suratKeluarId, addedAt: dosirSuratKeluar.addedAt, notes: dosirSuratKeluar.notes })
            .from(dosirSuratKeluar)
            .where(eq(dosirSuratKeluar.dosirId, id));
        // Tautan ke alur surat dan berkas arsip ikut terhapus oleh FK cascade yang sama.
        const tautanRangkaian = await tx
            .select({ rangkaianId: dosirRangkaian.rangkaianId, addedAt: dosirRangkaian.addedAt, notes: dosirRangkaian.notes })
            .from(dosirRangkaian)
            .where(eq(dosirRangkaian.dosirId, id));
        const tautanArsip = await tx
            .select({ arsipId: dosirArsip.arsipId, addedAt: dosirArsip.addedAt, notes: dosirArsip.notes })
            .from(dosirArsip)
            .where(eq(dosirArsip.dosirId, id));
        const [deleted] = await tx
            .delete(dosir)
            .where(scopedRecordByIdWhere(
                dosir.id,
                id,
                dosir.unitKerjaId,
                unitScope,
            ))
            .returning();

        if (deleted && auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'delete',
                entityType: 'dosir',
                entityId: id,
                changes: { before, tautanTerhapus: { masuk: tautanMasuk, keluar: tautanKeluar, rangkaian: tautanRangkaian, arsip: tautanArsip } },
            }, tx);
        }
        return deleted || null;
        });
    },

    /**
     * Get single dosir by ID with linked surat
     */
    async getById(
        id: string,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
    ) {
        const result = await findAccessibleDosir(id, unitScope);
        if (!result) return null;

        // Get linked surat masuk and keluar concurrently (metadata projection only; content columns stay gated)
        const [linkedMasuk, linkedKeluar] = await Promise.all([
            db
                .select({
                    link: dosirSuratMasuk,
                    surat: SURAT_MASUK_KOLOM_DAFTAR,
                    hasFile: sql<boolean>`(${suratMasuk.filePath} IS NOT NULL AND length(btrim(${suratMasuk.filePath})) > 0)`,
                })
                .from(dosirSuratMasuk)
                .innerJoin(suratMasuk, eq(dosirSuratMasuk.suratMasukId, suratMasuk.id))
                .where(and(
                    eq(dosirSuratMasuk.dosirId, id),
                    eq(suratMasuk.unitKerjaId, result.unitKerjaId),
                    suratMasukTerlihat(securityClassifications),
                ))
                .orderBy(desc(dosirSuratMasuk.addedAt))
                .limit(500),
            db
                .select({
                    link: dosirSuratKeluar,
                    surat: SURAT_KELUAR_KOLOM_DAFTAR,
                    hasFile: sql<boolean>`(${suratKeluar.filePath} IS NOT NULL AND length(btrim(${suratKeluar.filePath})) > 0)`,
                })
                .from(dosirSuratKeluar)
                .innerJoin(suratKeluar, eq(dosirSuratKeluar.suratKeluarId, suratKeluar.id))
                .where(and(
                    eq(dosirSuratKeluar.dosirId, id),
                    eq(suratKeluar.unitKerjaId, result.unitKerjaId),
                    suratKeluarTerlihat(securityClassifications),
                ))
                .orderBy(desc(dosirSuratKeluar.addedAt))
                .limit(500),
        ]);

        return {
            ...result,
            suratMasuk: linkedMasuk.map(l => ({
                ...l.surat,
                ...(l.hasFile !== undefined ? { hasFile: Boolean(l.hasFile) } : {}),
                addedAt: l.link.addedAt,
                notes: l.link.notes,
            })),
            suratKeluar: linkedKeluar.map(l => ({
                ...l.surat,
                ...(l.hasFile !== undefined ? { hasFile: Boolean(l.hasFile) } : {}),
                addedAt: l.link.addedAt,
                notes: l.link.notes,
            })),
        };
    },

    /**
     * Resolve only the metadata needed for batched authorization checks.
     * This avoids loading every linked surat when a caller merely needs to
     * filter tunjuk-silang results.
     */
    async getAccessMetadata(ids: string[], unitScope: RecordUnitScope) {
        const uniqueIds = [...new Set(ids)];
        if (uniqueIds.length === 0) return [];

        return db
            .select({
                id: dosir.id,
                unitKerjaId: dosir.unitKerjaId,
                status: dosir.status,
            })
            .from(dosir)
            .where(and(
                inArray(dosir.id, uniqueIds),
                unitScope === null ? undefined : eq(dosir.unitKerjaId, unitScope),
            ));
    },

    /**
     * Get all dosir with filters
     */
    async getAll(filters: DosirFilters = {}) {
        const { unitKerjaId, status, kategori, search, limit = 50, offset = 0, securityClassifications } = filters;

        let query = db.select().from(dosir);
        const conditions = [];

        if (unitKerjaId !== undefined && unitKerjaId !== null) {
            conditions.push(eq(dosir.unitKerjaId, unitKerjaId));
        }
        if (status) conditions.push(eq(dosir.status, status));
        if (kategori) conditions.push(eq(dosir.kategori, kategori));
        if (search) {
            conditions.push(
                or(
                    cocokTeksCari(dosir.judul, search),
                    cocokTeksCari(dosir.kode, search),
                    cocokTeksCari(dosir.deskripsi, search)
                )
            );
        }

        if (conditions.length > 0) {
            query = query.where(and(...conditions)) as typeof query;
        }

        const results = await query
            .orderBy(desc(dosir.createdAt))
            .limit(limit)
            .offset(offset);

        // Get surat counts for each dosir, using the same predicate as getById
        const dosirIds = results.map(d => d.id);

        const [masukCounts, keluarCounts] = dosirIds.length > 0
            ? await Promise.all([
                db
                    .select({
                        dosirId: dosirSuratMasuk.dosirId,
                        count: sql<number>`count(*)::int`.as('count'),
                    })
                    .from(dosirSuratMasuk)
                    .innerJoin(dosir, eq(dosirSuratMasuk.dosirId, dosir.id))
                    .innerJoin(suratMasuk, eq(dosirSuratMasuk.suratMasukId, suratMasuk.id))
                    .where(and(
                        inArray(dosirSuratMasuk.dosirId, dosirIds),
                        eq(suratMasuk.unitKerjaId, dosir.unitKerjaId),
                        suratMasukTerlihat(securityClassifications),
                    ))
                    .groupBy(dosirSuratMasuk.dosirId),
                db
                    .select({
                        dosirId: dosirSuratKeluar.dosirId,
                        count: sql<number>`count(*)::int`.as('count'),
                    })
                    .from(dosirSuratKeluar)
                    .innerJoin(dosir, eq(dosirSuratKeluar.dosirId, dosir.id))
                    .innerJoin(suratKeluar, eq(dosirSuratKeluar.suratKeluarId, suratKeluar.id))
                    .where(and(
                        inArray(dosirSuratKeluar.dosirId, dosirIds),
                        eq(suratKeluar.unitKerjaId, dosir.unitKerjaId),
                        suratKeluarTerlihat(securityClassifications),
                    ))
                    .groupBy(dosirSuratKeluar.dosirId),
            ])
            : [[], []];

        const masukMap = new Map(masukCounts.map(c => [c.dosirId, c.count]));
        const keluarMap = new Map(keluarCounts.map(c => [c.dosirId, c.count]));

        return results.map(d => ({
            ...d,
            suratMasukCount: masukMap.get(d.id) || 0,
            suratKeluarCount: keluarMap.get(d.id) || 0,
            totalSurat: (masukMap.get(d.id) || 0) + (keluarMap.get(d.id) || 0),
        }));
    },

    /**
     * Get chronological timeline of all surat in a dosir
     */
    async getTimeline(
        dosirId: string,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
    ) {
        const accessibleDosir = await findAccessibleDosir(dosirId, unitScope);
        if (!accessibleDosir) return null;

        // Get surat masuk and surat keluar concurrently (bounded to prevent unbounded memory growth)
        const [masukList, keluarList] = await Promise.all([
            db
                .select({
                    id: suratMasuk.id,
                    type: sql<string>`'masuk'`.as('type'),
                    tanggal: suratMasuk.tanggalSurat,
                    nomorSurat: suratMasuk.nomorSurat,
                    perihal: suratMasuk.perihal,
                    dari: suratMasuk.dari,
                    kepada: suratMasuk.kepada,
                    addedAt: dosirSuratMasuk.addedAt,
                })
                .from(dosirSuratMasuk)
                .innerJoin(suratMasuk, eq(dosirSuratMasuk.suratMasukId, suratMasuk.id))
                .where(and(
                    eq(dosirSuratMasuk.dosirId, dosirId),
                    eq(suratMasuk.unitKerjaId, accessibleDosir.unitKerjaId),
                    suratMasukTerlihat(securityClassifications),
                ))
                .orderBy(desc(suratMasuk.tanggalSurat))
                .limit(500),
            db
                .select({
                    id: suratKeluar.id,
                    type: sql<string>`'keluar'`.as('type'),
                    tanggal: suratKeluar.tanggalSurat,
                    nomorSurat: suratKeluar.nomorSurat,
                    perihal: suratKeluar.perihal,
                    dari: sql<string>`'Internal'`.as('dari'),
                    kepada: suratKeluar.kepada,
                    addedAt: dosirSuratKeluar.addedAt,
                })
                .from(dosirSuratKeluar)
                .innerJoin(suratKeluar, eq(dosirSuratKeluar.suratKeluarId, suratKeluar.id))
                .where(and(
                    eq(dosirSuratKeluar.dosirId, dosirId),
                    eq(suratKeluar.unitKerjaId, accessibleDosir.unitKerjaId),
                    suratKeluarTerlihat(securityClassifications),
                ))
                .orderBy(desc(suratKeluar.tanggalSurat))
                .limit(500),
        ]);

        // Combine and sort by tanggal (chronologically)
        const timeline = [...masukList, ...keluarList].sort((a, b) => {
            const dateA = a.tanggal ? new Date(a.tanggal).getTime() : 0;
            const dateB = b.tanggal ? new Date(b.tanggal).getTime() : 0;
            return dateA - dateB;
        });

        return timeline;
    },

    /**
     * Add surat masuk to dosir
     */
    async addSuratMasuk(
        dosirId: string,
        suratMasukId: string,
        notes: string | undefined,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
        const accessibleDosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
        if (!accessibleDosir) return null;
        if (accessibleDosir.status && accessibleDosir.status !== 'open') {
            throw new ConflictError('Dosir yang sudah ditutup atau diarsipkan tidak dapat ditambah surat.');
        }

        const [accessibleSurat] = await tx
            .select({ id: suratMasuk.id })
            .from(suratMasuk)
            .where(and(
                eq(suratMasuk.id, suratMasukId),
                eq(suratMasuk.unitKerjaId, accessibleDosir.unitKerjaId),
                suratMasukTerlihat(securityClassifications),
            ))
            .limit(1);

        if (!accessibleSurat) return null;

        const [link] = await tx.insert(dosirSuratMasuk).values({
            dosirId,
            suratMasukId,
            notes: notes || null,
        }).returning();
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'dosir',
                entityId: dosirId,
                changes: { suratLinked: { type: 'masuk', suratId: suratMasukId, notes: notes || null } },
            }, tx);
        }
        return link;
        });
    },

    /**
     * Add surat keluar to dosir
     */
    async addSuratKeluar(
        dosirId: string,
        suratKeluarId: string,
        notes: string | undefined,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
        const accessibleDosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
        if (!accessibleDosir) return null;
        if (accessibleDosir.status && accessibleDosir.status !== 'open') {
            throw new ConflictError('Dosir yang sudah ditutup atau diarsipkan tidak dapat ditambah surat.');
        }

        const [accessibleSurat] = await tx
            .select({ id: suratKeluar.id })
            .from(suratKeluar)
            .where(and(
                eq(suratKeluar.id, suratKeluarId),
                eq(suratKeluar.unitKerjaId, accessibleDosir.unitKerjaId),
                suratKeluarTerlihat(securityClassifications),
            ))
            .limit(1);

        if (!accessibleSurat) return null;

        const [link] = await tx.insert(dosirSuratKeluar).values({
            dosirId,
            suratKeluarId,
            notes: notes || null,
        }).returning();
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'dosir',
                entityId: dosirId,
                changes: { suratLinked: { type: 'keluar', suratId: suratKeluarId, notes: notes || null } },
            }, tx);
        }
        return link;
        });
    },

    /**
     * Remove surat masuk from dosir
     */
    async removeSuratMasuk(
        dosirId: string,
        suratMasukId: string,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
        const accessibleDosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
        if (!accessibleDosir) return null;
        if (accessibleDosir.status && accessibleDosir.status !== 'open') {
            throw new ConflictError('Dosir yang sudah ditutup atau diarsipkan tidak dapat dilepas suratnya.');
        }

        // A link to surat the caller cannot see answers exactly like "not linked".
        const [deleted] = await tx.delete(dosirSuratMasuk).where(
            and(
                eq(dosirSuratMasuk.dosirId, dosirId),
                eq(dosirSuratMasuk.suratMasukId, suratMasukId),
                exists(tx
                    .select({ id: suratMasuk.id })
                    .from(suratMasuk)
                    .where(and(
                        eq(suratMasuk.id, suratMasukId),
                        eq(suratMasuk.unitKerjaId, accessibleDosir.unitKerjaId),
                        suratMasukTerlihat(securityClassifications),
                    ))),
            )
        ).returning({ dosirId: dosirSuratMasuk.dosirId });
        if (!deleted) return null;
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'dosir',
                entityId: dosirId,
                changes: { suratUnlinked: { type: 'masuk', suratId: suratMasukId } },
            }, tx);
        }
        return { success: true };
        });
    },

    /**
     * Remove surat keluar from dosir
     */
    async removeSuratKeluar(
        dosirId: string,
        suratKeluarId: string,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
        const accessibleDosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
        if (!accessibleDosir) return null;
        if (accessibleDosir.status && accessibleDosir.status !== 'open') {
            throw new ConflictError('Dosir yang sudah ditutup atau diarsipkan tidak dapat dilepas suratnya.');
        }

        // A link to surat the caller cannot see answers exactly like "not linked".
        const [deleted] = await tx.delete(dosirSuratKeluar).where(
            and(
                eq(dosirSuratKeluar.dosirId, dosirId),
                eq(dosirSuratKeluar.suratKeluarId, suratKeluarId),
                exists(tx
                    .select({ id: suratKeluar.id })
                    .from(suratKeluar)
                    .where(and(
                        eq(suratKeluar.id, suratKeluarId),
                        eq(suratKeluar.unitKerjaId, accessibleDosir.unitKerjaId),
                        suratKeluarTerlihat(securityClassifications),
                    ))),
            )
        ).returning({ dosirId: dosirSuratKeluar.dosirId });
        if (!deleted) return null;
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'dosir',
                entityId: dosirId,
                changes: { suratUnlinked: { type: 'keluar', suratId: suratKeluarId } },
            }, tx);
        }
        return { success: true };
        });
    },

    /**
     * Get stats for dosir
     */
    async getStats(unitKerjaId: RecordUnitScope) {
        const conditions = unitKerjaId === null
            ? undefined
            : eq(dosir.unitKerjaId, unitKerjaId);

        const stats = await db
            .select({
                status: dosir.status,
                count: sql<number>`count(*)::int`.as('count'),
            })
            .from(dosir)
            .where(conditions)
            .groupBy(dosir.status);

        const total = stats.reduce((sum, s) => sum + s.count, 0);
        const open = stats.find(s => s.status === 'open')?.count || 0;
        const closed = stats.find(s => s.status === 'closed')?.count || 0;
        const archived = stats.find(s => s.status === 'archived')?.count || 0;

        return { total, open, closed, archived };
    },

    /**
     * Generate next kode for a unit kerja. Pratinjau saja: create membuat
     * ulang kodenya di bawah kunci unit.
     */
    async generateKode(unitKerjaId: string) {
        return kodeDosirBerikutnya(db, unitKerjaId);
    },
};
