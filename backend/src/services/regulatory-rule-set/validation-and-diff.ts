import { createHash } from 'node:crypto';
import { allowsLocalRegulatoryBootstrap } from '../../config/regulatory-bootstrap';
import {
    KLASIFIKASI_RULE_SET_2018_ID,
    JRA_RULE_SET_2020_ID,
    type RegulatoryRuleSet,
} from '../../db/schema';
import { ValidationError } from '../../utils/errors';
import type {
    RegulatoryCompletenessManifestInput,
    RegulatoryInstrumentType,
} from '../../validators/regulatory-rule-set.schemas';
import { regulatoryEvidenceHash } from '../regulatory-audit.service';
import {
    assertRegulatorySourceBlobLocator,
    assertRegulatorySourceObjectGeneration,
} from './source-locator.js';

export type RuleItem = Record<string, any>;
export type JsonObject = Record<string, unknown>;

export interface RuleSetValidationIssue {
    code: string;
    message: string;
    itemCode?: string;
}

export interface RuleSetValidationReport {
    valid: boolean;
    errors: RuleSetValidationIssue[];
    warnings: RuleSetValidationIssue[];
    stats: {
        total: number;
        active: number;
        selectable: number;
        roots: number;
    };
    contentHash: string;
}

export interface RuleSetDiffItem {
    identity: string;
    kode: string;
    itemId: number | null;
    changedFields?: string[];
    beforeHash?: string;
    afterHash?: string;
}

export interface RuleSetImpactReport {
    schemaVersion: 1;
    instrumentType: RegulatoryInstrumentType;
    candidateRuleSetId: string;
    predecessorRuleSetId: string | null;
    candidateContentHash: string;
    predecessorContentHash: string | null;
    diff: {
        added: RuleSetDiffItem[];
        removed: RuleSetDiffItem[];
        changed: RuleSetDiffItem[];
        unchangedCount: number;
    };
    archiveImpact: {
        usingPredecessor: number;
        affectedByChangedOrRemovedRules: number;
        operationalAffected: number;
        legalHoldAffected: number;
        snapshotReferences: number;
    };
}

export class RegulatoryRuleSetValidationError extends ValidationError {
    readonly report: RuleSetValidationReport;

    constructor(report: RuleSetValidationReport) {
        super('Draft aturan belum memenuhi syarat untuk diaktifkan.');
        this.report = report;
    }
}

export function asJsonObject(value: unknown): JsonObject {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return { ...(value as JsonObject) };
}

export function stableJson(value: unknown): string {
    if (value === undefined) return '"__undefined__"';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;

    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`)
        .join(',')}}`;
}

export function comparableItem(instrumentType: RegulatoryInstrumentType, item: RuleItem) {
    const common = {
        kode: item.kode,
        sourceCode: item.sourceCode ?? item.kode,
        sourceRecordKey: item.sourceRecordKey ?? null,
        organizationalScope: item.organizationalScope ?? 'kementerian',
        parentKode: item.parentKode ?? null,
        kategori: item.kategori ?? null,
        tipe: item.tipe,
        level: item.level,
        isActive: item.isActive,
        isSelectable: item.isSelectable,
        sourcePage: item.sourcePage ?? null,
    };

    if (instrumentType === 'klasifikasi') {
        return {
            ...common,
            jenis: item.jenis,
            keterangan: item.keterangan ?? null,
        };
    }

    return {
        ...common,
        uraian: item.uraian,
        retensiAktif: item.retensiAktif ?? null,
        retensiInaktif: item.retensiInaktif ?? null,
        keterangan: item.keterangan ?? null,
        activeMonths: item.activeMonths ?? null,
        inactiveMonths: item.inactiveMonths ?? null,
        calculationMode: item.calculationMode,
        dispositionCode: item.dispositionCode,
        triggerGuidance: item.triggerGuidance ?? null,
    };
}

/**
 * Hash only the legally meaningful rule content. Database identifiers,
 * timestamps, version labels, and an item's previous hash are excluded so the
 * same edition produces the same digest in every environment.
 */
