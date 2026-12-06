import { createHash, randomUUID } from 'node:crypto';
import { REGULATORY_SOURCE_MAX_BYTES } from '../config/archive-upload.js';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../config/database';
import { allowsLocalRegulatoryBootstrap } from '../config/regulatory-bootstrap';
import {
    jadwalRetensiArsip,
    klasifikasiArsip,
    arsip,
    arsipRuleSnapshots,
    fileAttachments,
    regulatoryRuleEvents,
    regulatoryRuleSets,
    KLASIFIKASI_RULE_SET_2018_ID,
    JRA_RULE_SET_2020_ID,
    type RegulatoryRuleSet,
} from '../db/schema';
import { AppError, ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '../utils/errors';
import { logger } from '../utils/logger.js';
import { isFileReleased } from './file-release-policy.js';
import { invalidateRegulatoryCatalogCache } from '../utils/memory-cache.js';
import type {
    CloneActiveRuleSetInput,
    ImportRegulatoryRuleItemsInput,
    ListRegulatoryRuleSetsQuery,
    RegulatoryCompletenessManifestInput,
    RegulatoryInstrumentType,
    VerifyRegulatorySourceBlobInput,
} from '../validators/regulatory-rule-set.schemas';
import {
    appendRegulatoryEvents,
    regulatoryEvidenceHash,
    verifyRegulatoryEventChain,
    type GovernanceAuditContext,
    type RegulatoryEventInput,
} from './regulatory-audit.service';
import { blobStorageService } from './blob-storage.service';
import {
    clientBlobUploadService,
    type ClaimClientBlobUpload,
} from './client-blob-upload.service.js';
import {
    durableFinalObjectService,
    type FinalObjectWrite,
} from './durable-final-object.service.js';

import {
    type JsonObject,
    type RuleItem,
    type RuleSetDiffItem,
    type RuleSetImpactReport,
    type RuleSetValidationIssue,
    type RuleSetValidationReport,
    RegulatoryRuleSetValidationError,
    addIssue,
    applyDeclaredCompletenessChecks,
    applyGovernanceReadinessChecks,
    asJsonObject,
    buildRegulatoryDiff,
    comparableItem,
    deterministicRegulatoryContentHash,
    isUniqueViolation,
    jakartaToday,
    presentRuleSet,
    previousIsoDate,
    ruleIdentity,
    stableJson,
    validateRegulatoryRuleItems,
    withoutComputedMetadata,
} from './regulatory-rule-set/validation-and-diff.js';
import {
    assertRegulatorySourceBlobLocator,
    assertRegulatorySourceObjectGeneration,
    safeRegulatorySourceFileName,
    sourceLocatorFingerprint,
} from './regulatory-rule-set/source-locator.js';

export {
    type RuleSetDiffItem,
    type RuleSetImpactReport,
    type RuleSetValidationIssue,
    type RuleSetValidationReport,
    RegulatoryRuleSetValidationError,
    buildRegulatoryDiff,
    deterministicRegulatoryContentHash,
    validateRegulatoryRuleItems,
    assertRegulatorySourceBlobLocator,
    assertRegulatorySourceObjectGeneration,
};

export { REGULATORY_SOURCE_MAX_BYTES } from '../config/archive-upload.js';
// The new-upload cap must not make previously retained source evidence unreadable.
const RETAINED_SOURCE_MAX_BYTES = 50 * 1024 * 1024;

interface VerifiedSourceDocument {
    originalName: string;
    sha256: string;
    sizeBytes: number;
    pageCount: number;
    blobUrl: string;
    objectGeneration: string | null;
}

async function pdfPageCount(buffer: Buffer): Promise<number> {
    let loadingTask: { promise: Promise<{ numPages: number }>; destroy: () => Promise<void> } | null = null;
    try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        loadingTask = pdfjs.getDocument({
            data: new Uint8Array(buffer),
            useWorkerFetch: false,
            stopAtErrors: true,
            useSystemFonts: false,
            disableFontFace: true,
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('PDFParserTimeout')), 15_000);
        });
        const document = await Promise.race([loadingTask.promise, timeout]).finally(() => {
            if (timer) clearTimeout(timer);
        });
        return document.numPages;
    } catch (error) {
        const name = error instanceof Error ? error.name : 'UnknownError';
        const invalidDocument = ['InvalidPDFException', 'PasswordException', 'MissingPDFException'].includes(name);
        const safeName = ['Error', 'TypeError', 'ReferenceError', 'UnknownError', 'InvalidPDFException', 'PasswordException', 'MissingPDFException'].includes(name)
            ? name : 'OtherError';
        logger.warn({
            event: 'regulatory_source_pdf_parse_failed',
            failure: invalidDocument ? 'invalid_document' : 'parser_runtime_or_unknown',
            errorType: safeName,
        }, 'Regulatory source PDF inspection failed');
        throw new ValidationError('PDF sumber tidak dapat dibaca atau rusak.');
    } finally {
        if (loadingTask) {
            await loadingTask.destroy().catch(() => undefined);
        }
    }
}

const MAX_CONCURRENT_SOURCE_INSPECTIONS = 2;
let activeSourceInspections = 0;

async function readLimitedStream(
    stream: NodeJS.ReadableStream,
    maximumBytes: number,
    signal?: AbortSignal,
): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    const onAbort = () => {
        if (typeof (stream as any).destroy === 'function') {
            (stream as any).destroy(new ValidationError('Pengambilan PDF sumber melebihi batas waktu.'));
        }
    };
    if (signal?.aborted) {
        onAbort();
        throw new ValidationError('Pengambilan PDF sumber melebihi batas waktu.');
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
        for await (const chunk of stream as AsyncIterable<Buffer | Uint8Array | string>) {
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += bytes.length;
            if (total > maximumBytes) {
                if (typeof (stream as any).destroy === 'function') (stream as any).destroy();
                throw new ValidationError('PDF sumber melebihi batas 50 MiB.');
            }
            chunks.push(bytes);
        }
        return Buffer.concat(chunks, total);
    } catch (error) {
        if (signal?.aborted) {
            throw new ValidationError('Pengambilan PDF sumber melebihi batas waktu.');
        }
        throw error;
    } finally {
        signal?.removeEventListener('abort', onAbort);
    }
}

async function inspectSourcePdf(
    buffer: Buffer,
    declaredSize: number,
): Promise<{ sha256: string; pageCount: number }> {
    if (declaredSize <= 0 || declaredSize !== buffer.length) {
        throw new ValidationError('Ukuran dokumen sumber tidak valid.');
    }
    if (declaredSize > REGULATORY_SOURCE_MAX_BYTES) {
        throw new ValidationError('PDF sumber melebihi batas 50 MiB.');
    }
    if (!buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
        throw new ValidationError('Dokumen sumber harus berupa PDF dengan signature yang valid.');
    }
    const [sha256, pageCount] = await Promise.all([
        Promise.resolve(createHash('sha256').update(buffer).digest('hex')),
        pdfPageCount(buffer),
    ]);
    return { sha256, pageCount };
}

/**
 * Resolve an internal private-object locator, retrieve the exact object bytes,
 * and derive every piece of source evidence on the server. This is shared by
 * direct uploads and explicit source reuse so neither path can trust a hash,
 * page count, MIME type, or size supplied by a client or inherited blindly.
 */
