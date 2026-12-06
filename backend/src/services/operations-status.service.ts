import { get } from '@vercel/blob';
import type { QueryConfig } from 'pg';
import { pool } from '../config/database.js';
import { buildCloudPlatformConfig } from '../config/cloud-platform.js';
import { getReadiness } from './readiness.service.js';

export const RECOVERY_STATUS_PATH = 'operations/recovery-status-v1.json';
type Status = 'healthy' | 'attention' | 'failed' | 'unknown' | 'disabled';
type Check = { id: string; label: string; status: Status; message: string; checkedAt?: string; expiresAt?: string; counts?: Record<string, number> };
type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
const date = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : NaN;
const count = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
const validCount = (value: unknown) => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)))
    && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
// The fixity worker runs from a best-effort GitHub schedule (00:45, 06:45,
// 12:45 and 18:45 UTC). A file that falls due or is released just after a run
// starts waits for the next run, 6 hours later, and 6 hours more for every run
// GitHub drops. GitHub has started the 00:45 run anywhere between 05:00 and
// 07:07 UTC, checkout, npm ci and tests take up to 5 minutes, and a due file
// can be the last of 100 reads that each hit the 60 s deadline, so the run
// after three dropped ones may reach the file 24 h + 2 h 07 min + 5 min +
// 100 min = 27 h 52 min later. 28 hours keeps up to three dropped runs in a
// row healthy and reports four. Enrollment runs before any read.
const FIXITY_ENROLLMENT_GRACE_HOURS = 28;
const FIXITY_OVERDUE_GRACE_HOURS = 28;
// The daily cleanup removes a direct upload once its lease has expired unused.
// Two days later the cleanup has run at least once more, so a lease still
// waiting then means deletions keep failing or the schedule is not running.
const UPLOAD_CLEANUP_OVERDUE_HOURS = 48;
const QUEUE_KEYS = ['scanWaiting', 'scanOverdue', 'scanErrors', 'scanInfected', 'fixityOverdue', 'fixityErrors', 'fixityUnscheduled', 'mismatched', 'uploadLeasesStale'];

export function evaluateRecoveryCheck(id: 'backup' | 'restore', evidence: unknown, now: number): Check {
    const label = id === 'backup' ? 'Backup database dan dokumen' : 'Uji pemulihan backup';
    const item = record(evidence);
    const completed = date(item.completedAt);
    const base = { id, label };
    if (!Number.isFinite(completed) || completed > now || !/^[a-f0-9]{64}$/.test(String(item.evidenceSha256)))
        return { ...base, status: 'unknown', message: 'Belum ada bukti terverifikasi. Jalankan pemeriksaan pemulihan.' };
    const checkedAt = new Date(completed).toISOString();
    const expires = completed + (id === 'backup' ? 36 * 3600000 : 90 * 86400000);
    const times = { checkedAt, expiresAt: new Date(expires).toISOString() };
    if (item.status === 'failed') return { ...base, ...times, status: 'failed', message: 'Percobaan terakhir gagal. Periksa hasil pekerjaan di CI.' };
    if (item.status !== 'success') return { ...base, ...times, status: 'unknown', message: 'Hasil pekerjaan belum dapat dipastikan.' };
    if (item.databaseVerified !== true || item.documentsVerified !== true)
        return { ...base, ...times, status: 'attention', message: 'Verifikasi database dan berkas dokumen belum lengkap.' };
    if (expires <= now) return { ...base, ...times, status: 'attention', message: 'Bukti pemeriksaan sudah kedaluwarsa. Jalankan kembali pekerjaan di CI.' };
    return { ...base, ...times, status: 'healthy', message: id === 'backup' ? 'Database dan berkas dokumen terverifikasi dalam backup.' : 'Database dan berkas berhasil dipulihkan dan diverifikasi.' };
}