export function deterministicRegulatoryContentHash(
    instrumentType: RegulatoryInstrumentType,
    items: RuleItem[],
): string {
    const content = items
        .map((item) => comparableItem(instrumentType, item))
        .sort((left, right) => {
            if (left.kode === right.kode) return stableJson(left).localeCompare(stableJson(right));
            return left.kode < right.kode ? -1 : 1;
        });

    return createHash('sha256')
        .update(stableJson({ schemaVersion: 1, instrumentType, items: content }), 'utf8')
        .digest('hex');
}

export function addIssue(
    target: RuleSetValidationIssue[],
    code: string,
    message: string,
    itemCode?: string,
) {
    target.push({ code, message, ...(itemCode ? { itemCode } : {}) });
}

export function applyDeclaredCompletenessChecks(
    report: RuleSetValidationReport,
    metadataValue: unknown,
) {
    const metadata = asJsonObject(metadataValue);
    const expectedItemCount = metadata.expectedItemCount;
    const expectedSelectableCount = metadata.expectedSelectableCount;
    if (typeof expectedItemCount === 'number'
        && Number.isInteger(expectedItemCount)
        && report.stats.total !== expectedItemCount) {
        addIssue(
            report.errors,
            'incomplete_source_item_count',
            `Jumlah butir ${report.stats.total} tidak sama dengan manifest sumber (${expectedItemCount}).`,
        );
    }
    if (typeof expectedSelectableCount === 'number'
        && Number.isInteger(expectedSelectableCount)
        && report.stats.selectable !== expectedSelectableCount) {
        addIssue(
            report.errors,
            'incomplete_selectable_item_count',
            `Jumlah butir yang dapat dipilih ${report.stats.selectable} tidak sama dengan manifest sumber (${expectedSelectableCount}).`,
        );
    }
    report.valid = report.errors.length === 0;
}

function pageCovered(page: number, ranges: Array<{ start: number; end: number }>): boolean {
    return ranges.some(({ start, end }) => page >= start && page <= end);
}