async function retrieveAndInspectSourceBlob(
    ruleSetId: string,
    candidateUrl: string,
    candidateGeneration?: string | null,
): Promise<Omit<VerifiedSourceDocument, 'originalName'>> {
    const blobUrl = assertRegulatorySourceBlobLocator(ruleSetId, candidateUrl);
    const objectGeneration = assertRegulatorySourceObjectGeneration(blobUrl, candidateGeneration);
    const metadata = await blobStorageService.getFile(blobUrl, { generation: objectGeneration });
    if (!metadata) throw new ValidationError('Objek private Blob PDF sumber tidak ditemukan.');
    const canonicalMetadataUrl = assertRegulatorySourceBlobLocator(ruleSetId, metadata.url);
    if (canonicalMetadataUrl !== blobUrl) {
        throw new ValidationError('Locator Blob tidak sama dengan objek canonical pada penyimpanan.');
    }
    if (objectGeneration && metadata.generation !== objectGeneration) {
        throw new ValidationError('Metadata PDF sumber berasal dari generasi Cloud Storage yang berbeda.');
    }
    if (metadata.mimeType !== 'application/pdf') {
        throw new ValidationError('Content-Type objek sumber harus application/pdf.');
    }
    if (!Number.isInteger(metadata.size) || Number(metadata.size) <= 0) {
        throw new ValidationError('Ukuran objek private Blob tidak valid.');
    }
    if (Number(metadata.size) > REGULATORY_SOURCE_MAX_BYTES) {
        throw new ValidationError('PDF sumber melebihi batas 50 MiB.');
    }

    if (activeSourceInspections >= MAX_CONCURRENT_SOURCE_INSPECTIONS) {
        throw new ServiceUnavailableError('Pemeriksaan PDF sumber sedang sibuk. Silakan coba beberapa saat lagi.');
    }
    activeSourceInspections += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => {
        controller.abort(new ServiceUnavailableError('Pengambilan PDF sumber dari penyimpanan melebihi batas waktu. Silakan coba lagi.'));
    }, 120_000);
    timer.unref?.();
    let stream: NodeJS.ReadableStream | undefined;
    try {
        const downloaded = await blobStorageService.downloadFile(blobUrl, {
            generation: objectGeneration,
            throwOnError: true,
            abortSignal: controller.signal,
        });
        if (!downloaded) throw new ValidationError('Byte PDF sumber tidak dapat diambil dari private Blob.');
        stream = downloaded.stream;
        if (downloaded.mimeType !== 'application/pdf') {
            throw new ValidationError('Content-Type byte PDF sumber tidak sesuai metadata.');
        }
        const buffer = await readLimitedStream(downloaded.stream, REGULATORY_SOURCE_MAX_BYTES, controller.signal);
        if (buffer.length !== metadata.size) {
            throw new ValidationError('Ukuran byte unduhan berbeda dari metadata private Blob.');
        }
        const { sha256, pageCount } = await inspectSourcePdf(buffer, buffer.length);
        return {
            sha256,
            sizeBytes: buffer.length,
            pageCount,
            blobUrl,
            objectGeneration: objectGeneration || null,
        };
    } finally {
        clearTimeout(timer);
        activeSourceInspections = Math.max(0, activeSourceInspections - 1);
        if (stream && typeof (stream as any).destroy === 'function' && !(stream as any).readableEnded) {
            (stream as any).destroy();
        }
    }
}

function governanceContext(
    actorId?: string,
    context: Omit<GovernanceAuditContext, 'actorId'> = {},
): GovernanceAuditContext {
    return { ...context, actorId };
}

export class RegulatoryRuleSetService {
    async list(filters: ListRegulatoryRuleSetsQuery = {}) {
        const conditions = [];
        if (filters.instrumentType) {
            conditions.push(eq(regulatoryRuleSets.instrumentType, filters.instrumentType));
        }
        if (filters.status) {
            conditions.push(eq(regulatoryRuleSets.status, filters.status));
        }

        const rows = await db
            .select()
            .from(regulatoryRuleSets)
            .where(conditions.length ? and(...conditions) : undefined)
            .orderBy(desc(regulatoryRuleSets.effectiveFrom), desc(regulatoryRuleSets.createdAt))
            .limit(200);
        return rows.map(presentRuleSet);
    }

    async getById(id: string) {
        const [row] = await db
            .select()
            .from(regulatoryRuleSets)
            .where(eq(regulatoryRuleSets.id, id))
            .limit(1);
        if (!row) throw new NotFoundError('Versi aturan');
        return presentRuleSet(row);
    }

    /**
     * Retrieve a verified source PDF for an authenticated application route.
     * The private locator never leaves this service; callers receive only the
     * stream and safe response metadata.
     */
    async getSourceDocumentStream(id: string, options: { abortSignal?: AbortSignal } = {}) {
        const [ruleSet] = await db
            .select()
            .from(regulatoryRuleSets)
            .where(eq(regulatoryRuleSets.id, id))
            .limit(1);
        if (!ruleSet) throw new NotFoundError('Versi aturan');
        if (!ruleSet.sourceDocumentBlobUrl) {
            const baseline = [KLASIFIKASI_RULE_SET_2018_ID, JRA_RULE_SET_2020_ID].includes(ruleSet.id);
            throw new ConflictError(baseline
                ? 'PDF sumber baseline lama belum dimigrasikan ke private Blob; auditor belum dapat melihat bitstream.'
                : 'PDF sumber belum disimpan pada private Blob untuk versi aturan ini.');
        }
        if (!ruleSet.sourceDocumentSha256 || !ruleSet.sourceDocumentVerifiedAt) {
            throw new ConflictError('PDF sumber belum memiliki bukti verifikasi server yang lengkap.');
        }

        const blobUrl = assertRegulatorySourceBlobLocator(id, ruleSet.sourceDocumentBlobUrl);
        const objectGeneration = assertRegulatorySourceObjectGeneration(
            blobUrl,
            ruleSet.sourceDocumentObjectGeneration,
        );
        const [trackedAttachment] = await db
            .select({
                storageAccess: fileAttachments.storageAccess,
                sha256: fileAttachments.sha256,
                malwareScanStatus: fileAttachments.malwareScanStatus,
                integrityStatus: fileAttachments.integrityStatus,
            })
            .from(fileAttachments)
            .where(and(
                eq(fileAttachments.entityType, 'regulatory_rule_set'),
                eq(fileAttachments.entityId, id),
                eq(fileAttachments.fileUrl, blobUrl),
            ))
            .limit(1);
        if (trackedAttachment && !isFileReleased(trackedAttachment)) {
            throw new ConflictError('PDF sumber tidak tersedia karena gagal pemeriksaan integritas atau masih dikarantina.');
        }
        const metadata = await blobStorageService.getFile(blobUrl, { generation: objectGeneration });
        if (!metadata) throw new ConflictError('PDF sumber tidak lagi tersedia pada private Blob.');
        if (
            assertRegulatorySourceBlobLocator(id, metadata.url) !== blobUrl
            || (objectGeneration && metadata.generation !== objectGeneration)
            || metadata.mimeType !== 'application/pdf'
            || !Number.isInteger(metadata.size)
            || Number(metadata.size) <= 0
            || Number(metadata.size) > RETAINED_SOURCE_MAX_BYTES
            || (Number.isInteger(ruleSet.sourceDocumentSizeBytes)
                && metadata.size !== ruleSet.sourceDocumentSizeBytes)
        ) {
            throw new ConflictError('Metadata PDF private Blob tidak sama dengan bukti sumber terverifikasi.');
        }

        const downloaded = await blobStorageService.downloadFile(blobUrl, {
            generation: objectGeneration,
            throwOnError: true,
            abortSignal: options.abortSignal,
        });
        if (!downloaded) throw new ConflictError('Byte PDF sumber tidak dapat diambil dari private Blob.');
        if (downloaded.mimeType !== 'application/pdf') {
            if (typeof (downloaded.stream as any).destroy === 'function') downloaded.stream.destroy();
            throw new ConflictError('Content-Type PDF sumber berubah dari bukti yang diverifikasi.');
        }
        return {
            stream: downloaded.stream,
            fileName: safeRegulatorySourceFileName(
                ruleSet.sourceDocumentName
                || `${ruleSet.instrumentType}-${ruleSet.version}.pdf`,
            ),
            sizeBytes: Number(metadata.size),
        };
    }

    async getActive(instrumentType: RegulatoryInstrumentType) {
        const [row] = await db
            .select()
            .from(regulatoryRuleSets)
            .where(and(
                eq(regulatoryRuleSets.instrumentType, instrumentType),
                eq(regulatoryRuleSets.status, 'active'),
            ))
            .limit(1);
        if (!row) throw new NotFoundError(`Aturan aktif ${instrumentType}`);
        return presentRuleSet(row);
    }

    private async getItems(executor: any, ruleSet: RegulatoryRuleSet): Promise<RuleItem[]> {
        if (ruleSet.instrumentType === 'klasifikasi') {
            return executor
                .select()
                .from(klasifikasiArsip)
                .where(eq(klasifikasiArsip.ruleSetId, ruleSet.id))
                .orderBy(asc(klasifikasiArsip.kode));
        }
        return executor
            .select()
            .from(jadwalRetensiArsip)
            .where(eq(jadwalRetensiArsip.ruleSetId, ruleSet.id))
            .orderBy(asc(jadwalRetensiArsip.kode));
    }