export function buildOperationsStatus(input: { now: number; readiness: unknown; queues: unknown; recovery: unknown }) {
    const readiness = record(input.readiness), dependencies = record(readiness.dependencies);
    const db = record(dependencies.database), blob = record(dependencies.blobStorage);
    const scanner = record(dependencies.malwareScanner), worker = record(dependencies.malwareWorker);
    const queues = record(input.queues), recovery = record(input.recovery);
    const checks: Check[] = [
        { id: 'database', label: 'Database', status: db.ready === true ? 'healthy' : 'failed', message: db.ready === true ? 'Koneksi dan struktur database siap.' : 'Pemeriksaan database gagal. Periksa koneksi dan migrasi.' },
        { id: 'storage', label: 'Penyimpanan dokumen', status: blob.required === false ? 'disabled' : record(blob.runtime).ready === true ? 'healthy' : 'failed', message: blob.required === false ? 'Penyimpanan berkas tidak diaktifkan.' : record(blob.runtime).ready === true ? 'Penyimpanan privat dapat diakses.' : 'Penyimpanan privat belum siap.' },
        { id: 'scanner', label: 'Pemindai keamanan dokumen', status: scanner.state === 'disabled' ? 'disabled' : worker.state === 'not_ready' || scanner.state === 'not_ready' ? 'failed' : worker.state === 'standby' ? 'attention' : worker.state === 'ready' || scanner.state === 'ready' ? 'healthy' : 'unknown',
            message: scanner.state === 'disabled' ? 'Pemindai tidak diaktifkan.' : worker.state === 'not_ready' ? 'Verifikasi pemindai hilang, gagal, atau kedaluwarsa. Jalankan pemeriksaan pemindai.'
                : worker.state === 'standby' ? 'Pemindai siaga: berkas baru menunggu pemindaian berikutnya (Vercel Cron tiap 4 jam). Bila belum pulih, jalankan pemeriksaan pemindai.' : 'Status mengikuti pemeriksaan mesin dan kesegaran definisi virus.' },
    ];
    const expiry = date(worker.definitionsExpiresAt), seen = date(worker.lastSeenAt);
    if (Number.isFinite(expiry)) checks[2].expiresAt = new Date(expiry).toISOString();
    if (Number.isFinite(seen)) checks[2].checkedAt = new Date(seen).toISOString();
    const scanCounts = { waiting: count(queues.scanWaiting), overdue: count(queues.scanOverdue), errors: count(queues.scanErrors), infected: count(queues.scanInfected) };
    const fixityCounts = { overdue: count(queues.fixityOverdue), errors: count(queues.fixityErrors), unscheduled: count(queues.fixityUnscheduled), mismatched: count(queues.mismatched) };
    // COUNT returns decimal strings in pg. Missing/malformed fields are an
    // unavailable snapshot, never evidence that the queues contain zero jobs.
    const unavailable = !QUEUE_KEYS.every(key => validCount(queues[key]));
    // A failed scan can be requeued by a Super Admin and clears once the file
    // scans clean; an infected file stays locked and is reported separately.
    const scanNotes = [
        scanCounts.overdue ? 'Ada berkas yang menunggu pemindaian lebih dari 30 menit.' : '',
        scanCounts.errors ? 'Ada berkas yang gagal dipindai dan dapat diantre ulang.' : '',
        scanCounts.infected ? 'Ada berkas yang terdeteksi berbahaya; berkas tetap dikunci, tidak dapat diantre ulang, dan perlu diganti.' : '',
    ].filter(Boolean);
    checks.push({ id: 'scan_queue', label: 'Antrean pemindaian', status: unavailable ? 'unknown' : scanNotes.length ? 'attention' : 'healthy',
        message: unavailable ? 'Antrean belum dapat diperiksa.' : scanNotes.join(' ') || 'Tidak ada berkas yang terlambat dipindai, gagal dipindai, atau terdeteksi berbahaya.', ...(!unavailable ? { counts: scanCounts } : {}) });
    checks.push({ id: 'fixity', label: 'Integritas dokumen berkala', status: unavailable ? 'unknown' : fixityCounts.mismatched ? 'failed' : Object.values(fixityCounts).some(Boolean) ? 'attention' : 'healthy',
        message: unavailable ? 'Jadwal integritas belum dapat diperiksa.' : `Periksa berkas rusak, pemeriksaan gagal, jadwal terlambat lebih dari ${FIXITY_OVERDUE_GRACE_HOURS} jam, atau berkas bersih yang belum terjadwal lebih dari ${FIXITY_ENROLLMENT_GRACE_HOURS} jam.`, ...(!unavailable ? { counts: fixityCounts } : {}) });
    checks.push(evaluateRecoveryCheck('backup', recovery.backup, input.now), evaluateRecoveryCheck('restore', recovery.restore, input.now));
    const staleUploads = count(queues.uploadLeasesStale);
    checks.push(blob.required === false
        ? { id: 'upload_cleanup', label: 'Pembersihan unggahan langsung', status: 'disabled', message: 'Penyimpanan berkas tidak diaktifkan.' }
        : unavailable
            ? { id: 'upload_cleanup', label: 'Pembersihan unggahan langsung', status: 'unknown', message: 'Pembersihan unggahan langsung belum dapat diperiksa.' }
            : { id: 'upload_cleanup', label: 'Pembersihan unggahan langsung', status: staleUploads ? 'attention' : 'healthy',
                message: staleUploads
                    ? `Ada berkas unggahan langsung yang tidak jadi dipakai dan belum terhapus lebih dari ${UPLOAD_CLEANUP_OVERDUE_HOURS} jam setelah masa tunggunya habis. Pembersihan harian belum berhasil menghapusnya.`
                    : `Tidak ada berkas unggahan langsung yang tertinggal lebih dari ${UPLOAD_CLEANUP_OVERDUE_HOURS} jam setelah masa tunggunya habis.`,
                counts: { stale: staleUploads } });
    return { timestamp: new Date(input.now).toISOString(), status: checks.some(c => c.status === 'failed') ? 'failed' : checks.some(c => ['attention', 'unknown'].includes(c.status)) ? 'attention' : 'healthy',
        checks, ciUrl: 'https://github.com/bayilaras/simsa-atrbpn/actions', refreshAfterSeconds: 60 };
}