export function applyGovernanceReadinessChecks(
    report: RuleSetValidationReport,
    ruleSet: RegulatoryRuleSet,
    items: RuleItem[],
    requireImpact = true,
) {
    const officialBaseline = allowsLocalRegulatoryBootstrap()
        && [KLASIFIKASI_RULE_SET_2018_ID, JRA_RULE_SET_2020_ID].includes(ruleSet.id);
    const manifest = asJsonObject(ruleSet.completenessManifest) as Partial<RegulatoryCompletenessManifestInput>;
    const ranges = Array.isArray(manifest.coveredPageRanges)
        ? manifest.coveredPageRanges.filter((range: any) => (
            Number.isInteger(range?.start) && Number.isInteger(range?.end)
        )) as Array<{ start: number; end: number }>
        : [];

    if (!ruleSet.sourceDocumentSha256 || !ruleSet.sourceDocumentVerifiedAt) {
        addIssue(
            report.errors,
            'unverified_source_document',
            'Dokumen sumber wajib diunggah dan SHA-256 dihitung oleh server sebelum publikasi.',
        );
    }
    if (!officialBaseline && !ruleSet.sourceDocumentVerifiedBy) {
        addIssue(
            report.errors,
            'missing_source_verifier',
            'Aktor yang melakukan verifikasi byte PDF sumber wajib tercatat.',
        );
    }
    if (ruleSet.sourceDocumentMimeType !== 'application/pdf') {
        addIssue(report.errors, 'invalid_source_mime', 'Dokumen sumber terverifikasi harus berformat PDF.');
    }
    if (!officialBaseline && !ruleSet.sourceDocumentBlobUrl) {
        addIssue(
            report.errors,
            'missing_source_bitstream',
            'Byte PDF sumber wajib disimpan pada private Blob yang terikat ke versi aturan.',
        );
    } else if (ruleSet.sourceDocumentBlobUrl) {
        try {
            assertRegulatorySourceBlobLocator(ruleSet.id, ruleSet.sourceDocumentBlobUrl);
            assertRegulatorySourceObjectGeneration(
                ruleSet.sourceDocumentBlobUrl,
                ruleSet.sourceDocumentObjectGeneration,
            );
        } catch {
            addIssue(
                report.errors,
                'invalid_source_bitstream_locator',
                'Locator byte PDF sumber tidak valid atau tidak terikat ke versi aturan.',
            );
        }
    }
    if (!officialBaseline && (!Number.isInteger(ruleSet.sourceDocumentSizeBytes)
        || Number(ruleSet.sourceDocumentSizeBytes) <= 0)) {
        addIssue(report.errors, 'missing_source_size', 'Ukuran PDF sumber belum diverifikasi server.');
    }
    if (!Number.isInteger(ruleSet.sourceDocumentPageCount)
        || Number(ruleSet.sourceDocumentPageCount) <= 0) {
        addIssue(report.errors, 'missing_source_page_count', 'Jumlah halaman PDF sumber belum diverifikasi server.');
    }
    if (!ruleSet.completenessManifest
        || !ruleSet.completenessManifestSha256
        || !ruleSet.completenessVerifiedAt) {
        addIssue(
            report.errors,
            'unverified_completeness_manifest',
            'Manifest kelengkapan jumlah dan cakupan halaman wajib diverifikasi.',
        );
    } else if (regulatoryEvidenceHash(ruleSet.completenessManifest) !== ruleSet.completenessManifestSha256) {
        addIssue(report.errors, 'manifest_hash_mismatch', 'Hash manifest kelengkapan tidak sesuai isinya.');
    }
    if (!Number.isInteger(manifest.expectedItemCount)
        || manifest.expectedItemCount !== report.stats.total) {
        addIssue(
            report.errors,
            'incomplete_source_item_count',
            `Jumlah butir ${report.stats.total} tidak sama dengan manifest (${manifest.expectedItemCount ?? 'belum diisi'}).`,
        );
    }
    if (!Number.isInteger(manifest.expectedSelectableCount)
        || manifest.expectedSelectableCount !== report.stats.selectable) {
        addIssue(
            report.errors,
            'incomplete_selectable_item_count',
            `Jumlah butir selectable ${report.stats.selectable} tidak sama dengan manifest (${manifest.expectedSelectableCount ?? 'belum diisi'}).`,
        );
    }
    if (!Number.isInteger(manifest.sourcePageCount)
        || manifest.sourcePageCount !== ruleSet.sourceDocumentPageCount) {
        addIssue(
            report.errors,
            'source_page_count_mismatch',
            'Jumlah halaman manifest tidak sama dengan hasil pembacaan PDF oleh server.',
        );
    }
    if (ranges.length === 0) {
        addIssue(report.errors, 'missing_page_coverage', 'Manifest wajib menyatakan rentang halaman sumber yang diperiksa.');
    }
    for (const item of items) {
        const page = Number(item.sourcePage);
        if (!Number.isInteger(page) || page <= 0) {
            addIssue(report.errors, 'missing_item_source_page', 'Butir tidak memiliki halaman sumber.', item.kode);
        } else if (!pageCovered(page, ranges)) {
            addIssue(
                report.errors,
                'item_outside_page_coverage',
                `Halaman sumber ${page} berada di luar cakupan manifest.`,
                item.kode,
            );
        }
    }
    if (ruleSet.supersedesId && String(ruleSet.changeSummary || '').trim().length < 10) {
        addIssue(report.errors, 'missing_change_summary', 'Ringkasan perubahan wajib diisi untuk edisi pengganti.');
    }

    if (requireImpact) {
        const impact = asJsonObject(ruleSet.impactReport);
        if (!ruleSet.impactReport || !ruleSet.impactReportSha256 || !ruleSet.impactReportGeneratedAt) {
            addIssue(report.errors, 'missing_impact_report', 'Diff dan analisis dampak wajib dibuat sebelum pengajuan.');
        } else if (regulatoryEvidenceHash(ruleSet.impactReport) !== ruleSet.impactReportSha256) {
            addIssue(report.errors, 'impact_report_hash_mismatch', 'Hash laporan dampak tidak sesuai isinya.');
        } else if (impact.candidateContentHash !== report.contentHash) {
            addIssue(report.errors, 'stale_impact_report', 'Isi draft berubah setelah laporan dampak dibuat. Buat laporan baru.');
        }
    }
    report.valid = report.errors.length === 0;
}