    private async assertStoredSourceAvailable(ruleSet: RegulatoryRuleSet): Promise<void> {
        if (allowsLocalRegulatoryBootstrap()
            && [KLASIFIKASI_RULE_SET_2018_ID, JRA_RULE_SET_2020_ID].includes(ruleSet.id)) return;
        if (!ruleSet.sourceDocumentBlobUrl) {
            throw new ConflictError('Byte PDF sumber belum disimpan pada private Blob.');
        }
        const blobUrl = assertRegulatorySourceBlobLocator(ruleSet.id, ruleSet.sourceDocumentBlobUrl);
        const objectGeneration = assertRegulatorySourceObjectGeneration(
            blobUrl,
            ruleSet.sourceDocumentObjectGeneration,
        );
        const metadata = await blobStorageService.getFile(blobUrl, { generation: objectGeneration });
        if (!metadata) throw new ConflictError('Byte PDF sumber tidak lagi tersedia pada private Blob.');
        if (
            assertRegulatorySourceBlobLocator(ruleSet.id, metadata.url) !== blobUrl
            || (objectGeneration && metadata.generation !== objectGeneration)
            || metadata.mimeType !== 'application/pdf'
            || metadata.size !== ruleSet.sourceDocumentSizeBytes
        ) {
            throw new ConflictError('Metadata byte PDF sumber berubah dari bukti yang telah diverifikasi.');
        }
    }

    private async isMaterialContributor(executor: any, ruleSetId: string, actorId: string) {
        const [event] = await executor.select({ id: regulatoryRuleEvents.id })
            .from(regulatoryRuleEvents)
            .where(and(
                eq(regulatoryRuleEvents.ruleSetId, ruleSetId),
                eq(regulatoryRuleEvents.actorId, actorId),
                or(
                    inArray(regulatoryRuleEvents.entityType, ['item', 'source_document', 'manifest', 'impact']),
                    eq(regulatoryRuleEvents.action, 'clone'),
                ),
            ))
            .limit(1);
        return Boolean(event);
    }

    async cloneActive(
        instrumentType: RegulatoryInstrumentType,
        input: CloneActiveRuleSetInput,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        let copiedSourceBlobUrl: string | null = null;
        let copiedSourceGeneration: string | null = null;
        let copiedSourceEvidence: Omit<VerifiedSourceDocument, 'originalName'> | null = null;
        let copiedSourceWrite: FinalObjectWrite | null = null;
        try {
            const [active] = await db
                .select()
                .from(regulatoryRuleSets)
                .where(and(
                    eq(regulatoryRuleSets.instrumentType, instrumentType),
                    eq(regulatoryRuleSets.status, 'active'),
                ))
                .limit(1);
            if (!active) throw new NotFoundError(`Aturan aktif ${instrumentType}`);

            const inheritedMetadata = withoutComputedMetadata(active.metadata);
            const requestedMetadata = withoutComputedMetadata(input.metadata);
            const reuseVerifiedSource = input.reuseVerifiedSource === true;
            if (reuseVerifiedSource && (
                input.sourceDocumentName !== undefined
                || input.sourceDocumentSha256 !== undefined
                || input.sourceUrl !== undefined
            )) {
                throw new ValidationError(
                    'Metadata sumber tidak boleh diubah ketika memakai ulang PDF terverifikasi.',
                );
            }
            if (reuseVerifiedSource && !actorId) {
                throw new ValidationError(
                    'Aktor wajib tercatat untuk memverifikasi ulang salinan PDF sumber.',
                );
            }
            if (reuseVerifiedSource && (
                !active.sourceDocumentSha256
                || !active.sourceDocumentBlobUrl
                || active.sourceDocumentMimeType !== 'application/pdf'
                || !Number.isInteger(active.sourceDocumentSizeBytes)
                || Number(active.sourceDocumentSizeBytes) <= 0
                || !Number.isInteger(active.sourceDocumentPageCount)
                || Number(active.sourceDocumentPageCount) <= 0
                || !active.sourceDocumentVerifiedAt
            )) {
                throw new ConflictError(
                    'PDF versi aktif tidak memiliki bukti verifikasi server yang lengkap dan tidak dapat dipakai ulang.',
                );
            }
            const draftId = randomUUID();
            if (reuseVerifiedSource) {
                assertRegulatorySourceBlobLocator(active.id, active.sourceDocumentBlobUrl!);
                const activeSourceGeneration = assertRegulatorySourceObjectGeneration(
                    active.sourceDocumentBlobUrl!,
                    active.sourceDocumentObjectGeneration,
                );
                copiedSourceWrite = await durableFinalObjectService.copy(draftId, {
                    sourceUrl: active.sourceDocumentBlobUrl!,
                    sourceGeneration: activeSourceGeneration,
                    folder: `regulatory-sources/${draftId}`,
                    fileName: safeRegulatorySourceFileName(active.sourceDocumentName || 'source-document.pdf'),
                    mimeType: 'application/pdf',
                });
                const copied = copiedSourceWrite.stored;
                copiedSourceBlobUrl = copied.url;
                copiedSourceGeneration = copied.generation || null;
                copiedSourceBlobUrl = assertRegulatorySourceBlobLocator(draftId, copiedSourceBlobUrl);
                copiedSourceEvidence = await retrieveAndInspectSourceBlob(
                    draftId,
                    copiedSourceBlobUrl,
                    copiedSourceGeneration,
                );
                if (
                    copiedSourceEvidence.sizeBytes !== active.sourceDocumentSizeBytes
                    || copiedSourceEvidence.pageCount !== active.sourceDocumentPageCount
                    || copiedSourceEvidence.sha256 !== String(active.sourceDocumentSha256).toLowerCase()
                ) {
                    throw new ValidationError(
                        'Salinan PDF sumber berbeda dari SHA-256, jumlah halaman, atau ukuran sumber terverifikasi.',
                    );
                }
            }

            return await db.transaction(async (tx: any) => {
                if (typeof tx?.execute === 'function') {
                    const lockedResult = await tx.execute(sql`
                        WITH locked AS (
                            SELECT id
                              FROM regulatory_rule_sets
                             WHERE id = ${active.id} AND status = 'active'
                             FOR SHARE
                        )
                        SELECT count(*)::int AS active_count FROM locked`);
                    const lockedRows = Array.isArray(lockedResult)
                        ? lockedResult
                        : Array.isArray((lockedResult as any)?.rows)
                            ? (lockedResult as any).rows
                            : [];
                    if (lockedRows.length > 0 && Number(lockedRows[0]?.active_count) === 0) {
                        throw new ConflictError('Versi aturan aktif berubah saat penyalinan berlangsung. Silakan coba lagi.');
                    }
                }
                const copiedSourceVerifiedAt = copiedSourceEvidence ? new Date() : null;
                const [draft] = await tx
                    .insert(regulatoryRuleSets)
                    .values({
                        id: draftId,
                        instrumentType,
                        version: input.version,
                        name: input.name ?? active.name,
                        legalBasis: input.legalBasis ?? active.legalBasis,
                        regulationNumber: input.regulationNumber ?? active.regulationNumber,
                        sourceDocumentName: reuseVerifiedSource
                            ? active.sourceDocumentName
                            : input.sourceDocumentName ?? null,
                        sourceDocumentSha256: reuseVerifiedSource
                            ? copiedSourceEvidence!.sha256
                            : input.sourceDocumentSha256 ?? null,
                        sourceDocumentBlobUrl: copiedSourceBlobUrl,
                        sourceDocumentObjectGeneration: copiedSourceEvidence?.objectGeneration ?? null,
                        sourceDocumentMimeType: reuseVerifiedSource ? active.sourceDocumentMimeType : null,
                        sourceDocumentSizeBytes: reuseVerifiedSource ? copiedSourceEvidence!.sizeBytes : null,
                        sourceDocumentPageCount: reuseVerifiedSource ? copiedSourceEvidence!.pageCount : null,
                        sourceDocumentVerifiedAt: copiedSourceVerifiedAt,
                        sourceDocumentVerifiedBy: reuseVerifiedSource ? actorId : null,
                        sourceUrl: reuseVerifiedSource ? active.sourceUrl : input.sourceUrl ?? null,
                        status: 'draft',
                        effectiveFrom: input.effectiveFrom,
                        effectiveTo: null,
                        supersedesId: active.id,
                        changeSummary: input.changeSummary ?? null,
                        metadata: { ...inheritedMetadata, ...requestedMetadata },
                        publishedAt: null,
                        publishedBy: null,
                        createdBy: actorId || null,
                    })
                    .returning();

                const sourceItems = await this.getItems(tx, active);
                const batchSize = 250;
                for (let offset = 0; offset < sourceItems.length; offset += batchSize) {
                    const batch = sourceItems.slice(offset, offset + batchSize);
                    if (instrumentType === 'klasifikasi') {
                        await tx.insert(klasifikasiArsip).values(batch.map((item) => ({
                            ruleSetId: draft.id,
                            kode: item.kode,
                            sourceCode: item.sourceCode || item.kode,
                            sourceRecordKey: item.sourceRecordKey,
                            organizationalScope: item.organizationalScope || 'kementerian',
                            jenis: item.jenis,
                            keterangan: item.keterangan,
                            kategori: item.kategori,
                            parentKode: item.parentKode,
                            tipe: item.tipe,
                            level: item.level,
                            isActive: item.isActive,
                            isSelectable: item.isSelectable,
                            sourcePage: item.sourcePage,
                            contentHash: deterministicRegulatoryContentHash('klasifikasi', [item]),
                        })));
                    } else {
                        await tx.insert(jadwalRetensiArsip).values(batch.map((item) => ({
                            ruleSetId: draft.id,
                            kode: item.kode,
                            uraian: item.uraian,
                            retensiAktif: item.retensiAktif,
                            retensiInaktif: item.retensiInaktif,
                            keterangan: item.keterangan,
                            kategori: item.kategori,
                            parentKode: item.parentKode,
                            tipe: item.tipe,
                            level: item.level,
                            isActive: item.isActive,
                            isSelectable: item.isSelectable,
                            activeMonths: item.activeMonths,
                            inactiveMonths: item.inactiveMonths,
                            calculationMode: item.calculationMode,
                            dispositionCode: item.dispositionCode,
                            triggerGuidance: item.triggerGuidance,
                            sourcePage: item.sourcePage,
                            contentHash: deterministicRegulatoryContentHash('jra', [item]),
                        })));
                    }
                }

                await appendRegulatoryEvents(tx, [{
                    ruleSetId: draft.id,
                    instrumentType,
                    entityType: 'rule_set',
                    action: 'clone',
                    before: { sourceRuleSetId: active.id, sourceVersion: active.version },
                    after: {
                        version: draft.version,
                        status: draft.status,
                        itemCount: sourceItems.length,
                        sourceDocumentServerVerified: reuseVerifiedSource,
                        verifiedSourceReuseExplicit: reuseVerifiedSource,
                    },
                    reason: input.changeSummary || 'Membuat edisi kerja dari aturan aktif.',
                }], governanceContext(actorId, auditContext));

                return {
                    ruleSet: presentRuleSet(draft),
                    clonedFrom: presentRuleSet(active),
                    itemCount: sourceItems.length,
                };
            });
        } catch (error) {
            await durableFinalObjectService.compensate(copiedSourceWrite, error);
            if (isUniqueViolation(error)) {
                throw new ConflictError(`Versi ${input.version} sudah ada untuk ${instrumentType}.`);
            }
            throw error;
        }
    }