async function readRecoveryEvidence() {
    const cloudConfig = buildCloudPlatformConfig();
    if (cloudConfig.storageProvider !== 'vercel-blob' || !process.env.BLOB_READ_WRITE_TOKEN) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const result = await get(RECOVERY_STATUS_PATH, { access: 'private', useCache: false, abortSignal: controller.signal });
        if (!result || result.statusCode !== 200) return null;
        const reader = result.stream.getReader();
        try {
            let bytes = 0; const chunks: Uint8Array[] = [];
            for (;;) {
                const next = await reader.read();
                if (next.done) break;
                bytes += next.value.byteLength;
                if (bytes > 16384) throw new Error('oversized recovery evidence');
                chunks.push(next.value);
            }
            const evidence = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            return evidence.schemaVersion === 1 ? evidence : null;
        } finally { await reader.cancel().catch(() => {}); }
    } finally { clearTimeout(timer); }
}

// The recovery status is rewritten about once a day, but every uncached read is
// a Blob simple operation (10,000 per 30 days on Vercel Hobby) and the
// monitoring page refreshes every 60 s. Reuse a successful read for ten minutes.
const RECOVERY_EVIDENCE_REUSE_MS = 10 * 60_000;
let reusableEvidence: { value: unknown; until: number } | null = null;
async function readReusableRecoveryEvidence() {
    if (reusableEvidence && Date.now() < reusableEvidence.until) return reusableEvidence.value;
    const value = await readRecoveryEvidence();
    if (value) reusableEvidence = { value, until: Date.now() + RECOVERY_EVIDENCE_REUSE_MS };
    return value;
}

