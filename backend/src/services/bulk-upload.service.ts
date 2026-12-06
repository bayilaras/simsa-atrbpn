import crypto from 'node:crypto';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { ARCHIVE_UPLOAD_MAX_BYTES } from '../config/archive-upload.js';
import { buildBlobStorageConfig } from '../config/blob-storage.js';
import { Readable } from 'node:stream';
import { db } from '../config/database.js';
import {
    arsip,
    bulkUploadBatches,
    bulkUploadItems,
    fileAttachments,
    ocrProcessingLeases,
    type BulkUploadBatchRow,
    type BulkUploadItemRow,
} from '../db/schema/index.js';
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { ExtractedMetadata } from './ocr.service.js';
import { ocrProcessService } from './ocr-process.service.js';
import { blobStorageService } from './blob-storage.service.js';
import { createLogger } from '../utils/logger.js';
import { jakartaDate, jakartaYearMonth } from '../utils/jakarta-date.js';
import { auditLogService, type CriticalAuditContext } from './audit-log.service.js';
import {
    ocrCapacityService,
    type OcrCapacityCoordinator,
    type OcrCapacityLease,
} from './ocr-capacity.service.js';
import {
    requireImmutableObjectGeneration,
    bulkUploadObjectName,
    assertBulkObjectLocator,
    describeLocatorForLog,
} from '../storage/locator.js';
import { AppError, ServiceUnavailableError } from '../utils/errors.js';
import { sanitizeMultiBaris, sanitizeSatuBaris } from '../middlewares/sanitize.middleware.js';
import { hasUnsafeFileNameChars, sanitizeUploadFileName } from '../utils/upload-security.js';

const log = createLogger('BulkUploadService');

export const BULK_UPLOAD_LIMITS = Object.freeze({
    maxFiles: 50,
    maxFileBytes: ARCHIVE_UPLOAD_MAX_BYTES,
    maxBatchBytes: 100 * 1024 * 1024,
});

export const OCR_PROCESSING_BUDGETS = Object.freeze({
    // Migration 0026 enforces a minimum 240-second lease. Renew well before
    // that boundary and leave enough request budget for Blob acquisition.
    capacityRenewIntervalMs: 60_000,
    blobDownloadTimeoutMs: 30_000,
});

export interface BulkUploadFile {
    fileName: string;
    mimeType: string;
    buffer: Buffer;
}

export interface BulkUploadItem {
    id: string;
    fileName: string;
    status: 'pending' | 'processing' | 'completed' | 'failed' | 'confirmed';
    progress: number;
    metadata?: ExtractedMetadata;
    arsipId?: string;
    error?: string;
}

export interface BulkUploadBatch {
    batchId: string;
    unitKerjaId: string;
    createdBy: string;
    totalFiles: number;
    processedFiles: number;
    items: BulkUploadItem[];
    status: 'pending' | 'processing' | 'completed' | 'partial' | 'confirmed' | 'expired';
    createdAt: Date;
    expiresAt: Date;
}

export interface ConfirmedBulkUploadItem {
    itemId: string;
    nomorBerkas?: string;
    uraianBerkas?: string;
    kodeKlasifikasi?: string;
    tahun: number;
    jenisArsip: string;
}

export interface BulkUploadCleanupResult {
    batchesExpired: number;
    blobsDeleted: number;
    blobsFailed: number;
    blobsProtected: number;
}

export interface BulkUploadServiceOptions {
    capacityCoordinator?: OcrCapacityCoordinator;
    capacityRenewIntervalMs?: number;
    blobDownloadTimeoutMs?: number;
}

export class BulkUploadError extends Error {
    constructor(
        message: string,
        public readonly statusCode: number = 400,
        public readonly activeBatchId?: string,
        public readonly retryAfterSeconds?: number,
    ) {
        super(message);
        this.name = 'BulkUploadError';
    }
}

class OcrCapacityOwnershipError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'OcrCapacityOwnershipError';
    }
}

function isActiveBatchUniqueConflict(error: unknown): boolean {
    let current: unknown = error;
    for (let depth = 0; current && depth < 5; depth++) {
        if (typeof current !== 'object') return false;
        const record = current as Record<string, unknown>;
        if (
            record.constraint === 'bulk_upload_batches_one_active_owner_unit_idx'
            || String(record.message || '').includes('bulk_upload_batches_one_active_owner_unit_idx')
        ) {
            return true;
        }
        current = record.cause;
    }
    return false;
}

function safeBlobFileName(fileName: string): string {
    const normalized = fileName
        .normalize('NFKC')
        .replace(/[\\/]/g, '_')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/_+/g, '_')
        .slice(-180);
    return normalized || 'arsip.pdf';
}

function asMetadata(value: Record<string, unknown> | null): ExtractedMetadata | undefined {
    return value ? value as unknown as ExtractedMetadata : undefined;
}

function itemBelongsToActiveBatch() {
    return sql`exists (
        select 1
        from ${bulkUploadBatches} active_batch
        where active_batch.id = ${bulkUploadItems.batchId}
          and active_batch.status in ('pending', 'processing', 'completed', 'partial')
          and active_batch.expires_at > now()
    )`;
}

export class BulkUploadService {
    private readonly MAX_FILES = BULK_UPLOAD_LIMITS.maxFiles;
    private readonly MAX_FILE_BYTES = BULK_UPLOAD_LIMITS.maxFileBytes;
    private readonly MAX_BATCH_BYTES = BULK_UPLOAD_LIMITS.maxBatchBytes;
    private readonly BATCH_TTL_MS = 24 * 60 * 60 * 1000;
    private readonly PROCESSING_LEASE_MS = 5 * 60 * 1000;
    private readonly capacityCoordinator: OcrCapacityCoordinator;
    private readonly capacityRenewIntervalMs: number;
    private readonly blobDownloadTimeoutMs: number;

    constructor(options: BulkUploadServiceOptions = {}) {
        this.capacityCoordinator = options.capacityCoordinator || ocrCapacityService;
        this.capacityRenewIntervalMs = Math.max(
            10,
            Math.floor(options.capacityRenewIntervalMs || OCR_PROCESSING_BUDGETS.capacityRenewIntervalMs),
        );
        this.blobDownloadTimeoutMs = Math.max(
            10,
            Math.floor(options.blobDownloadTimeoutMs || OCR_PROCESSING_BUDGETS.blobDownloadTimeoutMs),
        );
    }

    validateFiles(files: BulkUploadFile[]): { valid: boolean; errors: string[] } {
        const errors: string[] = [];

        if (files.length === 0) errors.push('Tidak ada file yang diupload');
        if (files.length > this.MAX_FILES) {
            errors.push(`Maksimum ${this.MAX_FILES} file per upload. Anda mengupload ${files.length} file.`);
        }
        const totalBytes = files.reduce((total, file) => total + file.buffer.length, 0);
        if (totalBytes > this.MAX_BATCH_BYTES) {
            errors.push('Ukuran total satu batch tidak boleh melebihi 100 MB.');
        }

        files.forEach((file) => {
            if (file.mimeType !== 'application/pdf' || !/\.pdf$/i.test(file.fileName)) {
                errors.push(`File "${file.fileName}" bukan PDF. Hanya file PDF yang diperbolehkan.`);
            }
            if (!file.buffer.length || file.buffer.length > this.MAX_FILE_BYTES) {
                errors.push(`Ukuran file "${file.fileName}" harus antara 1 byte dan 10 MiB.`);
            }
            if (file.fileName.length > 255) {
                errors.push(`Nama file "${file.fileName}" melebihi 255 karakter.`);
            }
            if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
                errors.push(`File "${file.fileName}" tidak memiliki signature PDF yang valid.`);
            }
        });