    async validateDraft(id: string): Promise<RuleSetValidationReport> {
        const [ruleSet] = await db
            .select()
            .from(regulatoryRuleSets)
            .where(eq(regulatoryRuleSets.id, id))
            .limit(1);
        if (!ruleSet) throw new NotFoundError('Versi aturan');
        if (!['draft', 'submitted', 'reviewed', 'approved'].includes(ruleSet.status)) {
            throw new ConflictError('Hanya versi dalam proses tata kelola yang dapat divalidasi untuk publikasi.');
        }

        const items = await this.getItems(db, ruleSet);
        const report = validateRegulatoryRuleItems(
            ruleSet.instrumentType as RegulatoryInstrumentType,
            items,
        );
        applyDeclaredCompletenessChecks(report, ruleSet.metadata);
        if (!ruleSet.sourceDocumentSha256) {
            addIssue(
                report.errors,
                'missing_source_hash',
                'Dokumen sumber wajib memiliki SHA-256 sebelum versi aturan dipublikasikan.',
            );
            report.valid = false;
        }
        applyGovernanceReadinessChecks(report, ruleSet, items);
        if (ruleSet.sourceDocumentBlobUrl) {
            try {
                await this.assertStoredSourceAvailable(ruleSet);
            } catch (error) {
                const safeMessage = error instanceof AppError && error.isOperational && error.statusCode < 500
                    ? error.message
                    : 'Byte PDF sumber tidak dapat diverifikasi pada penyimpanan.';
                if (!(error instanceof AppError) || error.statusCode >= 500) {
                    logger.error({ err: error, ruleSetId: id }, 'Failed to verify stored regulatory source bitstream');
                }
                addIssue(
                    report.errors,
                    'source_bitstream_unavailable',
                    safeMessage,
                );
                report.valid = false;
            }
        }
        return report;
    }

