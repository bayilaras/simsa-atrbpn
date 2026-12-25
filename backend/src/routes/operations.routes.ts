import { Router, type Response } from 'express';
import { authMiddleware, type AuthRequest } from '../middlewares/auth.middleware.js';
import { roleMiddleware } from '../middlewares/role.middleware.js';
import { httpMetrics } from '../services/http-metrics.service.js';
import { pool } from '../config/database.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getOperationsStatus, invalidateOperationsStatus } from '../services/operations-status.service.js';
import { hasWaitingScanWork, listFailedScans, recordScannerRun, requeueFailedScans } from '../services/malware-scan-requeue.service.js';
import { sensitiveLimiter } from '../middlewares/rate-limiter.middleware.js';
import { getReadiness } from '../services/readiness.service.js';
import { scheduleMalwareScanWake } from '../services/malware-scan-dispatch.service.js';
import { MALWARE_DEFINITION_REFRESH_BEFORE_MS } from '../services/malware-scanner.service.js';
import { getObjectStorageConfigurationStatus, parseReconcileBatchSize } from '../config/blob-storage.js';
import { isValidAutomationSecret } from '../config/env.js';
import { measureStorageLatency, vercelBlobLatencyClient } from '../services/storage-latency.service.js';
import { clientBlobUploadService } from '../services/client-blob-upload.service.js';
import { kirimPengingatTenggat } from '../services/pengingat-tenggat.service.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('OperationsRoutes');
const router = Router();
// Dedicated automation credentials, never an application session.
function bearerAuthorized(supplied: string, secret: string) {
    if (!isValidAutomationSecret(secret) || supplied.length === 0 || supplied.length > 512) return false;
    const suppliedDigest = createHash('sha256').update(supplied, 'utf8').digest();
    const expectedDigest = createHash('sha256').update(`Bearer ${secret}`, 'utf8').digest();
    return timingSafeEqual(suppliedDigest, expectedDigest);
}
const monitorAuthorized = (supplied: string) => bearerAuthorized(supplied, process.env.OPERATIONS_MONITOR_TOKEN || '');