export async function collectOperationsStatus(readEvidence: () => Promise<unknown> = readRecoveryEvidence) {
    // Keep queue membership aligned with the actual scan/fixity workers.
    // Legacy not_required letter attachments stay counted until the baseline
    // backfill queues them, so operators can see they are not yet released.
    const pendingScan = `(malware_scan_status IN ('not_scanned', 'not_required')
        OR (malware_scan_status='clean' AND (integrity_status <> 'verified' OR sha256 IS NULL OR sha256 !~* '^[a-f0-9]{64}$'))
        OR malware_scan_status ~ '^(scanning|retry):[1-9][0-9]?:[0-9]{1,12}$')`;
    // Only the scheduled fixity worker may enroll files (the API role has no
    // INSERT on file_fixity_jobs). A scan that releases a file records its
    // verified hash in last_fixity_check_at, so count a file as unscheduled
    // only after the next scheduled run has had time to enroll it.
    // uploadLeasesStale: direct-upload leases the daily cleanup should already
    // have cleared (never claimed, expired longer than the tolerance).
    const fixityEligible = `f.storage_access='private' AND f.malware_scan_status='clean'
        AND f.sha256 IS NOT NULL AND f.integrity_status <> 'mismatch'`;
    const [ready, queue, recovery] = await Promise.allSettled([
        getReadiness(),
        pool.query({ text: `SELECT
            (SELECT count(*) FROM file_attachments WHERE ${pendingScan}) AS "scanWaiting",
            (SELECT count(*) FROM file_attachments WHERE ${pendingScan} AND created_at < now() - interval '30 minutes') AS "scanOverdue",
            (SELECT count(*) FROM file_attachments WHERE malware_scan_status = 'scan_error') AS "scanErrors",
            (SELECT count(*) FROM file_attachments WHERE malware_scan_status = 'infected') AS "scanInfected",
            (SELECT count(*) FROM file_fixity_jobs j JOIN file_attachments f ON f.id=j.attachment_id
                WHERE ${fixityEligible} AND j.next_check_at < now() - interval '${FIXITY_OVERDUE_GRACE_HOURS} hours') AS "fixityOverdue",
            (SELECT count(*) FROM file_fixity_jobs j JOIN file_attachments f ON f.id=j.attachment_id
                WHERE ${fixityEligible} AND j.last_result IN ('error', 'stale')) AS "fixityErrors",
            (SELECT count(*) FROM file_attachments f LEFT JOIN file_fixity_jobs j ON j.attachment_id=f.id
                WHERE j.attachment_id IS NULL AND ${fixityEligible}
                  AND coalesce(f.last_fixity_check_at, f.created_at) < now() - interval '${FIXITY_ENROLLMENT_GRACE_HOURS} hours') AS "fixityUnscheduled",
            (SELECT count(*) FROM file_attachments WHERE integrity_status='mismatch') AS "mismatched",
            (SELECT count(*) FROM client_blob_uploads
                WHERE status IN ('authorized', 'pending', 'release_cleanup', 'cleanup_started')
                  AND expires_at < now() - interval '${UPLOAD_CLEANUP_OVERDUE_HOURS} hours') AS "uploadLeasesStale"`, query_timeout: 5000 } as QueryConfig & { query_timeout: number }),
        readEvidence(),
    ]);
    return buildOperationsStatus({ now: Date.now(), readiness: ready.status === 'fulfilled' ? ready.value : null,
        queues: queue.status === 'fulfilled' ? queue.value.rows[0] : null, recovery: recovery.status === 'fulfilled' ? recovery.value : null });
}

let cached: Awaited<ReturnType<typeof collectOperationsStatus>> | null = null;
let pending: Promise<Awaited<ReturnType<typeof collectOperationsStatus>>> | null = null;
let until = 0;
let generation = 0;
export function getOperationsStatus() {
    if (cached && Date.now() < until) return Promise.resolve(cached);
    if (pending) return pending;
    const started = generation;
    const current = collectOperationsStatus(readReusableRecoveryEvidence).then(result => {
        // A collection that began before an invalidation still answers its
        // own callers, but is not kept for later requests.
        if (started === generation) { cached = result; until = Date.now() + 30000; }
        return result;
    }).finally(() => { if (pending === current) pending = null; });
    pending = current;
    return current;
}
/**
 * Makes the next status request re-read the queues, e.g. right after a requeue.
 * A collection already in flight is not reused either. This only covers the
 * instance that handled the change; another instance serves its own copy for
 * at most 30 seconds.
 */
export function invalidateOperationsStatus() {
    generation += 1;
    cached = null;
    pending = null;
    until = 0;
}
