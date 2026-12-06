import { Router, Response } from 'express';
import type { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import { db } from '../config/database';
import { fileAttachments, suratKeluar, suratMasuk } from '../db/schema';
import { AuthRequest, authMiddleware } from '../middlewares/auth.middleware';
import { validateIdParam } from '../middlewares/validate.middleware';
import { auditLogService } from '../services/audit-log.service';
import { blobStorageService } from '../services/blob-storage.service';
import { recordAccessService, RecordEntityType } from '../services/record-access.service';
import { isFileReleased, quarantinedFileScanState } from '../services/file-release-policy.js';
import { berkasHanyaTayang } from '../services/access/berkas-akses.js';
import { createLogger } from '../utils/logger';
import { contentDisposition } from '../utils/content-disposition.js';
import {
    normalizeStoredObjectLocator,
    requireImmutableObjectGeneration,
} from '../storage/locator.js';

const log = createLogger('FileAccessRoutes');
const router = Router();

router.use(authMiddleware);
router.use('/:entityType/:entityId', validateIdParam('entityId'));

function normalizeBlobLocator(value: string | null | undefined): string | null {
    return normalizeStoredObjectLocator(value);
}

async function streamAuthorizedFile(
    req: AuthRequest,
    res: Response,
    details: {
        locator: string;
        objectGeneration?: string | null;
        fileName: string;
        auditEntityType: 'surat_masuk' | 'surat_keluar' | 'file_attachment';
        auditEntityId: string;
        parentType?: RecordEntityType;
        parentId?: string;
        grantId?: string | null;
        accessPurpose?: string | null;
        grantAccessMode?: 'view' | 'download' | 'manage' | null;
        grantExpiresAt?: Date | null;
        classification?: string | null;
        via?: 'owner' | 'pengawas' | 'peserta' | null;
        rangkaianId?: string | null;
    },
) {
    const download = req.query.download === '1';
    if (download && berkasHanyaTayang(details)) {
        return res.status(403).json({
            error: 'Download not approved',
            message: 'Persetujuan hanya mengizinkan penayangan, bukan pengunduhan.',
        });
    }

    if (details.grantId) {
        const grantStillActive = await recordAccessService.markGrantUsed(details.grantId);
        if (!grantStillActive) {
            return res.status(403).json({
                error: 'Access grant expired',
                message: 'Persetujuan akses telah berakhir atau dicabut.',
            });
        }
    }

    const controller = new AbortController();
    const downloadTimer = setTimeout(() => {
        controller.abort(new Error('File download stream timed out'));
    }, 60_000);
    downloadTimer.unref?.();
    let stream: Readable | undefined;
    let streaming = false;
    const cleanup = () => {
        clearTimeout(downloadTimer);
        res.off('close', disconnected);
        res.off('finish', cleanup);
    };
    const disconnected = () => {
        if (!res.writableFinished) {
            controller.abort();
            stream?.destroy();
        }
        cleanup();
    };
    const responseClosed = () => controller.signal.aborted || res.destroyed || res.writableEnded;
    res.once('close', disconnected);
    res.once('finish', cleanup);
    try {
        if (responseClosed()) return;
        const objectGeneration = requireImmutableObjectGeneration(
            details.locator,
            details.objectGeneration,
        );
        const stored = await blobStorageService.downloadFile(details.locator, {
            generation: objectGeneration || undefined,
            abortSignal: controller.signal,
        });
        stream = stored?.stream;
        stream?.on('error', (error) => {
            // A cancelled provider request can still report an asynchronous
            // stream error. Keep it handled without writing to a closed socket.
            if (responseClosed()) return;
            log.error({ err: error, entityId: details.auditEntityId }, 'Blob stream failed');
            stream?.destroy();
            if (!res.headersSent) res.status(502).end();
            else res.destroy();
        });
        if (responseClosed()) {
            // A provider may resolve after cancellation instead of rejecting.
            stream?.destroy();
            return;
        }
        if (!stored) return res.status(404).json({ error: 'File not found', message: 'Berkas tidak ditemukan.' });

        const INLINE_SAFE_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
        const normalizedMime = (stored.mimeType || '').split(';')[0].trim().toLowerCase();
        const isSafeInlineMime = INLINE_SAFE_MIMES.has(normalizedMime);
        const responseMime = isSafeInlineMime ? normalizedMime : 'application/octet-stream';
        const dispositionMode = download || !isSafeInlineMime ? 'attachment' : 'inline';

        res.setHeader('Content-Type', responseMime);
        res.setHeader('Content-Disposition', contentDisposition(dispositionMode, details.fileName, stored.fileName));
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');

        await auditLogService.logActionOrThrow({
            userId: req.user?.id,
            userEmail: req.user?.email,
            action: download ? 'download' : 'view',
            entityType: details.auditEntityType,
            entityId: details.auditEntityId,
            changes: {
                ...(details.parentType && details.parentId
                    ? { parentType: details.parentType, parentId: details.parentId }
                    : {}),
                ...(details.grantId
                    ? {
                        grantId: details.grantId,
                        approvedPurpose: details.accessPurpose,
                        accessMode: details.grantAccessMode,
                        grantExpiresAt: details.grantExpiresAt,
                        classification: details.classification,
                    }
                    : {}),
                ...(details.via && details.via !== 'owner'
                    ? { via: details.via, rangkaianId: details.rangkaianId ?? null }
                    : {}),
            },
            ipAddress: req.ip,
        });
        if (responseClosed()) {
            stored.stream.destroy();
            return;
        }
        streaming = true;
        stored.stream.pipe(res);
    } catch (error) {
        // The storage stream may already hold a provider connection. Close it
        // before failing the request so an unavailable audit trail cannot leak
        // either protected bytes or transport resources.
        stream?.destroy();
        if (responseClosed()) return;
        throw error;
    } finally {
        // While piping, finish/close owns cleanup. Every early exit releases
        // the listeners even if storage or audit rejects before piping starts.
        if (!streaming) cleanup();
    }
}

router.get('/:entityType/:entityId', async (req: AuthRequest, res: Response) => {
    try {
        const entityType = String(req.params.entityType);
        const entityId = String(req.params.entityId);

        if (entityType === 'attachment') {
            const [attachment] = await db
                .select()
                .from(fileAttachments)
                .where(eq(fileAttachments.id, entityId))
                .limit(1);

            if (!attachment || !['surat_masuk', 'surat_keluar', 'arsip'].includes(attachment.entityType)) {
                return res.status(404).json({ error: 'File not found', message: 'Berkas tidak ditemukan.' });
            }

            const parentType = attachment.entityType as RecordEntityType;
            const access = parentType === 'arsip'
                ? { ...(await recordAccessService.check(req.user, parentType, attachment.entityId)), via: 'owner' as const, rangkaianId: null }
                : await recordAccessService.checkRead(req.user, parentType, attachment.entityId);
            if (!access.exists || !access.allowed) {
                return res.status(404).json({ error: 'File not found', message: 'Berkas tidak ditemukan.' });
            }

            if (!isFileReleased(attachment)) {
                return res.status(423).json({
                    error: 'File quarantined',
                    scanState: quarantinedFileScanState(attachment),
                    message: 'Bitstream belum dinyatakan bersih dan utuh oleh kontrol ingest.',
                });
            }

            const locator = normalizeBlobLocator(attachment.fileUrl || attachment.driveFileId);
            if (!locator) return res.status(404).json({ error: 'File not found', message: 'Berkas tidak ditemukan.' });

            return await streamAuthorizedFile(req, res, {
                locator,
                objectGeneration: attachment.objectGeneration,
                fileName: attachment.fileName || 'lampiran',
                auditEntityType: 'file_attachment',
                auditEntityId: attachment.id,
                parentType,
                parentId: attachment.entityId,
                grantId: access.grantId,
                accessPurpose: access.accessPurpose,
                grantAccessMode: access.grantAccessMode,
                grantExpiresAt: access.grantExpiresAt,
                classification: access.classification,
                via: access.via,
                rangkaianId: access.rangkaianId,
            });
        }

        if (!['surat_masuk', 'surat_keluar'].includes(entityType)) {
            return res.status(400).json({ error: 'Unsupported entity type', message: 'Jenis data tidak dikenali.' });
        }

        const access = await recordAccessService.checkRead(req.user, entityType as 'surat_masuk' | 'surat_keluar', entityId);
        if (!access.exists || !access.allowed) {
            return res.status(404).json({ error: 'File not found', message: 'Berkas tidak ditemukan.' });
        }

        const [record] = entityType === 'surat_masuk'
            ? await db.select({ filePath: suratMasuk.filePath, fileName: suratMasuk.fileOriginalName })
                .from(suratMasuk).where(eq(suratMasuk.id, entityId)).limit(1)
            : await db.select({ filePath: suratKeluar.filePath, fileName: suratKeluar.fileOriginalName })
                .from(suratKeluar).where(eq(suratKeluar.id, entityId)).limit(1);

        const locator = normalizeBlobLocator(record?.filePath);
        if (!locator) return res.status(404).json({ error: 'File not found', message: 'Berkas tidak ditemukan.' });

        // Keep the registered private object tied to this exact parent and
        // locator, and serve it only after the scan released that registration.
        const registrations = await db
            .select()
            .from(fileAttachments)
            .where(and(
                eq(fileAttachments.entityType, entityType),
                eq(fileAttachments.entityId, entityId),
            ));
        const matchingRegistrations = registrations.filter((registration) => {
            const registeredLocator = normalizeBlobLocator(
                registration.fileUrl || registration.driveFileId,
            );
            return registeredLocator === locator;
        });
        const releasedRegistration = matchingRegistrations.find(isFileReleased);
        if (!releasedRegistration) {
            return res.status(423).json({ error: 'File quarantined',
                scanState: matchingRegistrations.length === 1 ? quarantinedFileScanState(matchingRegistrations[0]) : 'unavailable',
                message: 'Dokumen belum tersedia untuk dibuka.' });
        }

        return await streamAuthorizedFile(req, res, {
            locator,
            objectGeneration: releasedRegistration.objectGeneration,
            fileName: record?.fileName || 'dokumen',
            auditEntityType: entityType as 'surat_masuk' | 'surat_keluar',
            auditEntityId: entityId,
            grantId: access.grantId,
            accessPurpose: access.accessPurpose,
            grantAccessMode: access.grantAccessMode,
            grantExpiresAt: access.grantExpiresAt,
            classification: access.classification,
            via: access.via,
            rangkaianId: access.rangkaianId,
        });
    } catch (error) {
        log.error({ err: error }, 'Authorized file retrieval failed');
        if (!res.headersSent) return res.status(500).json({ error: 'Failed to retrieve file', message: 'Berkas gagal dibuka. Silakan coba lagi.' });
        return res.end();
    }
});

export default router;