router.get('/probe', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!monitorAuthorized(req.get('authorization') || '')) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    const result = await getOperationsStatus();
    res.status(result.status === 'healthy' ? 200 : 503).json({
        timestamp: result.timestamp, status: result.status,
        checks: result.checks.map(({ id, status }) => ({ id, status })),
    });
});
// Acceleration only, like an upload: it never changes queue or quarantine
// state. Wakes once less than the refresh margin of the 24-hour antivirus
// definition lease remains, so the woken scanner renews it before it lapses,
// and whenever a file has waited for its scan longer than an upload's own
// wake should take (that wake may have failed or been cut short).
async function wakeScannerIfDue(res: Response) {
    let worker: { state?: unknown; required?: unknown; definitionsExpiresAt?: unknown } = {};
    try {
        const readiness = await getReadiness() as { dependencies?: { malwareWorker?: typeof worker } };
        worker = readiness?.dependencies?.malwareWorker ?? {};
    } catch { /* Unknown verification is treated as expired. */ }
    if (worker.state === 'disabled' || worker.required === false) {
        res.json({ status: 'not_required' });
        return;
    }
    const expires = typeof worker.definitionsExpiresAt === 'string' ? Date.parse(worker.definitionsExpiresAt) : NaN;
    if (worker.state === 'ready' && expires - Date.now() > MALWARE_DEFINITION_REFRESH_BEFORE_MS) {
        // An unreadable queue is treated as waiting work, never as an empty one.
        const waiting = await hasWaitingScanWork().catch(() => true);
        if (!waiting) {
            res.json({ status: 'fresh' });
            return;
        }
    }
    if (!scheduleMalwareScanWake()) {
        res.status(503).json({ status: 'unavailable' });
        return;
    }
    res.status(202).json({ status: 'scheduled' });
}
// Hourly GitHub monitor (best-effort schedule).
router.post('/scanner-wake', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!monitorAuthorized(req.get('authorization') || '')) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    await wakeScannerIfDue(res);
});
// Vercel Cron (backend/vercel.json) sends GET with `Bearer ${CRON_SECRET}`.
router.get('/scanner-wake', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!bearerAuthorized(req.get('authorization') || '', process.env.CRON_SECRET || '')) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    await wakeScannerIfDue(res);
});
// Daily Vercel Cron, authenticated like the scanner-wake cron. Deletes direct
// uploads whose lease expired without the letter, archive or rule set being
// saved; the service reserves each lease first, so a claimed upload is never
// touched. Expired bulk-upload batches stay with their own cleanup.
router.get('/upload-reconcile', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!bearerAuthorized(req.get('authorization') || '', process.env.CRON_SECRET || '')) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    const storage = getObjectStorageConfigurationStatus();
    if (storage.provider !== 'vercel-blob-private' || !storage.ready) {
        res.json({ status: 'not_supported' });
        return;
    }
    try {
        let batchSize = 100;
        try {
            batchSize = parseReconcileBatchSize();
        } catch {
            log.warn('Invalid CLIENT_BLOB_RECONCILE_BATCH_SIZE; falling back to 100');
        }
        const { examined, deleted, failed } = await clientBlobUploadService.cleanupExpired(batchSize);
        // A failed deletion keeps its lease and is retried on a later run.
        res.status(failed ? 503 : 200).json({ status: failed ? 'incomplete' : 'reconciled', examined, deleted, failed });
    } catch (error) {
        log.error({ err: error }, 'Upload reconcile endpoint failed');
        res.status(503).json({ status: 'failed' });
    }
});
// Vercel Cron: daily deadline digest by email, counts only. Off unless
// SIMSA_DEADLINE_DIGEST_ENABLED=true and SMTP is configured; at most one run
// per WIB date. The response carries counts only, never an address.
router.get('/deadline-digest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!bearerAuthorized(req.get('authorization') || '', process.env.CRON_SECRET || '')) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    try {
        const hasil = await kirimPengingatTenggat();
        res.status(hasil.status === 'incomplete' ? 503 : 200).json(hasil);
    } catch (error) {
        log.error({ err: error }, 'Deadline digest endpoint failed');
        res.status(503).json({ status: 'failed' });
    }
});
// Operator-dispatched measurement (Operations Monitor input), never scheduled:
// each run writes, reads and deletes six small private probe objects.
let storageLatencyInFlight = false;
router.post('/storage-latency', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!monitorAuthorized(req.get('authorization') || '')) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    const storage = getObjectStorageConfigurationStatus();
    if (storage.provider !== 'vercel-blob-private' || !storage.ready) {
        res.json({ status: 'not_supported' });
        return;
    }
    if (storageLatencyInFlight) {
        res.status(429).json({ status: 'busy' });
        return;
    }
    storageLatencyInFlight = true;
    try {
        const measurement = await measureStorageLatency(vercelBlobLatencyClient, { sizes: [16 * 1024, 1024 * 1024], rounds: 3 });
        res.json({ status: 'measured', provider: storage.provider, functionRegion: process.env.VERCEL_REGION || null, ...measurement });
    } catch (error) {
        log.error({ err: error }, 'Storage latency measurement failed');
        res.status(503).json({ status: 'failed' });
    } finally {
        storageLatencyInFlight = false;
    }
});
router.use(authMiddleware);
router.use(roleMiddleware(['super_admin']));
router.get('/status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: await getOperationsStatus() });
});
// Failed scans only; infected files are never listed or requeued.
router.get('/scan-failures', async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
        res.json({ success: true, data: await listFailedScans(req.user) });
    } catch (error) {
        log.error({ err: error }, 'Failed to list failed malware scans');
        res.status(503).json({ success: false, message: 'Daftar berkas yang gagal dipindai belum dapat dimuat. Coba lagi beberapa saat lagi.' });
    }
});
async function requeueScans(req: AuthRequest, res: Response, attachmentId?: string) {
    res.setHeader('Cache-Control', 'no-store');
    if (Object.keys(req.query).length || (req.body != null
        && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length))
        || (attachmentId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attachmentId))) {
        res.status(400).json({ success: false, message: 'Permintaan antre ulang tidak valid.' });
        return;
    }
    try {
        const result = await requeueFailedScans({ attachmentId },
            { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip });
        if (attachmentId && !result.requeued) {
            res.status(409).json({ success: false, message: 'Berkas ini tidak sedang berstatus gagal dipindai. Muat ulang halaman untuk melihat status terbaru.' });
            return;
        }
        invalidateOperationsStatus();
        // Acceleration only; without it the scheduled scanner picks the files up.
        let wakeScheduled = false;
        if (result.requeued) { try { wakeScheduled = scheduleMalwareScanWake(); } catch { /* Queue state is already persisted. */ } }
        res.json({ success: true, data: { ...result, wakeScheduled } });
    } catch (error) {
        log.error({ err: error }, 'Failed to requeue malware scans');
        res.status(503).json({ success: false, message: 'Berkas belum dapat diantre ulang. Coba lagi beberapa saat lagi.' });
    }
}
router.post('/scan-failures/requeue', sensitiveLimiter, (req: AuthRequest, res) => requeueScans(req, res));
router.post('/scan-failures/:attachmentId/requeue', sensitiveLimiter,
    (req: AuthRequest, res) => requeueScans(req, res, String(req.params.attachmentId)));
// "Jalankan pemindai": wakes the on-demand scanner now, as an upload does. It
// never changes queue or quarantine state. The request is audited first, so
// no run starts without its audit record.
router.post('/scanner-run', sensitiveLimiter, async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (Object.keys(req.query).length || (req.body != null
        && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length))) {
        res.status(400).json({ success: false, message: 'Permintaan menjalankan pemindai tidak valid.' });
        return;
    }
    const audit = { userId: req.user?.id, userEmail: req.user?.email, ipAddress: req.ip };
    try {
        await recordScannerRun(audit);
    } catch (error) {
        log.error({ err: error }, 'Failed to record manual scanner run audit');
        res.status(503).json({ success: false, message: 'Pemindai belum dapat dijalankan. Coba lagi beberapa saat lagi.' });
        return;
    }
    let wakeScheduled = false;
    try { wakeScheduled = scheduleMalwareScanWake(); } catch { /* reported below */ }
    // The outcome is a second audit record. If it cannot be written, the
    // request record alone stands and does not claim that a run started.
    await recordScannerRun(audit, { wakeScheduled }).catch(() => {});
    if (!wakeScheduled) {
        res.status(503).json({ success: false, message: 'Pemindai tidak dapat dijalankan dari layanan ini. Hubungi pengelola sistem.' });
        return;
    }
    res.json({ success: true, data: { wakeScheduled } });
});
router.get('/metrics', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const memory = process.memoryUsage();
    res.json({
        success: true,
        data: {
            ...httpMetrics.snapshot(),
            uptimeSeconds: Math.floor(process.uptime()),
            memoryBytes: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal },
            databasePool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount },
        },
    });
});

export default router;