    async replaceDraftItems(
        id: string,
        input: ImportRegulatoryRuleItemsInput,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [ruleSet] = await tx
                .select()
                .from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id))
                .limit(1)
                .for('update');
            if (!ruleSet) throw new NotFoundError('Versi aturan');
            if (ruleSet.status !== 'draft') {
                throw new ConflictError('Impor hanya boleh mengganti isi versi draf. Versi terbit tidak dapat diubah.');
            }

            const instrumentType = ruleSet.instrumentType as RegulatoryInstrumentType;
            const previousItems = await this.getItems(tx, ruleSet);
            const hasWrongShape = input.items.some((item: any) => instrumentType === 'klasifikasi'
                ? !String(item.jenis || '').trim() || Boolean(item.uraian)
                : !String(item.uraian || '').trim() || Boolean(item.jenis));
            if (hasWrongShape) {
                throw new ValidationError(`Manifest item tidak sesuai dengan instrumen ${instrumentType}.`);
            }

            const items = input.items.map((item: any) => ({
                ...item,
                sourceCode: instrumentType === 'klasifikasi' ? (item.sourceCode || item.kode) : undefined,
            }));
            const report = validateRegulatoryRuleItems(instrumentType, items);
            applyDeclaredCompletenessChecks(report, ruleSet.metadata);
            if (!report.valid) throw new RegulatoryRuleSetValidationError(report);

            if (instrumentType === 'klasifikasi') {
                await tx.delete(klasifikasiArsip).where(eq(klasifikasiArsip.ruleSetId, id));
            } else {
                await tx.delete(jadwalRetensiArsip).where(eq(jadwalRetensiArsip.ruleSetId, id));
            }

            const batchSize = 250;
            for (let offset = 0; offset < items.length; offset += batchSize) {
                const batch = items.slice(offset, offset + batchSize);
                if (instrumentType === 'klasifikasi') {
                    await tx.insert(klasifikasiArsip).values(batch.map((item: any) => ({
                        ...item,
                        ruleSetId: id,
                        contentHash: deterministicRegulatoryContentHash('klasifikasi', [item]),
                    })));
                } else {
                    await tx.insert(jadwalRetensiArsip).values(batch.map((item: any) => ({
                        ...item,
                        ruleSetId: id,
                        contentHash: deterministicRegulatoryContentHash('jra', [item]),
                    })));
                }
            }

            await tx.update(regulatoryRuleSets).set({
                completenessManifestSha256: null,
                completenessVerifiedAt: null,
                completenessVerifiedBy: null,
                impactReport: null,
                impactReportSha256: null,
                impactReportGeneratedAt: null,
                impactReportGeneratedBy: null,
                updatedAt: new Date(),
            }).where(and(
                eq(regulatoryRuleSets.id, id),
                eq(regulatoryRuleSets.status, 'draft'),
            ));

            const previousByIdentity = new Map(previousItems.map((item) => [ruleIdentity(instrumentType, item), item]));
            const nextByIdentity = new Map(items.map((item) => [ruleIdentity(instrumentType, item), item]));
            const events: RegulatoryEventInput[] = [];
            for (const [identity, afterItem] of nextByIdentity) {
                const beforeItem = previousByIdentity.get(identity);
                const before = beforeItem ? comparableItem(instrumentType, beforeItem) : null;
                const after = comparableItem(instrumentType, afterItem);
                if (before && stableJson(before) === stableJson(after)) continue;
                events.push({
                    ruleSetId: id,
                    instrumentType,
                    entityType: 'item',
                    itemId: beforeItem?.id ?? null,
                    itemCode: String(afterItem.kode),
                    action: beforeItem ? 'update' : 'create',
                    before,
                    after,
                    reason: auditContext.reason || 'Impor manifest master aturan.',
                });
            }
            for (const [identity, beforeItem] of previousByIdentity) {
                if (nextByIdentity.has(identity)) continue;
                events.push({
                    ruleSetId: id,
                    instrumentType,
                    entityType: 'item',
                    itemId: beforeItem.id ?? null,
                    itemCode: String(beforeItem.kode),
                    action: 'remove',
                    before: comparableItem(instrumentType, beforeItem),
                    after: null,
                    reason: auditContext.reason || 'Butir tidak terdapat dalam manifest pengganti.',
                });
            }
            if (events.length === 0) {
                events.push({
                    ruleSetId: id,
                    instrumentType,
                    entityType: 'rule_set',
                    action: 'import_verified_no_change',
                    before: { itemCount: previousItems.length },
                    after: { itemCount: items.length, contentHash: report.contentHash },
                });
            }
            await appendRegulatoryEvents(tx, events, governanceContext(actorId, auditContext));

            return {
                ruleSet: presentRuleSet(ruleSet),
                imported: items.length,
                validation: report,
            };
        });
    }

    async assertSourceDocumentUploadAllowed(id: string): Promise<void> {
        const [ruleSet] = await db.select({ status: regulatoryRuleSets.status })
            .from(regulatoryRuleSets).where(eq(regulatoryRuleSets.id, id)).limit(1);
        if (!ruleSet) throw new NotFoundError('Versi aturan');
        if (ruleSet.status !== 'draft') {
            throw new ConflictError('PDF sumber hanya dapat diunggah ketika versi berstatus draft.');
        }
    }

    private async persistVerifiedSourceDocument(
        id: string,
        source: VerifiedSourceDocument,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
        action = 'server_verify_private_blob',
        clientBlobClaim?: ClaimClientBlobUpload,
    ) {
        assertRegulatorySourceObjectGeneration(source.blobUrl, source.objectGeneration);
        return db.transaction(async (tx: any) => {
            const [ruleSet] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!ruleSet) throw new NotFoundError('Versi aturan');
            if (ruleSet.status !== 'draft') {
                throw new ConflictError('Dokumen sumber hanya dapat diganti ketika versi berstatus draft.');
            }
            const before = {
                name: ruleSet.sourceDocumentName,
                sha256: ruleSet.sourceDocumentSha256,
                sizeBytes: ruleSet.sourceDocumentSizeBytes,
                pageCount: ruleSet.sourceDocumentPageCount,
                verifiedAt: ruleSet.sourceDocumentVerifiedAt,
                stored: Boolean(ruleSet.sourceDocumentBlobUrl),
                storageLocatorFingerprint: sourceLocatorFingerprint(
                    ruleSet.sourceDocumentBlobUrl,
                    ruleSet.sourceDocumentObjectGeneration,
                ),
            };
            const now = new Date();
            const [updated] = await tx.update(regulatoryRuleSets).set({
                sourceDocumentName: source.originalName,
                sourceDocumentSha256: source.sha256,
                sourceDocumentBlobUrl: source.blobUrl,
                sourceDocumentObjectGeneration: source.objectGeneration,
                sourceDocumentMimeType: 'application/pdf',
                sourceDocumentSizeBytes: source.sizeBytes,
                sourceDocumentPageCount: source.pageCount,
                // Hashing and PDF parsing are ingest evidence, not a malware
                // verdict. The scanner sets this timestamp only after ClamAV
                // returns clean and the exact-generation fixity baseline still
                // matches.
                sourceDocumentVerifiedAt: null,
                sourceDocumentVerifiedBy: actorId || null,
                completenessManifest: null,
                completenessManifestSha256: null,
                completenessVerifiedAt: null,
                completenessVerifiedBy: null,
                impactReport: null,
                impactReportSha256: null,
                impactReportGeneratedAt: null,
                impactReportGeneratedBy: null,
                updatedAt: now,
            }).where(and(
                eq(regulatoryRuleSets.id, id),
                eq(regulatoryRuleSets.status, 'draft'),
            )).returning();
            if (!updated) throw new ConflictError('Status draft berubah saat dokumen diverifikasi.');

            await tx.insert(fileAttachments).values({
                entityId: id,
                entityType: 'regulatory_rule_set',
                fileName: source.originalName,
                fileUrl: source.blobUrl,
                objectGeneration: source.objectGeneration,
                mimeType: 'application/pdf',
                sizeBytes: source.sizeBytes,
                sha256: source.sha256,
                storageAccess: 'private',
                uploadedBy: actorId || null,
                integrityStatus: 'baseline_recorded',
                malwareScanStatus: 'not_scanned',
            });

            if (clientBlobClaim) {
                await clientBlobUploadService.claimWithExecutor(
                    tx,
                    clientBlobClaim,
                    'regulatory_rule_set',
                    id,
                );
            }

            const after = {
                name: source.originalName,
                sha256: source.sha256,
                sizeBytes: source.sizeBytes,
                pageCount: source.pageCount,
                verifiedAt: null,
                malwareScanStatus: 'not_scanned',
                stored: true,
                storageProvider: 'vercel-private-blob',
                storageLocatorFingerprint: sourceLocatorFingerprint(
                    source.blobUrl,
                    source.objectGeneration,
                ),
            };
            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType: ruleSet.instrumentType as RegulatoryInstrumentType,
                entityType: 'source_document',
                action,
                before,
                after,
                reason: auditContext.reason || 'Byte PDF private object diunduh, di-hash, lalu dikarantina menunggu ClamAV dan verifikasi fixity.',
            }], governanceContext(actorId, auditContext));
            return {
                ruleSet: presentRuleSet(updated),
                sourceDocument: after,
            };
        });
    }

    /**
     * Small-file fallback.  The server still retains the exact accepted bytes
     * in private Blob before committing their verification evidence.
     */
    async verifySourceDocument(
        id: string,
        file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        if (file.mimetype !== 'application/pdf') {
            throw new ValidationError('Dokumen sumber harus berformat PDF.');
        }
        await this.assertSourceDocumentUploadAllowed(id);
        const { sha256, pageCount } = await inspectSourcePdf(file.buffer, file.size);
        const originalName = safeRegulatorySourceFileName(file.originalname);
        const stored = await blobStorageService.uploadUntrustedFile({
            fileName: originalName,
            mimeType: 'application/pdf',
            buffer: file.buffer,
            folder: `regulatory-sources/${id.toLowerCase()}`,
        });
        let blobUrl = stored.url;
        try {
            blobUrl = assertRegulatorySourceBlobLocator(id, blobUrl);
            return await this.persistVerifiedSourceDocument(id, {
                originalName,
                sha256,
                sizeBytes: file.size,
                pageCount,
                blobUrl,
                objectGeneration: assertRegulatorySourceObjectGeneration(blobUrl, stored.generation) ?? null,
            }, actorId, auditContext, 'server_upload_verify_private_blob');
        } catch (error) {
            await blobStorageService.deleteFile(blobUrl);
            throw error;
        }
    }

    /**
     * Large-file path: a tightly scoped client token uploads directly to Blob;
     * the application then independently retrieves and verifies those bytes.
     */
    async verifySourceDocumentFromBlob(
        id: string,
        input: VerifyRegulatorySourceBlobInput,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        if (!actorId) {
            throw new ValidationError('Aktor wajib tercatat untuk mengklaim unggahan Blob langsung.');
        }
        await this.assertSourceDocumentUploadAllowed(id);
        const claim = {
            blobUrl: input.blobUrl,
            purpose: 'regulatory_source' as const,
            uploadedBy: actorId,
        };
        const lease = await clientBlobUploadService.preAuthorizeClaim(claim, 10 * 60 * 1000);
        const verified = await retrieveAndInspectSourceBlob(
            id,
            input.blobUrl,
            lease.objectGeneration,
        );
        return this.persistVerifiedSourceDocument(id, {
            originalName: safeRegulatorySourceFileName(input.originalFileName),
            ...verified,
        }, actorId, auditContext, 'server_retrieve_verify_private_blob', claim);
    }

    async verifyCompletenessManifest(
        id: string,
        manifest: RegulatoryCompletenessManifestInput,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [ruleSet] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!ruleSet) throw new NotFoundError('Versi aturan');
            if (ruleSet.status !== 'draft') {
                throw new ConflictError('Manifest hanya dapat diverifikasi ketika versi berstatus draft.');
            }
            const items = await this.getItems(tx, ruleSet);
            const report = validateRegulatoryRuleItems(
                ruleSet.instrumentType as RegulatoryInstrumentType,
                items,
            );
            const now = new Date();
            const manifestHash = regulatoryEvidenceHash(manifest);
            const candidate = {
                ...ruleSet,
                completenessManifest: manifest,
                completenessManifestSha256: manifestHash,
                completenessVerifiedAt: now,
                completenessVerifiedBy: actorId || null,
            } as RegulatoryRuleSet;
            applyGovernanceReadinessChecks(report, candidate, items, false);
            // An impact report is generated only after this step. The remaining
            // governance errors make the manifest unfit for attestation.
            if (!report.valid) throw new RegulatoryRuleSetValidationError(report);

            const [updated] = await tx.update(regulatoryRuleSets).set({
                completenessManifest: manifest,
                completenessManifestSha256: manifestHash,
                completenessVerifiedAt: now,
                completenessVerifiedBy: actorId || null,
                impactReport: null,
                impactReportSha256: null,
                impactReportGeneratedAt: null,
                impactReportGeneratedBy: null,
                updatedAt: now,
            }).where(and(
                eq(regulatoryRuleSets.id, id),
                eq(regulatoryRuleSets.status, 'draft'),
            )).returning();
            if (!updated) throw new ConflictError('Status draft berubah saat manifest diverifikasi.');

            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType: ruleSet.instrumentType as RegulatoryInstrumentType,
                entityType: 'manifest',
                action: 'verify',
                before: ruleSet.completenessManifest as Record<string, unknown> | null,
                after: manifest,
                reason: manifest.verificationStatement,
            }], governanceContext(actorId, auditContext));
            return { ruleSet: presentRuleSet(updated), validation: report };
        });
    }

    async generateImpactReport(
        id: string,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [candidate] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!candidate) throw new NotFoundError('Versi aturan');
            if (candidate.status !== 'draft') {
                throw new ConflictError('Laporan dampak hanya dapat dibuat ketika versi berstatus draft.');
            }
            const instrumentType = candidate.instrumentType as RegulatoryInstrumentType;
            const candidateItems = await this.getItems(tx, candidate);
            const validation = validateRegulatoryRuleItems(instrumentType, candidateItems);
            applyGovernanceReadinessChecks(validation, candidate, candidateItems, false);
            if (!validation.valid) throw new RegulatoryRuleSetValidationError(validation);

            let predecessor: RegulatoryRuleSet | null = null;
            let predecessorItems: RuleItem[] = [];
            if (candidate.supersedesId) {
                [predecessor] = await tx.select().from(regulatoryRuleSets)
                    .where(eq(regulatoryRuleSets.id, candidate.supersedesId)).limit(1).for('share');
                if (!predecessor) throw new NotFoundError('Versi aturan yang digantikan');
                predecessorItems = await this.getItems(tx, predecessor);
            }
            const diff = buildRegulatoryDiff(instrumentType, candidateItems, predecessorItems);
            const affectedIds = [...diff.changed, ...diff.removed]
                .map(({ itemId }) => itemId)
                .filter((value): value is number => Number.isInteger(value));
            let archiveImpact = {
                usingPredecessor: 0,
                affectedByChangedOrRemovedRules: 0,
                operationalAffected: 0,
                legalHoldAffected: 0,
                snapshotReferences: 0,
            };
            if (predecessor) {
                const ruleSetColumn = instrumentType === 'klasifikasi'
                    ? arsip.klasifikasiRuleSetId
                    : arsip.jraRuleSetId;
                const itemColumn = instrumentType === 'klasifikasi'
                    ? arsip.klasifikasiArsipId
                    : arsip.jraItemId;
                const affectedCondition = affectedIds.length > 0
                    ? inArray(itemColumn, affectedIds)
                    : sql`false`;
                const [counts] = await tx.select({
                    usingPredecessor: sql<number>`count(*)::int`,
                    affectedByChangedOrRemovedRules: sql<number>`count(*) filter (where ${affectedCondition})::int`,
                    operationalAffected: sql<number>`count(*) filter (where ${affectedCondition} and ${arsip.disposalStatus} = 'active')::int`,
                    legalHoldAffected: sql<number>`count(*) filter (where ${affectedCondition} and ${arsip.legalHold} = true)::int`,
                }).from(arsip).where(eq(ruleSetColumn, predecessor.id));
                const snapshotRuleSetColumn = instrumentType === 'klasifikasi'
                    ? arsipRuleSnapshots.klasifikasiRuleSetId
                    : arsipRuleSnapshots.jraRuleSetId;
                const [snapshotCounts] = await tx.select({
                    count: sql<number>`count(*)::int`,
                }).from(arsipRuleSnapshots).where(eq(snapshotRuleSetColumn, predecessor.id));
                archiveImpact = {
                    usingPredecessor: Number(counts?.usingPredecessor || 0),
                    affectedByChangedOrRemovedRules: Number(counts?.affectedByChangedOrRemovedRules || 0),
                    operationalAffected: Number(counts?.operationalAffected || 0),
                    legalHoldAffected: Number(counts?.legalHoldAffected || 0),
                    snapshotReferences: Number(snapshotCounts?.count || 0),
                };
            }
            const report: RuleSetImpactReport = {
                schemaVersion: 1,
                instrumentType,
                candidateRuleSetId: candidate.id,
                predecessorRuleSetId: predecessor?.id || null,
                candidateContentHash: validation.contentHash,
                predecessorContentHash: predecessor
                    ? deterministicRegulatoryContentHash(instrumentType, predecessorItems)
                    : null,
                diff,
                archiveImpact,
            };
            const hash = regulatoryEvidenceHash(report);
            const now = new Date();
            const [updated] = await tx.update(regulatoryRuleSets).set({
                impactReport: report,
                impactReportSha256: hash,
                impactReportGeneratedAt: now,
                impactReportGeneratedBy: actorId || null,
                updatedAt: now,
            }).where(and(
                eq(regulatoryRuleSets.id, id),
                eq(regulatoryRuleSets.status, 'draft'),
            )).returning();
            if (!updated) throw new ConflictError('Status draft berubah saat laporan dampak dibuat.');
            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType,
                entityType: 'impact',
                action: 'generate',
                before: candidate.impactReport as Record<string, unknown> | null,
                after: {
                    reportHash: hash,
                    added: diff.added.length,
                    removed: diff.removed.length,
                    changed: diff.changed.length,
                    unchanged: diff.unchangedCount,
                    ...archiveImpact,
                },
                reason: auditContext.reason || 'Diff dan analisis dampak dibuat dari data persisten.',
            }], governanceContext(actorId, auditContext));
            return { ruleSet: presentRuleSet(updated), report, reportHash: hash };
        });
    }

    async submit(
        id: string,
        actorId: string,
        note: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [candidate] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!candidate) throw new NotFoundError('Versi aturan');
            if (candidate.status !== 'draft') throw new ConflictError('Hanya draft yang dapat diajukan.');
            const items = await this.getItems(tx, candidate);
            const report = validateRegulatoryRuleItems(
                candidate.instrumentType as RegulatoryInstrumentType,
                items,
            );
            applyDeclaredCompletenessChecks(report, candidate.metadata);
            applyGovernanceReadinessChecks(report, candidate, items);
            if (!report.valid) throw new RegulatoryRuleSetValidationError(report);
            await this.assertStoredSourceAvailable(candidate);
            // Seal every item while the parent is still a mutable draft. Once
            // submitted, the database trigger freezes the item collection and
            // activation may only verify (never repair) these digests.
            const dirtyItems: Array<{ id: number; hash: string }> = [];
            for (const item of items) {
                const itemHash = deterministicRegulatoryContentHash(
                    candidate.instrumentType as RegulatoryInstrumentType,
                    [item],
                );
                if (item.contentHash !== itemHash) dirtyItems.push({ id: item.id, hash: itemHash });
            }
            if (dirtyItems.length > 10 && typeof tx?.execute === 'function') {
                const valuesSql = sql.join(dirtyItems.map((entry) => sql`(${entry.id}::int, ${entry.hash}::text)`), sql`, `);
                const tableSql = candidate.instrumentType === 'klasifikasi'
                    ? sql.raw('klasifikasi_arsip')
                    : sql.raw('jadwal_retensi_arsip');
                await tx.execute(sql`
                    UPDATE ${tableSql} t
                       SET content_hash = v.hash, updated_at = now()
                      FROM (VALUES ${valuesSql}) AS v(id, hash)
                     WHERE t.id = v.id AND t.rule_set_id = ${candidate.id}`);
            } else {
                for (const entry of dirtyItems) {
                    if (candidate.instrumentType === 'klasifikasi') {
                        await tx.update(klasifikasiArsip).set({
                            contentHash: entry.hash,
                            updatedAt: new Date(),
                        }).where(and(
                            eq(klasifikasiArsip.id, entry.id),
                            eq(klasifikasiArsip.ruleSetId, candidate.id),
                        ));
                    } else {
                        await tx.update(jadwalRetensiArsip).set({
                            contentHash: entry.hash,
                            updatedAt: new Date(),
                        }).where(and(
                            eq(jadwalRetensiArsip.id, entry.id),
                            eq(jadwalRetensiArsip.ruleSetId, candidate.id),
                        ));
                    }
                }
            }
            const now = new Date();
            const publicationMetadata = {
                ...asJsonObject(candidate.metadata),
                contentHash: report.contentHash,
                contentHashAlgorithm: 'sha256',
                contentSchemaVersion: 1,
                contentItemCount: report.stats.total,
                validatedAt: now.toISOString(),
            };
            const [submitted] = await tx.update(regulatoryRuleSets).set({
                status: 'submitted',
                metadata: publicationMetadata,
                submittedAt: now,
                submittedBy: actorId,
                submissionNote: note,
                reviewedAt: null,
                reviewedBy: null,
                reviewNote: null,
                approvedAt: null,
                approvedBy: null,
                approvalNote: null,
                updatedAt: now,
            }).where(and(eq(regulatoryRuleSets.id, id), eq(regulatoryRuleSets.status, 'draft'))).returning();
            if (!submitted) throw new ConflictError('Status draft berubah saat pengajuan.');
            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType: candidate.instrumentType as RegulatoryInstrumentType,
                entityType: 'rule_set',
                action: 'submit',
                before: { status: 'draft' },
                after: { status: 'submitted', contentHash: report.contentHash },
                reason: note,
            }], governanceContext(actorId, auditContext));
            return { ruleSet: presentRuleSet(submitted), validation: report };
        });
    }

    async review(
        id: string,
        actorId: string,
        note: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [candidate] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!candidate) throw new NotFoundError('Versi aturan');
            if (candidate.status !== 'submitted') throw new ConflictError('Versi harus berstatus submitted untuk ditelaah.');
            if (
                actorId === candidate.submittedBy
                || actorId === candidate.createdBy
                || await this.isMaterialContributor(tx, id, actorId)
            ) {
                throw new ConflictError('Penyusun/pengaju tidak boleh menelaah versinya sendiri.');
            }
            const now = new Date();
            const [reviewed] = await tx.update(regulatoryRuleSets).set({
                status: 'reviewed', reviewedAt: now, reviewedBy: actorId, reviewNote: note, updatedAt: now,
            }).where(and(eq(regulatoryRuleSets.id, id), eq(regulatoryRuleSets.status, 'submitted'))).returning();
            if (!reviewed) throw new ConflictError('Status berubah saat penelaahan.');
            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType: candidate.instrumentType as RegulatoryInstrumentType,
                entityType: 'rule_set',
                action: 'review',
                before: { status: 'submitted' },
                after: { status: 'reviewed' },
                reason: note,
            }], governanceContext(actorId, auditContext));
            return presentRuleSet(reviewed);
        });
    }

    async approve(
        id: string,
        actorId: string,
        note: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [candidate] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!candidate) throw new NotFoundError('Versi aturan');
            if (candidate.status !== 'reviewed') throw new ConflictError('Versi harus berstatus reviewed untuk disetujui.');
            if (
                [candidate.createdBy, candidate.submittedBy, candidate.reviewedBy].includes(actorId)
                || await this.isMaterialContributor(tx, id, actorId)
            ) {
                throw new ConflictError('Penyusun, pengaju, dan penelaah tidak boleh menyetujui versi yang sama.');
            }
            const now = new Date();
            const [approved] = await tx.update(regulatoryRuleSets).set({
                status: 'approved', approvedAt: now, approvedBy: actorId, approvalNote: note, updatedAt: now,
            }).where(and(eq(regulatoryRuleSets.id, id), eq(regulatoryRuleSets.status, 'reviewed'))).returning();
            if (!approved) throw new ConflictError('Status berubah saat persetujuan.');
            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType: candidate.instrumentType as RegulatoryInstrumentType,
                entityType: 'rule_set',
                action: 'approve',
                before: { status: 'reviewed', reviewedBy: candidate.reviewedBy },
                after: { status: 'approved' },
                reason: note,
            }], governanceContext(actorId, auditContext));
            return presentRuleSet(approved);
        });
    }

    async returnToDraft(
        id: string,
        actorId: string,
        note: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        return db.transaction(async (tx: any) => {
            const [candidate] = await tx.select().from(regulatoryRuleSets)
                .where(eq(regulatoryRuleSets.id, id)).limit(1).for('update');
            if (!candidate) throw new NotFoundError('Versi aturan');
            if (!['submitted', 'reviewed', 'approved'].includes(candidate.status)) {
                throw new ConflictError('Hanya versi yang sedang ditelaah/disetujui yang dapat dikembalikan.');
            }
            const previousStatus = candidate.status;
            const now = new Date();
            const [draft] = await tx.update(regulatoryRuleSets).set({
                status: 'draft',
                submittedAt: null,
                submittedBy: null,
                submissionNote: null,
                reviewedAt: null,
                reviewedBy: null,
                reviewNote: null,
                approvedAt: null,
                approvedBy: null,
                approvalNote: null,
                updatedAt: now,
            }).where(and(eq(regulatoryRuleSets.id, id), eq(regulatoryRuleSets.status, previousStatus))).returning();
            if (!draft) throw new ConflictError('Status berubah saat pengembalian ke draft.');
            await appendRegulatoryEvents(tx, [{
                ruleSetId: id,
                instrumentType: candidate.instrumentType as RegulatoryInstrumentType,
                entityType: 'rule_set',
                action: 'return_to_draft',
                before: {
                    status: previousStatus,
                    submittedBy: candidate.submittedBy,
                    reviewedBy: candidate.reviewedBy,
                    approvedBy: candidate.approvedBy,
                },
                after: { status: 'draft' },
                reason: note,
            }], governanceContext(actorId, auditContext));
            return presentRuleSet(draft);
        });
    }

    async listEvents(id: string, page = 1, limit = 50) {
        await this.getById(id);
        const offset = (page - 1) * limit;
        const [{ count }] = await db.select({ count: sql<number>`count(*)::int` })
            .from(regulatoryRuleEvents).where(eq(regulatoryRuleEvents.ruleSetId, id));
        const data = await db.select().from(regulatoryRuleEvents)
            .where(eq(regulatoryRuleEvents.ruleSetId, id))
            .orderBy(desc(regulatoryRuleEvents.createdAt), desc(regulatoryRuleEvents.id))
            .limit(limit).offset(offset);
        return {
            data,
            pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
        };
    }

    async verifyEventIntegrity(id: string) {
        await this.getById(id);
        const events = await db.select().from(regulatoryRuleEvents)
            .where(eq(regulatoryRuleEvents.ruleSetId, id))
            .orderBy(asc(regulatoryRuleEvents.createdAt), asc(regulatoryRuleEvents.id));
        return verifyRegulatoryEventChain(events);
    }

    async activate(
        id: string,
        actorId?: string,
        auditContext: Omit<GovernanceAuditContext, 'actorId'> = {},
    ) {
        if (!allowsLocalRegulatoryBootstrap() && !actorId?.trim()) {
            throw new ValidationError('Keputusan aktivasi wajib mencatat superadmin yang mengesahkan instrumen.');
        }
        try {
            const activationResult = await db.transaction(async (tx: any) => {
                const [candidate] = await tx
                    .select()
                    .from(regulatoryRuleSets)
                    .where(eq(regulatoryRuleSets.id, id))
                    .limit(1)
                    .for('update');
                if (!candidate) throw new NotFoundError('Versi aturan');
                const bootstrapBaseline = allowsLocalRegulatoryBootstrap() && !actorId
                    && [KLASIFIKASI_RULE_SET_2018_ID, JRA_RULE_SET_2020_ID].includes(candidate.id)
                    && candidate.status === 'draft';
                if (!bootstrapBaseline && !actorId?.trim()) {
                    throw new ValidationError('Keputusan aktivasi wajib mencatat superadmin yang mengesahkan instrumen.');
                }
                if (!['draft', 'submitted', 'reviewed', 'approved'].includes(candidate.status)) {
                    if (['active', 'superseded', 'withdrawn'].includes(candidate.status)) {
                        throw new ConflictError('Versi yang sudah dipublikasikan tidak dapat diubah.');
                    }
                    throw new ConflictError('Hanya edisi yang belum dipublikasikan dapat diaktifkan.');
                }

                const instrumentType = candidate.instrumentType as RegulatoryInstrumentType;
                const items = await this.getItems(tx, candidate);
                const report = validateRegulatoryRuleItems(instrumentType, items);
                applyDeclaredCompletenessChecks(report, candidate.metadata);
                if (!candidate.sourceDocumentSha256) {
                    addIssue(
                        report.errors,
                        'missing_source_hash',
                        'Dokumen sumber wajib memiliki SHA-256 sebelum versi aturan dipublikasikan.',
                    );
                    report.valid = false;
                }
                applyGovernanceReadinessChecks(report, candidate, items, !bootstrapBaseline);
                if (!report.valid) throw new RegulatoryRuleSetValidationError(report);
                if (!bootstrapBaseline) await this.assertStoredSourceAvailable(candidate);
                if (candidate.effectiveFrom > jakartaToday()) {
                    throw new ValidationError(
                        'Tanggal berlaku masih di masa depan. Aktifkan versi pada atau setelah tanggal berlakunya.',
                    );
                }

                // Direct publication seals a mutable draft inside this same
                // transaction. Previously submitted content remains frozen.
                const dirtyActivationItems: Array<{ id: number; hash: string }> = [];
                for (const item of items) {
                    const itemHash = deterministicRegulatoryContentHash(instrumentType, [item]);
                    if (item.contentHash === itemHash) continue;
                    if (candidate.status !== 'draft') {
                        throw new ConflictError(
                            `Hash butir ${item.kode} berubah setelah pengajuan. Aktivasi dibatalkan.`,
                        );
                    }
                    dirtyActivationItems.push({ id: item.id, hash: itemHash });
                }
                if (dirtyActivationItems.length > 10 && typeof tx?.execute === 'function') {
                    const valuesSql = sql.join(dirtyActivationItems.map((entry) => sql`(${entry.id}::int, ${entry.hash}::text)`), sql`, `);
                    const tableSql = instrumentType === 'klasifikasi'
                        ? sql.raw('klasifikasi_arsip')
                        : sql.raw('jadwal_retensi_arsip');
                    await tx.execute(sql`
                        UPDATE ${tableSql} t
                           SET content_hash = v.hash, updated_at = now()
                          FROM (VALUES ${valuesSql}) AS v(id, hash)
                         WHERE t.id = v.id AND t.rule_set_id = ${candidate.id}`);
                } else {
                    for (const entry of dirtyActivationItems) {
                        if (instrumentType === 'klasifikasi') {
                            await tx.update(klasifikasiArsip)
                                .set({ contentHash: entry.hash, updatedAt: new Date() })
                                .where(and(
                                    eq(klasifikasiArsip.id, entry.id),
                                    eq(klasifikasiArsip.ruleSetId, candidate.id),
                                ));
                        } else {
                            await tx.update(jadwalRetensiArsip)
                                .set({ contentHash: entry.hash, updatedAt: new Date() })
                                .where(and(
                                    eq(jadwalRetensiArsip.id, entry.id),
                                    eq(jadwalRetensiArsip.ruleSetId, candidate.id),
                                ));
                        }
                    }
                }

                const [current] = await tx
                    .select()
                    .from(regulatoryRuleSets)
                    .where(and(
                        eq(regulatoryRuleSets.instrumentType, instrumentType),
                        eq(regulatoryRuleSets.status, 'active'),
                    ))
                    .limit(1)
                    .for('update');

                if (!bootstrapBaseline) {
                    const impact = asJsonObject(candidate.impactReport);
                    if ((impact.predecessorRuleSetId ?? null) !== (current?.id ?? null)) {
                        throw new ConflictError('Laporan dampak tidak lagi menunjuk versi aktif terkini. Buat ulang laporan.');
                    }
                    if (current) {
                        const currentItems = await this.getItems(tx, current);
                        const currentHash = deterministicRegulatoryContentHash(instrumentType, currentItems);
                        if (impact.predecessorContentHash !== currentHash) {
                            throw new ConflictError('Isi versi aktif berubah dari basis laporan dampak. Aktivasi dibatalkan.');
                        }
                    }
                }

                let superseded: RegulatoryRuleSet | null = null;
                if (current) {
                    if (candidate.supersedesId !== current.id) {
                        throw new ConflictError(
                            'Draft tidak lagi menunjuk versi aktif terkini. Buat clone baru dari versi aktif.',
                        );
                    }
                    if (candidate.effectiveFrom <= current.effectiveFrom) {
                        throw new ValidationError(
                            'Tanggal berlaku versi pengganti harus setelah versi aktif saat ini.',
                        );
                    }

                    const [updatedCurrent] = await tx
                        .update(regulatoryRuleSets)
                        .set({
                            status: 'superseded',
                            effectiveTo: previousIsoDate(candidate.effectiveFrom),
                            updatedAt: new Date(),
                        })
                        .where(and(
                            eq(regulatoryRuleSets.id, current.id),
                            eq(regulatoryRuleSets.status, 'active'),
                        ))
                        .returning();
                    if (!updatedCurrent) {
                        throw new ConflictError('Versi aktif berubah selama proses aktivasi.');
                    }
                    superseded = updatedCurrent;
                    await appendRegulatoryEvents(tx, [{
                        ruleSetId: current.id,
                        instrumentType,
                        entityType: 'rule_set',
                        action: 'supersede',
                        before: { status: 'active', effectiveTo: current.effectiveTo },
                        after: { status: 'superseded', effectiveTo: updatedCurrent.effectiveTo, supersededById: candidate.id },
                        reason: auditContext.reason || 'Digantikan oleh edisi yang disahkan superadmin.',
                    }], governanceContext(actorId, auditContext));
                } else if (candidate.supersedesId) {
                    throw new ConflictError('Versi yang hendak digantikan tidak lagi aktif.');
                }

                const now = new Date();
                const metadata = {
                    ...asJsonObject(candidate.metadata),
                    contentHash: report.contentHash,
                    contentHashAlgorithm: 'sha256',
                    contentSchemaVersion: 1,
                    contentItemCount: report.stats.total,
                    validatedAt: candidate.status === 'draft'
                        ? now.toISOString()
                        : asJsonObject(candidate.metadata).validatedAt || now.toISOString(),
                };
                const [activated] = await tx
                    .update(regulatoryRuleSets)
                    .set({
                        status: 'active',
                        effectiveTo: null,
                        metadata,
                        publishedAt: now,
                        publishedBy: actorId || null,
                        updatedAt: now,
                    })
                    .where(and(
                        eq(regulatoryRuleSets.id, candidate.id),
                        eq(regulatoryRuleSets.status, candidate.status),
                    ))
                    .returning();
                if (!activated) {
                    throw new ConflictError('Status edisi berubah selama proses aktivasi.');
                }

                await appendRegulatoryEvents(tx, [{
                    ruleSetId: candidate.id,
                    instrumentType,
                    entityType: 'rule_set',
                    action: bootstrapBaseline ? 'bootstrap_activate' : 'activate',
                    before: { status: candidate.status },
                    after: {
                        status: 'active',
                        contentHash: report.contentHash,
                        effectiveFrom: candidate.effectiveFrom,
                        publishedBy: actorId || null,
                        authorizationPolicy: bootstrapBaseline ? 'local_bootstrap' : 'super_admin',
                    },
                    reason: auditContext.reason || (bootstrapBaseline
                        ? 'Inisialisasi lokal edisi dasar.'
                        : 'Superadmin mengesahkan dan mengaktifkan edisi aturan yang telah tervalidasi.'),
                }], governanceContext(actorId, auditContext));

                return {
                    ruleSet: presentRuleSet(activated),
                    supersededRuleSet: superseded ? presentRuleSet(superseded) : null,
                    validation: report,
                };
            });
            invalidateRegulatoryCatalogCache();
            return activationResult;
        } catch (error) {
            if (isUniqueViolation(error)) {
                throw new ConflictError('Sudah ada versi aktif untuk jenis instrumen ini.');
            }
            throw error;
        }
    }
}

export const regulatoryRuleSetService = new RegulatoryRuleSetService();
export default regulatoryRuleSetService;