        return { valid: errors.length === 0, errors };
    }

    async createBatch(
        files: BulkUploadFile[],
        unitKerjaId: string,
        createdBy: string,
    ): Promise<BulkUploadBatch> {
        const validation = this.validateFiles(files);
        if (!validation.valid) throw new BulkUploadError(validation.errors.join('; '));

        // Status, rather than wall-clock time, drives the partial unique index.
        // Tombstone stale rows first so an expired lease cannot block new work.
        await this.expireStaleOwnerBatches(createdBy, unitKerjaId);
        const existing = await this.getLatestActiveBatch(createdBy, unitKerjaId);
        if (existing) {
            throw new BulkUploadError(
                'Masih ada batch aktif untuk unit kerja ini',
                409,
                existing.batchId,
            );
        }

        const batchId = crypto.randomUUID();
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + this.BATCH_TTL_MS);
        const storedItems: Array<{
            id: string;
            fileName: string;
            mimeType: string;
            sizeBytes: number;
            blobUrl: string;
            objectGeneration: string | null;
            sha256: string;
        }> = [];

        try {
            // Reserve the bounded object namespace before provider I/O. Even
            // if no item row commits, the reconciler can discover exact names.
            await db.insert(bulkUploadBatches).values({
                id: batchId, unitKerjaId, createdBy, status: 'pending',
                totalFiles: files.length, processedFiles: 0, expiresAt,
                createdAt, updatedAt: createdAt,
            });
            // Persist every source bitstream before returning a batch ID with bounded
            // concurrency, dropping buffer references immediately to bound peak RSS.
            const UPLOAD_CONCURRENCY = 5;
            for (let start = 0; start < files.length; start += UPLOAD_CONCURRENCY) {
                const chunk = files.slice(start, start + UPLOAD_CONCURRENCY);
                const uploadedChunk = await Promise.all(chunk.map(async (file, offset) => {
                    const index = start + offset;
                    const itemId = crypto.randomUUID();
                    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
                    const sizeBytes = file.buffer.length;
                    const stored = await blobStorageService.uploadUntrustedFile({
                        fileName: `${itemId}-${safeBlobFileName(file.fileName)}`,
                        mimeType: file.mimeType,
                        buffer: file.buffer,
                        folder: `bulk-upload/${batchId}`,
                        reservedObjectName: bulkUploadObjectName(batchId, index),
                    });
                    return {
                        id: itemId,
                        fileName: file.fileName,
                        mimeType: file.mimeType,
                        sizeBytes,
                        blobUrl: stored.url,
                        objectGeneration: requireImmutableObjectGeneration(
                            stored.url,
                            stored.generation,
                        ),
                        sha256,
                    };
                }));
                storedItems.push(...uploadedChunk);
            }

            await db.transaction(async (tx) => {
                const [intent] = await tx.select().from(bulkUploadBatches)
                    .where(eq(bulkUploadBatches.id, batchId)).for('update');
                if (!intent || intent.status !== 'pending' || intent.expiresAt <= new Date()) {
                    throw new BulkUploadError('Batch unggahan telah dibatalkan atau kedaluwarsa', 409);
                }
                await tx.insert(bulkUploadItems).values(storedItems.map(({
                    id,
                    fileName,
                    mimeType,
                    sizeBytes,
                    blobUrl,
                    objectGeneration,
                    sha256,
                }) => ({
                    id,
                    batchId,
                    fileName,
                    mimeType,
                    sizeBytes,
                    sha256,
                    blobUrl,
                    objectGeneration,
                    status: 'pending' as const,
                    progress: 0,
                    createdAt,
                    updatedAt: createdAt,
                })));
            });
        } catch (error) {
            await this.compensateBlobs(storedItems.map(({ blobUrl, objectGeneration }) => ({
                locator: blobUrl,
                objectGeneration,
            })), 'batch creation');
            try {
                await db.update(bulkUploadBatches).set({ status: 'expired', updatedAt: new Date() })
                    .where(and(eq(bulkUploadBatches.id, batchId), eq(bulkUploadBatches.status, 'pending')));
            } catch (cleanupError) {
                // The pre-existing intent still expires normally if DB is down.
                log.error({ err: cleanupError, batchId }, 'Upload intent remains available for scheduled cleanup');
            }
            if (isActiveBatchUniqueConflict(error)) {
                const active = await this.getLatestActiveBatch(createdBy, unitKerjaId);
                throw new BulkUploadError(
                    'Masih ada batch aktif untuk unit kerja ini',
                    409,
                    active?.batchId,
                );
            }
            throw error;
        }

        return {
            batchId,
            unitKerjaId,
            createdBy,
            totalFiles: storedItems.length,
            processedFiles: 0,
            status: 'pending',
            createdAt,
            expiresAt,
            items: storedItems.map(({ id, fileName }) => ({
                id,
                fileName,
                status: 'pending',
                progress: 0,
            })),
        };
    }

    async initDirectBatch(
        filesMeta: Array<{ fileName: string; mimeType: string; sizeBytes: number }>,
        unitKerjaId: string,
        createdBy: string,
    ): Promise<{
        batchId: string;
        totalFiles: number;
        uploads: Array<{ index: number; pathname: string; clientToken: string }>;
    }> {
        const blobConfig = buildBlobStorageConfig();
        if (!blobConfig.ready || !process.env.BLOB_READ_WRITE_TOKEN?.trim()) {
            throw new ServiceUnavailableError('Unggah langsung ke penyimpanan berkas tidak tersedia pada lingkungan ini.');
        }

        const errors: string[] = [];
        if (filesMeta.length === 0) errors.push('Tidak ada file yang diupload.');
        if (filesMeta.length > BULK_UPLOAD_LIMITS.maxFiles) {
            errors.push(`Maksimal ${BULK_UPLOAD_LIMITS.maxFiles} file per batch.`);
        }
        let totalBytes = 0;
        for (const item of filesMeta) {
            const cleanName = item.fileName.trim();
            if (!cleanName || cleanName.length > 200 || cleanName.includes('..') || hasUnsafeFileNameChars(cleanName) || !/\.pdf$/i.test(cleanName)) {
                errors.push(`Nama berkas "${sanitizeSatuBaris(cleanName).slice(0, 60)}" tidak valid (harus .pdf, maks 200 karakter).`);
            }
            if (item.mimeType !== 'application/pdf') {
                errors.push(`Berkas "${sanitizeSatuBaris(cleanName).slice(0, 60)}" harus berformat PDF.`);
            }
            if (!Number.isInteger(item.sizeBytes) || item.sizeBytes <= 0 || item.sizeBytes > BULK_UPLOAD_LIMITS.maxFileBytes) {
                errors.push(`Ukuran berkas "${sanitizeSatuBaris(cleanName).slice(0, 60)}" melebihi batas 10 MiB.`);
            }
            totalBytes += item.sizeBytes;
        }
        if (totalBytes > BULK_UPLOAD_LIMITS.maxBatchBytes) {
            errors.push('Ukuran total satu batch tidak boleh melebihi 100 MiB.');
        }
        if (errors.length > 0) {
            throw new BulkUploadError(errors.join('; '), 400);
        }

        await this.expireStaleOwnerBatches(createdBy, unitKerjaId);
        const existing = await this.getLatestActiveBatch(createdBy, unitKerjaId);
        if (existing) {
            throw new BulkUploadError('Masih ada batch aktif untuk unit kerja ini', 409, existing.batchId);
        }

        const batchId = crypto.randomUUID();
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + this.BATCH_TTL_MS);

        try {
            await db.insert(bulkUploadBatches).values({
                id: batchId,
                unitKerjaId,
                createdBy,
                status: 'pending',
                totalFiles: filesMeta.length,
                processedFiles: 0,
                expiresAt,
                createdAt,
                updatedAt: createdAt,
            });
        } catch (error) {
            if (isActiveBatchUniqueConflict(error)) {
                const active = await this.getLatestActiveBatch(createdBy, unitKerjaId);
                throw new BulkUploadError('Masih ada batch aktif untuk unit kerja ini', 409, active?.batchId);
            }
            throw error;
        }

        try {
            const validUntil = Date.now() + 15 * 60 * 1000;
            const uploads = await Promise.all(filesMeta.map(async (_file, index) => {
                const pathname = bulkUploadObjectName(batchId, index);
                const clientToken = await generateClientTokenFromReadWriteToken({
                    pathname,
                    allowedContentTypes: ['application/pdf'],
                    maximumSizeInBytes: BULK_UPLOAD_LIMITS.maxFileBytes,
                    addRandomSuffix: false,
                    allowOverwrite: false,
                    validUntil,
                });
                return { index, pathname, clientToken };
            }));
            return { batchId, totalFiles: filesMeta.length, uploads };
        } catch (error) {
            await db.update(bulkUploadBatches)
                .set({ status: 'expired', updatedAt: new Date() })
                .where(and(eq(bulkUploadBatches.id, batchId), eq(bulkUploadBatches.status, 'pending')))
                .catch((cleanupError) => {
                    log.error({ err: cleanupError, batchId }, 'Failed to expire direct bulk batch after token error');
                });
            throw error;
        }
    }

    async finalizeDirectBatch(
        batchId: string,
        itemsMeta: Array<{ index: number; fileName: string; mimeType: string }>,
        actorId: string,
        unitKerjaId: string,
    ): Promise<BulkUploadBatch> {
        const [batchRow] = await db.select().from(bulkUploadBatches)
            .where(eq(bulkUploadBatches.id, batchId)).limit(1);
        if (!batchRow || batchRow.unitKerjaId !== unitKerjaId || batchRow.createdBy !== actorId) {
            throw new BulkUploadError('Batch tidak ditemukan', 404);
        }
        if (batchRow.status !== 'pending' || batchRow.expiresAt <= new Date()) {
            throw new BulkUploadError('Batch unggahan telah dibatalkan atau kedaluwarsa', 409);
        }

        const existingItems = await db.select({ id: bulkUploadItems.id }).from(bulkUploadItems)
            .where(eq(bulkUploadItems.batchId, batchId)).limit(1);
        if (existingItems.length > 0) {
            const existingBatch = await this.getBatch(batchId);
            if (existingBatch) return existingBatch;
        }

        if (itemsMeta.length !== batchRow.totalFiles) {
            throw new BulkUploadError('Jumlah berkas finalisasi tidak sesuai dengan batch yang dipesan.', 400);
        }
        const sorted = [...itemsMeta].sort((a, b) => a.index - b.index);
        for (let i = 0; i < sorted.length; i += 1) {
            if (sorted[i].index !== i) {
                throw new BulkUploadError('Indeks berkas finalisasi tidak valid.', 400);
            }
        }

        const storedItems: Array<{
            id: string;
            fileName: string;
            mimeType: string;
            sizeBytes: number;
            blobUrl: string;
            objectGeneration: string | null;
            sha256: string;
        }> = [];
        let aggregateBytes = 0;

        try {
            const VERIFY_CONCURRENCY = 5;
            for (let start = 0; start < sorted.length; start += VERIFY_CONCURRENCY) {
                const chunk = sorted.slice(start, start + VERIFY_CONCURRENCY);
                const verifiedChunk = await Promise.all(chunk.map(async (item) => {
                    const objectName = bulkUploadObjectName(batchId, item.index);
                    const stored = await blobStorageService.getUntrustedFileByName(objectName);
                    if (!stored) {
                        throw new BulkUploadError('Sebagian berkas belum tersimpan di penyimpanan. Unggah ulang batch.', 400);
                    }
                    const controller = new AbortController();
                    const timer = setTimeout(
                        () => controller.abort(new Error('Bulk direct upload verification timed out')),
                        OCR_PROCESSING_BUDGETS.blobDownloadTimeoutMs,
                    );
                    timer.unref?.();
                    let downloadStream: Readable | undefined;
                    try {
                        const download = await blobStorageService.downloadFile(stored.url, {
                            abortSignal: controller.signal,
                            throwOnError: true,
                        });
                        if (!download) {
                            throw new BulkUploadError('Berkas yang diunggah tidak dapat diverifikasi.', 400);
                        }
                        downloadStream = download.stream;
                        const digest = crypto.createHash('sha256');
                        let sizeBytes = 0;
                        let prefix = Buffer.alloc(0);
                        for await (const rawChunk of download.stream) {
                            const bytes = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
                            sizeBytes += bytes.length;
                            if (sizeBytes > BULK_UPLOAD_LIMITS.maxFileBytes) {
                                download.stream.destroy();
                                throw new BulkUploadError('Ukuran satu file tidak boleh melebihi 10 MiB', 400);
                            }
                            if (prefix.length < 5) {
                                prefix = Buffer.concat([prefix, bytes.subarray(0, 5 - prefix.length)]);
                            }
                            digest.update(bytes);
                        }
                        if (sizeBytes <= 0 || !prefix.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
                            throw new BulkUploadError('Berkas yang diunggah tidak memiliki signature PDF yang valid.', 400);
                        }
                        const cleanName = sanitizeUploadFileName(item.fileName, `arsip-${item.index + 1}.pdf`);
                        return {
                            id: crypto.randomUUID(),
                            fileName: cleanName,
                            mimeType: 'application/pdf',
                            sizeBytes,
                            blobUrl: stored.url,
                            objectGeneration: requireImmutableObjectGeneration(stored.url, stored.generation),
                            sha256: digest.digest('hex'),
                        };
                    } finally {
                        clearTimeout(timer);
                        if (downloadStream && !downloadStream.destroyed) {
                            downloadStream.destroy();
                        }
                    }
                }));
                for (const verified of verifiedChunk) {
                    aggregateBytes += verified.sizeBytes;
                    if (aggregateBytes > BULK_UPLOAD_LIMITS.maxBatchBytes) {
                        throw new BulkUploadError('Ukuran total satu batch tidak boleh melebihi 100 MiB', 400);
                    }
                    storedItems.push(verified);
                }
            }

            const now = new Date();
            await db.transaction(async (tx) => {
                const [intent] = await tx.select().from(bulkUploadBatches)
                    .where(eq(bulkUploadBatches.id, batchId)).for('update');
                if (!intent || intent.status !== 'pending' || intent.expiresAt <= new Date()) {
                    throw new BulkUploadError('Batch unggahan telah dibatalkan atau kedaluwarsa', 409);
                }
                const alreadyInserted = await tx.select({ id: bulkUploadItems.id }).from(bulkUploadItems)
                    .where(eq(bulkUploadItems.batchId, batchId)).limit(1);
                if (alreadyInserted.length > 0) return;
                await tx.insert(bulkUploadItems).values(storedItems.map(({
                    id, fileName, mimeType, sizeBytes, blobUrl, objectGeneration, sha256,
                }) => ({
                    id,
                    batchId,
                    fileName,
                    mimeType,
                    sizeBytes,
                    sha256,
                    blobUrl,
                    objectGeneration,
                    status: 'pending' as const,
                    progress: 0,
                    createdAt: now,
                    updatedAt: now,
                })));
            });
        } catch (error) {
            await this.compensateBlobs(storedItems.map(({ blobUrl, objectGeneration }) => ({
                locator: blobUrl,
                objectGeneration,
            })), 'direct batch finalization');
            try {
                await db.update(bulkUploadBatches).set({ status: 'expired', updatedAt: new Date() })
                    .where(and(eq(bulkUploadBatches.id, batchId), eq(bulkUploadBatches.status, 'pending')));
            } catch (cleanupError) {
                log.error({ err: cleanupError, batchId }, 'Failed to expire direct bulk batch after verification failure');
            }
            throw error;
        }

        return {
            batchId,
            unitKerjaId,
            createdBy: actorId,
            totalFiles: storedItems.length,
            processedFiles: 0,
            status: 'pending',
            createdAt: batchRow.createdAt,
            expiresAt: batchRow.expiresAt,
            items: storedItems.map(({ id, fileName }) => ({
                id,
                fileName,
                status: 'pending',
                progress: 0,
            })),
        };
    }

    async getBatchAccessMeta(batchId: string): Promise<{ batchId: string; unitKerjaId: string; createdBy: string } | null> {
        const [batch] = await db
            .select({
                batchId: bulkUploadBatches.id,
                unitKerjaId: bulkUploadBatches.unitKerjaId,
                createdBy: bulkUploadBatches.createdBy,
            })
            .from(bulkUploadBatches)
            .where(eq(bulkUploadBatches.id, batchId))
            .limit(1);
        return batch ?? null;
    }

    async getBatch(batchId: string): Promise<BulkUploadBatch | null> {
        const [batch] = await db
            .select()
            .from(bulkUploadBatches)
            .where(eq(bulkUploadBatches.id, batchId))
            .limit(1);
        if (!batch) return null;

        const items = await db
            .select()
            .from(bulkUploadItems)
            .where(eq(bulkUploadItems.batchId, batchId))
            .orderBy(asc(bulkUploadItems.createdAt));

        return this.toPublicBatch(batch, items);
    }

    /**
     * Return only the newest resumable batch owned by the authenticated user
     * in one concrete record unit. Keeping ownership in the query (including
     * for super administrators) prevents this recovery helper from becoming a
     * cross-user batch browser.
     */
    async getLatestActiveBatch(createdBy: string, unitKerjaId: string): Promise<BulkUploadBatch | null> {
        const [batch] = await db
            .select({ id: bulkUploadBatches.id })
            .from(bulkUploadBatches)
            .where(and(
                eq(bulkUploadBatches.createdBy, createdBy),
                eq(bulkUploadBatches.unitKerjaId, unitKerjaId),
                inArray(bulkUploadBatches.status, ['pending', 'processing', 'completed', 'partial']),
                gt(bulkUploadBatches.expiresAt, new Date()),
            ))
            .orderBy(desc(bulkUploadBatches.createdAt))
            .limit(1);

        return batch ? this.getBatch(batch.id) : null;
    }

    private async expireStaleOwnerBatches(createdBy: string, unitKerjaId: string): Promise<void> {
        const stale = await db
            .update(bulkUploadBatches)
            .set({ status: 'expired', confirmedAt: null, updatedAt: new Date() })
            .where(and(
                eq(bulkUploadBatches.createdBy, createdBy),
                eq(bulkUploadBatches.unitKerjaId, unitKerjaId),
                inArray(bulkUploadBatches.status, ['pending', 'processing', 'completed', 'partial']),
                lte(bulkUploadBatches.expiresAt, new Date()),
            ))
            .returning({ id: bulkUploadBatches.id });

        for (const { id } of stale) {
            const cleanup = await this.cleanupBatchBlobs(id);
            if (cleanup.blobsFailed > 0) {
                log.warn({ batchId: id, blobsFailed: cleanup.blobsFailed }, 'Stale batch cleanup will be retried');
            }
        }
    }

    async processBatch(batchId: string, maxItems: number = this.MAX_FILES): Promise<BulkUploadBatch> {
        const [batch] = await db
            .select()
            .from(bulkUploadBatches)
            .where(eq(bulkUploadBatches.id, batchId))
            .limit(1);
        if (!batch) throw new BulkUploadError('Batch unggahan tidak ditemukan.', 404);
        if (batch.status === 'confirmed' || batch.status === 'expired' || batch.expiresAt <= new Date()) {
            throw new BulkUploadError('Batch tidak dapat diproses lagi', 409);
        }
        const [{ count: persistedItems }] = await db.select({ count: sql<number>`count(*)::int` })
            .from(bulkUploadItems).where(eq(bulkUploadItems.batchId, batchId));
        if (persistedItems !== batch.totalFiles) {
            throw new BulkUploadError('Unggahan belum selesai disimpan; coba kembali setelah unggahan selesai', 409, batchId, 5);
        }

        const leaseCutoff = new Date(Date.now() - this.PROCESSING_LEASE_MS);
        const candidates = await db
            .select()
            .from(bulkUploadItems)
            .where(and(
                eq(bulkUploadItems.batchId, batchId),
                or(
                    eq(bulkUploadItems.status, 'pending'),
                    and(
                        eq(bulkUploadItems.status, 'processing'),
                        or(
                            isNull(bulkUploadItems.processingStartedAt),
                            lt(bulkUploadItems.processingStartedAt, leaseCutoff),
                        ),
                    ),
                ),
            ))
            .orderBy(asc(bulkUploadItems.createdAt))
            .limit(Math.max(1, Math.min(this.MAX_FILES, maxItems)));

        let processedItems = 0;
        for (const candidate of candidates) {
            // Acquire global capacity before mutating the item. A full
            // semaphore is retryable and must never turn a pending document
            // into a failed one. The acquisition transaction is already
            // committed when this method proceeds to Blob download/Tesseract.
            const capacity = await this.capacityCoordinator.acquire(candidate.id);
            if (!capacity.acquired) {
                if (processedItems === 0) {
                    throw new BulkUploadError(
                        'Kapasitas OCR sedang penuh. Coba lagi sebentar.',
                        503,
                        undefined,
                        capacity.retryAfterSeconds,
                    );
                }
                break;
            }

            try {
                const startedAt = new Date();
                const [claimed] = await db.update(bulkUploadItems)
                    .set({
                        status: 'processing',
                        progress: 10,
                        processingStartedAt: startedAt,
                        error: null,
                        updatedAt: startedAt,
                    })
                    .where(and(
                        eq(bulkUploadItems.id, candidate.id),
                        itemBelongsToActiveBatch(),
                        or(
                            eq(bulkUploadItems.status, 'pending'),
                            and(
                                eq(bulkUploadItems.status, 'processing'),
                                or(
                                    isNull(bulkUploadItems.processingStartedAt),
                                    lt(bulkUploadItems.processingStartedAt, leaseCutoff),
                                ),
                            ),
                        ),
                    ))
                    .returning();
                if (!claimed) continue;

                processedItems++;
                const claimStartedAt = claimed.processingStartedAt || startedAt;
                const itemClaimFence = and(
                    eq(bulkUploadItems.id, claimed.id),
                    eq(bulkUploadItems.status, 'processing'),
                    eq(bulkUploadItems.processingStartedAt, claimStartedAt),
                );
                const activeClaimFence = and(itemClaimFence, itemBelongsToActiveBatch());
                const [activeBatch] = await db.update(bulkUploadBatches)
                    .set({ status: 'processing', updatedAt: startedAt })
                    .where(and(
                        eq(bulkUploadBatches.id, batchId),
                        inArray(bulkUploadBatches.status, ['pending', 'processing', 'completed', 'partial']),
                        gt(bulkUploadBatches.expiresAt, sql`now()`),
                    ))
                    .returning({ id: bulkUploadBatches.id });
                if (!activeBatch) {
                    await db.update(bulkUploadItems)
                        .set({
                            status: 'pending',
                            progress: 0,
                            processingStartedAt: null,
                            error: null,
                            updatedAt: new Date(),
                        })
                        .where(itemClaimFence);
                    continue;
                }

                try {
                    const ocrResult = await this.withCapacityRenewal(
                        capacity.lease,
                        async (signal) => {
                            const buffer = await this.readAndVerifyBlob(claimed, signal);
                            if (signal.aborted) throw signal.reason;
                            return ocrProcessService.processPDF(buffer, signal);
                        },
                    );
                    const completedAt = new Date();
                    const [updated] = await db.update(bulkUploadItems)
                        .set(ocrResult.success ? {
                            status: 'completed',
                            progress: 100,
                            metadata: ocrResult.metadata as unknown as Record<string, unknown>,
                            error: null,
                            completedAt,
                            updatedAt: completedAt,
                        } : {
                            status: 'failed',
                            progress: 100,
                            error: ocrResult.error || 'OCR gagal',
                            completedAt,
                            updatedAt: completedAt,
                        })
                        .where(activeClaimFence)
                        .returning({ id: bulkUploadItems.id });
                    if (!updated) {
                        log.warn(
                            { itemId: claimed.id, claimStartedAt },
                            'Discarded OCR result from a stale item claim',
                        );
                    }
                } catch (error) {
                    if (error instanceof OcrCapacityOwnershipError) {
                        log.warn(
                            { err: error, itemId: claimed.id, claimStartedAt },
                            'OCR capacity ownership was lost; item returned to the retry queue',
                        );
                        await db.update(bulkUploadItems)
                            .set({
                                status: 'pending',
                                progress: 0,
                                processingStartedAt: null,
                                error: null,
                                updatedAt: new Date(),
                            })
                            .where(activeClaimFence);
                        continue;
                    }
                    const message = error instanceof BulkUploadError || (error instanceof AppError && error.isOperational)
                        ? error.message
                        : 'Pemrosesan berkas gagal.';
                    log.error({ err: error, itemId: claimed.id }, 'Bulk OCR item failed');
                    const [failed] = await db.update(bulkUploadItems)
                        .set({
                            status: 'failed',
                            progress: 100,
                            error: message,
                            completedAt: new Date(),
                            updatedAt: new Date(),
                        })
                        .where(activeClaimFence)
                        .returning({ id: bulkUploadItems.id });
                    if (!failed) {
                        log.warn(
                            { itemId: claimed.id, claimStartedAt },
                            'Discarded OCR failure from a stale item claim',
                        );
                    }
                }
            } finally {
                try {
                    const released = await this.capacityCoordinator.release(capacity.lease);
                    if (!released) {
                        log.warn({ itemId: candidate.id }, 'OCR capacity lease was not released by its token');
                    }
                } catch (error) {
                    // Fail safe: an abandoned capacity row expires according to
                    // database time and can then be reclaimed by another host.
                    log.error({ err: error, itemId: candidate.id }, 'OCR capacity lease release failed');
                }
            }
        }

        await this.refreshBatchProgress(batchId);
        const refreshed = await this.getBatch(batchId);
        if (!refreshed) throw new BulkUploadError('Batch unggahan tidak ditemukan.', 404);
        return refreshed;
    }

    async confirmBatch(
        batchId: string,
        confirmedItems: ConfirmedBulkUploadItem[],
        auditContext: CriticalAuditContext,
    ): Promise<{ created: number; failed: number; arsipIds: string[] }> {
        if (confirmedItems.length === 0) {
            throw new BulkUploadError('Minimal satu item harus dikonfirmasi');
        }
        const itemIds = confirmedItems.map(({ itemId }) => itemId);
        if (new Set(itemIds).size !== itemIds.length) {
            throw new BulkUploadError('Item konfirmasi tidak boleh duplikat');
        }

        // Fail before opening the write transaction if any source object has
        // disappeared. Confirmation never creates an archive with a dead locator.
        const sourceRows = await db
            .select()
            .from(bulkUploadItems)
            .where(and(
                eq(bulkUploadItems.batchId, batchId),
                inArray(bulkUploadItems.id, itemIds),
            ));
        if (sourceRows.length !== itemIds.length) {
            throw new BulkUploadError('Item batch tidak ditemukan', 404);
        }
        for (const item of sourceRows) {
            if (item.status !== 'completed' || item.arsipId) {
                throw new BulkUploadError(`Item ${item.id} belum siap atau sudah dikonfirmasi`, 409);
            }
            requireImmutableObjectGeneration(item.blobUrl, item.objectGeneration);
        }
        const VERIFY_CONCURRENCY = 5;
        for (let i = 0; i < sourceRows.length; i += VERIFY_CONCURRENCY) {
            const chunk = sourceRows.slice(i, i + VERIFY_CONCURRENCY);
            await Promise.all(chunk.map(async (item) => {
                const objectGeneration = requireImmutableObjectGeneration(
                    item.blobUrl,
                    item.objectGeneration,
                );
                const stored = await blobStorageService.getFile(item.blobUrl, {
                    generation: objectGeneration || undefined,
                });
                if (!stored || stored.size !== item.sizeBytes) {
                    throw new BulkUploadError(`Bitstream ${item.fileName} tidak tersedia atau berubah`, 409);
                }
            }));
        }

        return db.transaction(async (tx) => {
            const [batch] = await tx
                .select()
                .from(bulkUploadBatches)
                .where(eq(bulkUploadBatches.id, batchId))
                .for('update')
                .limit(1);
            if (!batch) throw new BulkUploadError('Batch unggahan tidak ditemukan.', 404);
            if (batch.status === 'confirmed' || batch.status === 'expired' || batch.expiresAt <= new Date()) {
                throw new BulkUploadError('Batch sudah dikonfirmasi atau kedaluwarsa', 409);
            }
            const [{ count: persistedItems }] = await tx.select({ count: sql<number>`count(*)::int` })
                .from(bulkUploadItems).where(eq(bulkUploadItems.batchId, batchId));
            if (persistedItems !== batch.totalFiles) {
                throw new BulkUploadError('Unggahan belum selesai disimpan', 409);
            }

            const lockedItems = await tx
                .select()
                .from(bulkUploadItems)
                .where(and(
                    eq(bulkUploadItems.batchId, batchId),
                    inArray(bulkUploadItems.id, itemIds),
                ))
                .for('update');
            if (
                lockedItems.length !== itemIds.length
                || lockedItems.some(item => item.status !== 'completed' || item.arsipId)
            ) {
                throw new BulkUploadError('Item batch berubah atau tidak siap dikonfirmasi', 409);
            }

            const rowById = new Map(lockedItems.map(item => [item.id, item]));
            const now = new Date();
            const defaultYear = jakartaYearMonth().year;
            const defaultDate = jakartaDate();
            const arsipValues = confirmedItems.map((confirmedItem) => {
                const item = rowById.get(confirmedItem.itemId)!;
                const metadata = asMetadata(item.metadata);
                const cleanNomorSurat = metadata?.nomorSurat ? sanitizeSatuBaris(metadata.nomorSurat).slice(0, 255) : null;
                const cleanPerihal = metadata?.perihal ? sanitizeMultiBaris(metadata.perihal).slice(0, 2000) : null;
                return {
                    unitKerjaId: batch.unitKerjaId,
                    jenisArsip: confirmedItem.jenisArsip || 'masuk',
                    mediaType: 'elektronik' as const,
                    tahun: confirmedItem.tahun || defaultYear,
                    nomorBerkas: confirmedItem.nomorBerkas || (cleanNomorSurat ? cleanNomorSurat.slice(0, 100) : null),
                    uraianBerkas: confirmedItem.uraianBerkas || cleanPerihal,
                    kodeKlasifikasi: confirmedItem.kodeKlasifikasi,
                    tanggalArsip: metadata?.tanggalSurat || defaultDate,
                    nomorSuratOriginal: cleanNomorSurat,
                    perihalOriginal: cleanPerihal,
                    tanggalSuratOriginal: metadata?.tanggalSurat,
                    extractedText: metadata?.extractedText,
                    ocrStatus: 'completed' as const,
                    ocrProcessedAt: item.completedAt || now,
                    ruleProvenanceStatus: 'pending_jra' as const,
                    retentionTriggerType: null,
                    retentionTriggerLabel: null,
                    retentionTriggerDate: null,
                    retentionTriggerEvidence: null,
                    tanggalKadaluarsa: null,
                    hasilAkhir: null,
                    createdBy: batch.createdBy,
                };
            });

            const createdArsip = arsipValues.length > 0
                ? await tx.insert(arsip).values(arsipValues).returning({ id: arsip.id })
                : [];
            if (createdArsip.length !== confirmedItems.length) {
                throw new Error('Arsip gagal dibuat');
            }

            const arsipIds = createdArsip.map((row) => row.id);
            const attachmentValues = confirmedItems.map((confirmedItem, index) => {
                const item = rowById.get(confirmedItem.itemId)!;
                return {
                    entityId: arsipIds[index],
                    entityType: 'arsip' as const,
                    fileName: item.fileName,
                    fileUrl: item.blobUrl,
                    objectGeneration: item.objectGeneration,
                    mimeType: item.mimeType,
                    sizeBytes: item.sizeBytes,
                    sha256: item.sha256,
                    storageAccess: 'private' as const,
                    uploadedBy: batch.createdBy,
                    integrityStatus: 'baseline_recorded' as const,
                    malwareScanStatus: 'not_scanned' as const,
                };
            });
            if (attachmentValues.length > 0) {
                await tx.insert(fileAttachments).values(attachmentValues);
            }

            const confirmedAt = new Date();
            if (confirmedItems.length > 0) {
                const updatePairs = confirmedItems.map((confirmedItem, index) =>
                    sql`(${confirmedItem.itemId}::uuid, ${arsipIds[index]}::uuid)`,
                );
                await tx.execute(sql`
                    UPDATE bulk_upload_items AS b
                       SET status = 'confirmed',
                           progress = 100,
                           arsip_id = v.arsip_id,
                           confirmed_at = ${confirmedAt},
                           updated_at = ${confirmedAt}
                      FROM (VALUES ${sql.join(updatePairs, sql`, `)}) AS v(id, arsip_id)
                     WHERE b.id = v.id
                       AND b.status = 'completed'`);

                const auditEntries = confirmedItems.map((confirmedItem, index) => {
                    const item = rowById.get(confirmedItem.itemId)!;
                    const newArsipId = arsipIds[index];
                    return {
                        ...auditContext,
                        action: 'create' as const,
                        entityType: 'arsip' as const,
                        entityId: newArsipId,
                        changes: {
                            after: {
                                id: newArsipId,
                                unitKerjaId: batch.unitKerjaId,
                                source: 'bulk_upload',
                                batchId,
                                itemId: item.id,
                                fileName: item.fileName,
                                sha256: item.sha256,
                            },
                        },
                    };
                });
                await auditLogService.logActionOrThrow(auditEntries, tx);
            }

            const remaining = await tx
                .select({ id: bulkUploadItems.id })
                .from(bulkUploadItems)
                .where(and(
                    eq(bulkUploadItems.batchId, batchId),
                    ne(bulkUploadItems.status, 'confirmed'),
                ))
                .limit(1);
            const batchNow = new Date();
            await tx.update(bulkUploadBatches)
                .set(remaining.length === 0 ? {
                    status: 'confirmed',
                    confirmedAt: batchNow,
                    updatedAt: batchNow,
                } : {
                    status: 'partial',
                    confirmedAt: null,
                    updatedAt: batchNow,
                })
                .where(eq(bulkUploadBatches.id, batchId));

            return { created: arsipIds.length, failed: 0, arsipIds };
        });
    }

    async cleanupOldBatches(maxAgeMs: number = this.BATCH_TTL_MS): Promise<BulkUploadCleanupResult> {
        const cutoff = new Date(Date.now() - maxAgeMs);
        const candidates = await db
            .select()
            .from(bulkUploadBatches)
            .where(and(
                ne(bulkUploadBatches.status, 'confirmed'),
                or(
                    lt(bulkUploadBatches.expiresAt, new Date()),
                    lt(bulkUploadBatches.createdAt, cutoff),
                ),
            ));
        const result: BulkUploadCleanupResult = {
            batchesExpired: 0,
            blobsDeleted: 0,
            blobsFailed: 0,
            blobsProtected: 0,
        };

        for (const candidate of candidates) {
            const [expired] = await db.update(bulkUploadBatches)
                .set({ status: 'expired', confirmedAt: null, updatedAt: new Date() })
                .where(and(
                    eq(bulkUploadBatches.id, candidate.id),
                    ne(bulkUploadBatches.status, 'confirmed'),
                ))
                .returning();
            if (!expired) continue;

            const cleanup = await this.cleanupBatchBlobs(candidate.id);
            result.blobsDeleted += cleanup.blobsDeleted;
            result.blobsFailed += cleanup.blobsFailed;
            result.blobsProtected += cleanup.blobsProtected;
            // Keep the expired batch and item rows as durable provenance. A
            // failed deletion retains blobDeletedAt=NULL and is retried later.
            result.batchesExpired++;
        }

        return result;
    }

    async cancelBatch(batchId: string): Promise<BulkUploadCleanupResult> {
        const [batch] = await db.select({ status: bulkUploadBatches.status })
            .from(bulkUploadBatches)
            .where(eq(bulkUploadBatches.id, batchId))
            .limit(1);
        if (!batch) throw new BulkUploadError('Batch unggahan tidak ditemukan.', 404);
        if (batch.status === 'confirmed') {
            throw new BulkUploadError('Batch yang sudah dikonfirmasi tidak dapat dibatalkan', 409);
        }

        const [expired] = await db.update(bulkUploadBatches)
            .set({ status: 'expired', confirmedAt: null, updatedAt: new Date() })
            .where(and(
                eq(bulkUploadBatches.id, batchId),
                ne(bulkUploadBatches.status, 'confirmed'),
            ))
            .returning({ id: bulkUploadBatches.id });
        if (!expired) throw new BulkUploadError('Status batch berubah; pembatalan ditolak', 409);

        const cleanup = await this.cleanupBatchBlobs(batchId);
        return { batchesExpired: 1, ...cleanup };
    }

    private async cleanupBatchBlobs(batchId: string): Promise<Omit<BulkUploadCleanupResult, 'batchesExpired'>> {
        const result = { blobsDeleted: 0, blobsFailed: 0, blobsProtected: 0 };
        // Step 1: Read expired batch, items, protected references, and active OCR
        // leases inside a short transaction so DB connections/locks are never held
        // across slow remote Blob HTTP calls.
        const snapshot = await db.transaction(async tx => {
            const [batch] = await tx.select().from(bulkUploadBatches)
                .where(eq(bulkUploadBatches.id, batchId)).for('update');
            if (!batch || batch.status !== 'expired') return null;
            const items = await tx.select().from(bulkUploadItems)
                .where(eq(bulkUploadItems.batchId, batchId));
            const locators = [...new Set(items.map(({ blobUrl }) => blobUrl))];
            const referenced = locators.length === 0 ? [] : await tx
                .select({ fileUrl: fileAttachments.fileUrl, driveFileId: fileAttachments.driveFileId })
                .from(fileAttachments)
                .where(or(
                    inArray(fileAttachments.fileUrl, locators),
                    inArray(fileAttachments.driveFileId, locators),
                ));
            const protectedLocators = new Set(
                referenced.flatMap(row => [row.fileUrl, row.driveFileId]).filter(Boolean) as string[],
            );
            const leasedItems = items.length === 0 ? [] : await tx
                .select({ itemId: ocrProcessingLeases.itemId })
                .from(ocrProcessingLeases)
                .where(and(
                    inArray(ocrProcessingLeases.itemId, items.map(item => item.id)),
                    gt(ocrProcessingLeases.leaseExpiresAt, sql`now()`),
                ));
            const leasedItemIds = new Set(leasedItems.map(({ itemId }) => itemId));
            return { batch, items, locators, protectedLocators, leasedItemIds };
        });

        if (!snapshot) return result;
        const { batch, items, locators, protectedLocators, leasedItemIds } = snapshot;

        // Step 2: Delete expired item blobs outside any DB transaction with bounded concurrency.
        const deletableItems = [];
        for (const item of items) {
            if (leasedItemIds.has(item.id) || protectedLocators.has(item.blobUrl)) {
                result.blobsProtected++;
                continue;
            }
            if (item.blobDeletedAt) continue;
            deletableItems.push(item);
        }

        const deletedItemIds: string[] = [];
        const DELETE_CONCURRENCY = 5;
        for (let offset = 0; offset < deletableItems.length; offset += DELETE_CONCURRENCY) {
            const chunk = deletableItems.slice(offset, offset + DELETE_CONCURRENCY);
            const outcomes = await Promise.all(chunk.map(async (item) => {
                const objectGeneration = requireImmutableObjectGeneration(
                    item.blobUrl,
                    item.objectGeneration,
                );
                const deleted = objectGeneration
                    ? await blobStorageService.deleteFileGeneration(item.blobUrl, objectGeneration)
                    : await blobStorageService.deleteFile(item.blobUrl);
                return { id: item.id, deleted };
            }));
            for (const outcome of outcomes) {
                if (outcome.deleted) {
                    result.blobsDeleted++;
                    deletedItemIds.push(outcome.id);
                } else {
                    result.blobsFailed++;
                }
            }
        }

        // Step 3: Batch-mark deleted items in a single SQL statement.
        if (deletedItemIds.length > 0) {
            await db.update(bulkUploadItems)
                .set({ blobDeletedAt: new Date(), updatedAt: new Date() })
                .where(and(
                    inArray(bulkUploadItems.id, deletedItemIds),
                    isNull(bulkUploadItems.blobDeletedAt),
                ));
        }

        // Interrupted uploads can have provider objects but no item rows. A
        // persisted batch owns at most 50 exact names; never enumerate storage.
        if (items.length < batch.totalFiles) {
            const locatorSet = new Set(locators);
            for (let index = 0; index < batch.totalFiles; index++) {
                try {
                    const objectName = bulkUploadObjectName(batchId, index);
                    const stored = await blobStorageService.getUntrustedFileByName(objectName);
                    if (!stored) continue;
                    assertBulkObjectLocator(stored.url, objectName);
                    if (locatorSet.has(stored.url)) continue;
                    const [references, linkedItems] = await Promise.all([
                        db.select({ id: fileAttachments.id }).from(fileAttachments)
                            .where(or(eq(fileAttachments.fileUrl, stored.url), eq(fileAttachments.driveFileId, stored.url)))
                            .limit(1),
                        db.select({ id: bulkUploadItems.id }).from(bulkUploadItems)
                            .where(eq(bulkUploadItems.blobUrl, stored.url)).limit(1),
                    ]);
                    if (references.length || linkedItems.length) {
                        result.blobsProtected++;
                        continue;
                    }
                    const generation = requireImmutableObjectGeneration(stored.url, stored.generation);
                    const deleted = generation
                        ? await blobStorageService.deleteFileGeneration(stored.url, generation)
                        : await blobStorageService.deleteFile(stored.url);
                    if (deleted) result.blobsDeleted++;
                    else result.blobsFailed++;
                } catch (error) {
                    result.blobsFailed++;
                    log.error({ err: error, batchId, index }, 'Reserved bulk object cleanup will retry');
                }
            }
        }
        return result;
    }

    private async refreshBatchProgress(batchId: string): Promise<void> {
        const items = await db.select({ status: bulkUploadItems.status })
            .from(bulkUploadItems)
            .where(eq(bulkUploadItems.batchId, batchId));
        const processedFiles = items.filter(({ status }) => (
            status === 'completed' || status === 'failed' || status === 'confirmed'
        )).length;
        const failed = items.filter(({ status }) => status === 'failed').length;
        const unfinished = items.some(({ status }) => status === 'pending' || status === 'processing');
        const status = unfinished
            ? 'processing'
            : failed > 0
                ? 'partial'
                : 'completed';
        await db.update(bulkUploadBatches)
            .set({ processedFiles, status, updatedAt: new Date() })
            .where(and(
                eq(bulkUploadBatches.id, batchId),
                ne(bulkUploadBatches.status, 'expired'),
                ne(bulkUploadBatches.status, 'confirmed'),
            ));
    }

    /** Keep a global slot alive without holding a database transaction during I/O/OCR. */
    private async withCapacityRenewal<T>(
        lease: OcrCapacityLease,
        operation: (signal: AbortSignal) => Promise<T>,
    ): Promise<T> {
        const controller = new AbortController();
        let stopped = false;
        let renewalTimer: NodeJS.Timeout | null = null;
        const renewalState: { inFlight: Promise<void> | null } = { inFlight: null };
        let ownershipLost: OcrCapacityOwnershipError | null = null;

        const loseOwnership = (message: string, cause?: unknown) => {
            if (ownershipLost) return;
            ownershipLost = new OcrCapacityOwnershipError(
                message,
                cause === undefined ? undefined : { cause },
            );
            controller.abort(ownershipLost);
        };
        const scheduleRenewal = () => {
            if (stopped || ownershipLost || renewalTimer) return;
            renewalTimer = setTimeout(() => {
                renewalTimer = null;
                const pending = (async () => {
                    try {
                        const renewed = await this.capacityCoordinator.renew(lease);
                        if (!renewed) {
                            loseOwnership('Lease kapasitas OCR tidak lagi dimiliki oleh proses ini');
                            return;
                        }
                        lease.leaseExpiresAt = renewed.leaseExpiresAt;
                    } catch (error) {
                        // A transient renewal error does not prove ownership was
                        // lost. Retry on the next heartbeat, then require one
                        // successful token-checked renewal before committing.
                        log.error({ err: error, itemId: lease.itemId }, 'OCR capacity lease renewal failed');
                    }
                })();
                renewalState.inFlight = pending;
                void pending.finally(() => {
                    if (renewalState.inFlight === pending) renewalState.inFlight = null;
                    scheduleRenewal();
                });
            }, this.capacityRenewIntervalMs);
            renewalTimer.unref?.();
        };

        scheduleRenewal();
        let value!: T;
        let operationError: unknown;
        let operationFailed = false;
        try {
            try {
                value = await operation(controller.signal);
            } catch (error) {
                operationFailed = true;
                operationError = error;
            }

            stopped = true;
            if (renewalTimer) clearTimeout(renewalTimer);
            renewalTimer = null;
            if (renewalState.inFlight) await renewalState.inFlight;

            if (ownershipLost) throw ownershipLost;
            if (operationFailed) throw operationError;

            // Fence the commit with one last database-authoritative renewal.
            // A stale worker may finish CPU work, but it can never persist it.
            let renewed: OcrCapacityLease | null;
            try {
                renewed = await this.capacityCoordinator.renew(lease);
            } catch (error) {
                throw new OcrCapacityOwnershipError(
                    'Kepemilikan lease OCR tidak dapat diverifikasi sebelum penyimpanan hasil',
                    { cause: error },
                );
            }
            if (!renewed) {
                throw new OcrCapacityOwnershipError(
                    'Lease kapasitas OCR kedaluwarsa sebelum hasil dapat disimpan',
                );
            }
            lease.leaseExpiresAt = renewed.leaseExpiresAt;
            return value;
        } finally {
            stopped = true;
            if (renewalTimer) clearTimeout(renewalTimer);
            const pending = renewalState.inFlight;
            if (pending) await pending.catch(() => undefined);
        }
    }

    private async readAndVerifyBlob(
        item: BulkUploadItemRow,
        capacitySignal?: AbortSignal,
    ): Promise<Buffer> {
        let stream: Readable | null = null;
        let aborted = false;
        let rejectAbort!: (reason: Error) => void;
        const abortPromise = new Promise<never>((_resolve, reject) => {
            rejectAbort = reject;
        });
        const abort = (reason: unknown) => {
            if (aborted) return;
            aborted = true;
            stream?.destroy();
            rejectAbort(reason instanceof Error ? reason : new BulkUploadError('Pengunduhan bitstream dibatalkan'));
        };
        const onCapacityAbort = () => abort(capacitySignal?.reason);
        if (capacitySignal?.aborted) onCapacityAbort();
        else capacitySignal?.addEventListener('abort', onCapacityAbort, { once: true });

        const downloadController = new AbortController();
        const timeout = setTimeout(() => {
            const err = new BulkUploadError('Waktu pengunduhan bitstream sumber habis');
            downloadController.abort(err);
            abort(err);
        }, this.blobDownloadTimeoutMs);
        timeout.unref?.();
        const combinedSignal = capacitySignal
            ? AbortSignal.any([capacitySignal, downloadController.signal])
            : downloadController.signal;

        let drained = false;
        try {
            const objectGeneration = requireImmutableObjectGeneration(
                item.blobUrl,
                item.objectGeneration,
            );
            const downloadPromise = blobStorageService.downloadFile(item.blobUrl, {
                generation: objectGeneration || undefined,
                abortSignal: combinedSignal,
            }).then((download) => {
                if (aborted) download?.stream.destroy();
                return download;
            });
            const download = await Promise.race([downloadPromise, abortPromise]);
            if (!download) throw new BulkUploadError('Bitstream sumber tidak dapat dibaca dari object storage');
            stream = download.stream;
            if (aborted) {
                stream.destroy();
                throw capacitySignal?.reason || new BulkUploadError('Pengunduhan bitstream dibatalkan');
            }
            if (download.mimeType !== 'application/pdf') throw new BulkUploadError('Mime type bitstream bukan PDF');

            const readStream = (async () => {
                const chunks: Buffer[] = [];
                let total = 0;
                for await (const chunk of stream!) {
                    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                    total += bytes.length;
                    if (total > this.MAX_FILE_BYTES || total > item.sizeBytes) {
                        throw new BulkUploadError('Ukuran bitstream berubah atau melebihi batas');
                    }
                    chunks.push(bytes);
                }
                drained = true;
                return Buffer.concat(chunks);
            })();
            const buffer = await Promise.race([readStream, abortPromise]);
            const actualHash = crypto.createHash('sha256').update(buffer).digest('hex');
            if (buffer.length !== item.sizeBytes || actualHash !== item.sha256) {
                throw new BulkUploadError('Integritas bitstream sumber tidak cocok');
            }
            return buffer;
        } finally {
            clearTimeout(timeout);
            capacitySignal?.removeEventListener('abort', onCapacityAbort);
            if (!drained) {
                downloadController.abort();
                stream?.destroy();
            }
        }
    }

    private toPublicBatch(batch: BulkUploadBatchRow, items: BulkUploadItemRow[]): BulkUploadBatch {
        return {
            batchId: batch.id,
            unitKerjaId: batch.unitKerjaId,
            createdBy: batch.createdBy,
            totalFiles: batch.totalFiles,
            processedFiles: batch.processedFiles,
            status: batch.status as BulkUploadBatch['status'],
            createdAt: batch.createdAt,
            expiresAt: batch.expiresAt,
            items: items.map(item => ({
                id: item.id,
                fileName: item.fileName,
                status: item.status as BulkUploadItem['status'],
                progress: item.progress,
                metadata: asMetadata(item.metadata),
                arsipId: item.arsipId || undefined,
                error: item.error || undefined,
            })),
        };
    }

    private async compensateBlobs(
        objects: Array<{ locator: string; objectGeneration: string | null }>,
        context: string,
    ): Promise<void> {
        for (const { locator, objectGeneration: candidateGeneration } of objects) {
            const objectGeneration = requireImmutableObjectGeneration(locator, candidateGeneration);
            const deleted = objectGeneration
                ? await blobStorageService.deleteFileGeneration(locator, objectGeneration)
                : await blobStorageService.deleteFile(locator);
            if (!deleted) {
                log.error({ object: describeLocatorForLog(locator), context }, 'Blob compensation failed; manual cleanup required');
            }
        }
    }
}

export const bulkUploadService = new BulkUploadService();
export default bulkUploadService;