/** Pure validation used both by the preview endpoint and transactional activation. */
export function validateRegulatoryRuleItems(
    instrumentType: RegulatoryInstrumentType,
    items: RuleItem[],
): RuleSetValidationReport {
    const errors: RuleSetValidationIssue[] = [];
    const warnings: RuleSetValidationIssue[] = [];
    const sortedItems = [...items].sort((left, right) => {
        const leftCode = String(left.kode || '');
        const rightCode = String(right.kode || '');
        return leftCode < rightCode ? -1 : leftCode > rightCode ? 1 : 0;
    });
    const isClassification = instrumentType === 'klasifikasi';
    const byIdentityKey = new Map<string, RuleItem>();
    const byScopedCode = new Map<string, RuleItem[]>();
    const scopeFor = (item: RuleItem) => isClassification
        ? String(item.organizationalScope || 'kementerian').trim()
        : 'jra';
    const identityFor = (item: RuleItem) => isClassification
        ? `source:${String(item.sourceRecordKey || '').trim()}`
        : `code:${String(item.kode || '').trim()}`;

    for (const item of sortedItems) {
        const code = String(item.kode || '').trim();
        if (!code) {
            addIssue(errors, 'blank_code', 'Kode aturan tidak boleh kosong.');
            continue;
        }
        if (isClassification) {
            const sourceRecordKey = String(item.sourceRecordKey || '').trim();
            if (!sourceRecordKey) {
                addIssue(errors, 'blank_source_record_key', 'Identitas baris sumber tidak boleh kosong.', code);
                continue;
            }
            if (byIdentityKey.has(identityFor(item))) {
                addIssue(
                    errors,
                    'duplicate_source_record_key',
                    `Identitas sumber ${sourceRecordKey} muncul lebih dari sekali.`,
                    code,
                );
                continue;
            }
        } else if (byIdentityKey.has(identityFor(item))) {
            addIssue(errors, 'duplicate_code', `Kode JRA ${code} muncul lebih dari sekali.`, code);
            continue;
        }

        byIdentityKey.set(identityFor(item), item);
        const scopedCode = `${scopeFor(item)}|${code}`;
        byScopedCode.set(scopedCode, [...(byScopedCode.get(scopedCode) || []), item]);
    }

    const childCount = new Map<string, number>();
    for (const item of byIdentityKey.values()) {
        const code = String(item.kode).trim();
        const parentCode = item.parentKode == null ? null : String(item.parentKode).trim();
        if (parentCode === null) {
            if (item.level !== 0) {
                addIssue(errors, 'invalid_root_level', 'Item root harus memiliki level 0.', code);
            }
            continue;
        }
        if (!parentCode) {
            addIssue(errors, 'blank_parent', 'Parent kode harus null atau berisi kode yang valid.', code);
            continue;
        }
        if (parentCode === code) {
            addIssue(errors, 'self_parent', 'Item tidak boleh menjadi parent bagi dirinya sendiri.', code);
            continue;
        }
        const parentCandidates = byScopedCode.get(`${scopeFor(item)}|${parentCode}`) || [];
        if (parentCandidates.length === 0) {
            addIssue(errors, 'missing_parent', `Parent ${parentCode} tidak ditemukan dalam draft yang sama.`, code);
            continue;
        }
        if (parentCandidates.length > 1) {
            addIssue(errors, 'ambiguous_parent', `Parent ${parentCode} ambigu dalam lingkup yang sama.`, code);
            continue;
        }
        const parent = parentCandidates[0];
        const parentKey = identityFor(parent);
        childCount.set(parentKey, (childCount.get(parentKey) || 0) + 1);
        if (item.level !== Number(parent.level) + 1) {
            addIssue(
                errors,
                'invalid_level',
                `Level harus tepat satu tingkat di bawah parent ${parentCode}.`,
                code,
            );
        }
    }

    const visitState = new Map<string, 0 | 1 | 2>();
    const reportedCycles = new Set<string>();
    const visit = (identityKey: string, path: string[]) => {
        const state = visitState.get(identityKey) || 0;
        if (state === 2) return;
        if (state === 1) {
            const cycleStart = path.indexOf(identityKey);
            const cycle = [...path.slice(Math.max(cycleStart, 0)), identityKey];
            const signature = [...new Set(cycle)].sort().join('|');
            if (!reportedCycles.has(signature)) {
                reportedCycles.add(signature);
                const itemCode = String(byIdentityKey.get(identityKey)?.kode || identityKey);
                addIssue(errors, 'hierarchy_cycle', `Siklus hierarki terdeteksi: ${cycle.join(' -> ')}.`, itemCode);
            }
            return;
        }

        visitState.set(identityKey, 1);
        const item = byIdentityKey.get(identityKey);
        const parentCode = item?.parentKode;
        if (item && parentCode != null) {
            const parentCandidates = byScopedCode.get(`${scopeFor(item)}|${String(parentCode).trim()}`) || [];
            if (parentCandidates.length === 1) {
                visit(identityFor(parentCandidates[0]), [...path, identityKey]);
            }
        }
        visitState.set(identityKey, 2);
    };
    for (const identityKey of byIdentityKey.keys()) visit(identityKey, []);

    let activeCount = 0;
    let selectableCount = 0;
    for (const [identityKey, item] of byIdentityKey) {
        const code = String(item.kode);
        if (item.isActive) activeCount += 1;
        if (item.isActive && item.isSelectable) selectableCount += 1;

        if (item.isSelectable && !item.isActive) {
            addIssue(errors, 'inactive_selectable', 'Item nonaktif tidak boleh selectable.', code);
        }
        if (item.isSelectable && (childCount.get(identityKey) || 0) > 0) {
            addIssue(errors, 'selectable_parent', 'Item yang memiliki child tidak boleh selectable.', code);
        }

        if (instrumentType === 'jra' && item.isActive && item.isSelectable) {
            if (!['duration', 'manual'].includes(item.calculationMode)) {
                addIssue(errors, 'invalid_calculation_mode', 'Mode perhitungan JRA tidak valid.', code);
            }
            if (!['musnah', 'permanen', 'dinilai_kembali', 'manual_review'].includes(item.dispositionCode)) {
                addIssue(errors, 'invalid_disposition', 'Kode hasil akhir JRA tidak valid.', code);
            }
            if (item.calculationMode === 'duration') {
                const activeMonths = item.activeMonths;
                const inactiveMonths = item.inactiveMonths;
                if (!Number.isInteger(activeMonths) || activeMonths < 0
                    || !Number.isInteger(inactiveMonths) || inactiveMonths < 0
                    || activeMonths + inactiveMonths <= 0) {
                    addIssue(
                        errors,
                        'invalid_duration',
                        'JRA duration wajib memiliki bulan aktif/inaktif nonnegatif dengan total lebih dari nol.',
                        code,
                    );
                }
            } else if (
                (item.activeMonths != null || item.inactiveMonths != null)
                && !String(item.triggerGuidance || '').trim()
            ) {
                addIssue(
                    warnings,
                    'manual_duration_guidance',
                    'JRA manual memiliki angka durasi tetapi belum memiliki petunjuk pemicu.',
                    code,
                );
            }
            if (item.dispositionCode === 'manual_review') {
                addIssue(
                    warnings,
                    'manual_disposition',
                    'Hasil akhir memerlukan penilaian manual dan tidak boleh disusutkan otomatis.',
                    code,
                );
            }
        }
    }

    if (items.length === 0) {
        addIssue(errors, 'empty_rule_set', 'Draft belum memiliki item aturan.');
    } else if (selectableCount === 0) {
        addIssue(errors, 'no_selectable_items', 'Draft harus memiliki sedikitnya satu item aktif yang selectable.');
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        stats: {
            total: items.length,
            active: activeCount,
            selectable: selectableCount,
            roots: items.filter((item) => item.parentKode == null).length,
        },
        contentHash: deterministicRegulatoryContentHash(instrumentType, items),
    };
}

export function presentRuleSet(ruleSet: RegulatoryRuleSet) {
    const metadata = asJsonObject(ruleSet.metadata);
    const {
        sourceDocumentBlobUrl,
        sourceDocumentObjectGeneration: _sourceDocumentObjectGeneration,
        ...visibleRuleSet
    } = ruleSet;
    return {
        ...visibleRuleSet,
        sourceDocumentStored: Boolean(sourceDocumentBlobUrl),
        contentHash: typeof metadata.contentHash === 'string' ? metadata.contentHash : null,
    };
}

export function previousIsoDate(value: string): string {
    const date = new Date(`${value}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
}

export function jakartaToday(): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

export function withoutComputedMetadata(value: unknown): JsonObject {
    const metadata = asJsonObject(value);
    delete metadata.contentHash;
    delete metadata.contentHashAlgorithm;
    delete metadata.contentSchemaVersion;
    delete metadata.contentItemCount;
    delete metadata.validatedAt;
    delete metadata.expectedItemCount;
    delete metadata.expectedSelectableCount;
    return metadata;
}

export function isUniqueViolation(error: unknown): boolean {
    return Boolean(error && typeof error === 'object' && (
        (error as any).code === '23505' || (error as any).cause?.code === '23505'
    ));
}

export function ruleIdentity(instrumentType: RegulatoryInstrumentType, item: RuleItem): string {
    return instrumentType === 'klasifikasi'
        ? String(item.sourceRecordKey || '').trim()
        : String(item.kode || '').trim();
}

function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .filter((key) => stableJson(before[key]) !== stableJson(after[key]))
        .sort();
}

export function buildRegulatoryDiff(
    instrumentType: RegulatoryInstrumentType,
    candidateItems: RuleItem[],
    predecessorItems: RuleItem[],
) {
    const candidate = new Map(candidateItems.map((item) => [ruleIdentity(instrumentType, item), item]));
    const predecessor = new Map(predecessorItems.map((item) => [ruleIdentity(instrumentType, item), item]));
    const added: RuleSetDiffItem[] = [];
    const removed: RuleSetDiffItem[] = [];
    const changed: RuleSetDiffItem[] = [];
    let unchangedCount = 0;

    for (const [identity, item] of candidate) {
        const previous = predecessor.get(identity);
        const after = comparableItem(instrumentType, item) as Record<string, unknown>;
        if (!previous) {
            added.push({
                identity,
                kode: String(item.kode),
                itemId: Number.isInteger(item.id) ? item.id : null,
                afterHash: regulatoryEvidenceHash(after),
            });
            continue;
        }
        const before = comparableItem(instrumentType, previous) as Record<string, unknown>;
        const fields = changedFields(before, after);
        if (fields.length === 0) {
            unchangedCount += 1;
        } else {
            changed.push({
                identity,
                kode: String(item.kode),
                itemId: Number.isInteger(previous.id) ? previous.id : null,
                changedFields: fields,
                beforeHash: regulatoryEvidenceHash(before),
                afterHash: regulatoryEvidenceHash(after),
            });
        }
    }
    for (const [identity, item] of predecessor) {
        if (candidate.has(identity)) continue;
        removed.push({
            identity,
            kode: String(item.kode),
            itemId: Number.isInteger(item.id) ? item.id : null,
            beforeHash: regulatoryEvidenceHash(comparableItem(instrumentType, item)),
        });
    }
    const byIdentity = (left: RuleSetDiffItem, right: RuleSetDiffItem) => left.identity.localeCompare(right.identity);
    return {
        added: added.sort(byIdentity),
        removed: removed.sort(byIdentity),
        changed: changed.sort(byIdentity),
        unchangedCount,
    };
}
