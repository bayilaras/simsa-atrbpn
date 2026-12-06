/**
 * Direct upload bridge for private Vercel Blob storage.
 *
 * The browser obtains a scoped client token from the backend, uploads the
 * bytes straight to Blob, then waits until the server confirms the lease.
 */
import { STORAGE_PROVIDER } from '../lib/cloud-provider-config';
import { API_BASE_URL } from '../lib/api-url';
import { api } from './api';
import {
    archiveUploadError,
    executionEvidenceUploadError,
    regulatorySourceUploadError,
    uploadFileNameError,
} from '../lib/archive-upload';

// Business PDFs (at most 10 MiB) get a deadline that follows the file size:
// one minute for the token and confirmation plus the transfer at an assumed
// slow 32 KiB/s, kept between two and ten minutes. A 10 MiB PDF gets about
// six and a half minutes instead of a flat two.
const BLOB_UPLOAD_MIN_TIMEOUT_MS = 2 * 60 * 1000;
const BLOB_UPLOAD_MAX_TIMEOUT_MS = 10 * 60 * 1000;
const BLOB_UPLOAD_BASE_MS = 60 * 1000;
const BLOB_UPLOAD_SLOW_BYTES_PER_SECOND = 32 * 1024;
const REGULATORY_BLOB_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const BLOB_CONFIRMATION_TIMEOUT_MS = 30 * 1000;
const RULE_SET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRegulatorySource({ folder, purpose } = {}) {
    return (purpose || (folder === 'regulatory-sources' ? 'regulatory_source' : undefined)) === 'regulatory_source';
}

// Server menolak token unggah langsung untuk nama berkas yang memuat ".." atau
// garis miring terbalik (client-upload.routes.ts); tolak lebih awal dengan
// petunjuk yang dapat diikuti.
export const PESAN_NAMA_BERKAS_TIDAK_DIDUKUNG =
    'Nama berkas tidak dapat dipakai karena memuat dua titik berurutan ("..") atau garis miring terbalik. Ganti nama berkas, lalu coba lagi.';
export const PESAN_UNGGAH_DITOLAK =
    'Berkas tidak dapat diunggah ke penyimpanan. Pastikan berkas berformat PDF, tidak melebihi batas ukuran, dan namanya tidak memuat dua titik berurutan (".."), lalu coba lagi. Jika tetap gagal, hubungi administrator.';

// Penyebab kegagalan yang bukan salah berkasnya: pengguna diberi tahu apa
// yang terjadi, bukan diminta memeriksa format dan ukuran berkas.
export const PESAN_UNGGAH_BATAS_LAJU =
    'Terlalu banyak unggahan dalam waktu singkat. Tunggu sekitar satu menit, lalu unggah kembali. Berkas Anda tidak bermasalah.';
export const PESAN_UNGGAH_SESI_BERAKHIR =
    'Sesi Anda sudah berakhir, sehingga berkas belum diunggah. Masuk kembali, lalu unggah ulang.';
export const PESAN_UNGGAH_SERVER_TERGANGGU =
    'Server belum dapat menyiapkan unggahan. Berkas Anda tidak bermasalah; coba unggah kembali beberapa saat lagi. Jika tetap gagal, hubungi administrator.';
export const PESAN_UNGGAH_COBA_LAGI =
    'Unggahan belum berhasil disiapkan. Coba unggah kembali.';

const GAGAL_TOKEN = /Failed to\s+retrieve the client token/i;

/**
 * SDK penyimpanan hanya melaporkan "token gagal diambil", apa pun jawaban
 * server. Permintaan token yang sama diulang sekali lewat klien API untuk
 * mengetahui sebabnya. Mengembalikan galat untuk ditampilkan, atau null bila
 * server memang menolak berkasnya (pesan "berkas ditolak" tetap berlaku).
 */
async function sebabTokenDitolak({ apiClient, pathname, clientPayload, multipart, signal }) {
    try {
        await apiClient.post('/api/client-upload', {
            type: 'blob.generate-client-token',
            payload: { pathname, clientPayload: clientPayload ?? null, multipart },
        }, { signal, timeoutMs: 10_000 });
        // Kali ini server bersedia: kegagalan tadi sementara.
        return Object.assign(new Error(PESAN_UNGGAH_COBA_LAGI), { code: 'UPLOAD_PREPARE_FAILED' });
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        const status = error?.status;
        if (status === 429) return Object.assign(new Error(PESAN_UNGGAH_BATAS_LAJU, { cause: error }), { code: 'UPLOAD_RATE_LIMITED' });
        if (status === 401) return Object.assign(new Error(PESAN_UNGGAH_SESI_BERAKHIR, { cause: error }), { code: 'UPLOAD_SESSION_ENDED' });
        // Hak akses: pesan server sudah berbahasa Indonesia dan menyebut sebabnya.
        if (status === 403 && error?.message) return Object.assign(new Error(error.message, { cause: error }), { code: 'UPLOAD_FORBIDDEN' });
        if (status === 400) return null;
        return Object.assign(new Error(PESAN_UNGGAH_SERVER_TERGANGGU, { cause: error }), { code: 'UPLOAD_SERVER_UNAVAILABLE' });
    }
}

function regulatoryUploadError(file, options) {
    if (!RULE_SET_ID.test(options.ruleSetId || '')) return 'Versi aturan tidak dikenali. Muat ulang halaman sebelum mengunggah PDF sumber regulasi.';
    if (options.folder && options.folder !== 'regulatory-sources') return 'Tujuan unggah PDF sumber regulasi tidak valid. Muat ulang halaman, lalu coba lagi.';
    return regulatorySourceUploadError(file);
}

function isPenyusutanEvidence({ purpose } = {}) {
    return purpose === 'penyusutan-evidence';
}

function directUploadError(file, options = {}) {
    const nama = file?.name || '';
    // Keep exact legacy message for '..' or '\\' so existing UX/tests stay consistent.
    if (nama.includes('..') || nama.includes('\\')) return PESAN_NAMA_BERKAS_TIDAK_DIDUKUNG;
    const galat = isRegulatorySource(options)
        ? regulatoryUploadError(file, options)
        : isPenyusutanEvidence(options)
            ? executionEvidenceUploadError(file)
            : archiveUploadError(file);
    if (galat) return galat;
    return uploadFileNameError(nama);
}

export function businessUploadTimeoutMs(sizeBytes) {
    const size = Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : 0;
    const estimate = BLOB_UPLOAD_BASE_MS + Math.ceil(size / BLOB_UPLOAD_SLOW_BYTES_PER_SECOND) * 1000;
    return Math.min(BLOB_UPLOAD_MAX_TIMEOUT_MS, Math.max(BLOB_UPLOAD_MIN_TIMEOUT_MS, estimate));
}

const PESAN_UNGGAH_LEWAT_WAKTU = 'Unggah berkas melewati batas waktu. Periksa koneksi internet, lalu coba unggah kembali.';
// Only business PDFs (at most 10 MiB) carry the advice to make the file smaller.
const SARAN_KECILKAN_PDF = ' Bila berkas PDF berukuran besar, kecilkan ukurannya terlebih dahulu (misalnya dengan fitur kompres PDF), lalu unggah kembali.';

function uploadTimeoutError(regulatorySource = false) {
    return Object.assign(
        new Error(regulatorySource ? PESAN_UNGGAH_LEWAT_WAKTU : PESAN_UNGGAH_LEWAT_WAKTU + SARAN_KECILKAN_PDF),
        { code: 'UPLOAD_TIMEOUT' },
    );
}

function abortError() {
    return new DOMException('Upload dibatalkan.', 'AbortError');
}

async function withUploadDeadline(operation, { signal, timeoutMs, getTimeoutError }) {
    if (signal?.aborted) throw abortError();
    const controller = new AbortController();
    let interrupt;
    const interrupted = new Promise((_, reject) => { interrupt = reject; });
    const stop = (error) => {
        interrupt(error);
        // The SDK stops retries specifically for a DOMException AbortError.
        // Keep the actionable error on our race, not as fetch's abort reason.
        controller.abort(abortError());
    };
    const onAbort = () => stop(abortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    const onPolicyViolation = (event) => {
        if (event.disposition === 'report' || event.effectiveDirective !== 'connect-src') return;
        let blocked;
        try { blocked = new URL(event.blockedURI); } catch { return; }
        const isBlobRequest = blocked.protocol === 'https:' && (
            (blocked.hostname === 'vercel.com' && /^\/api\/blob(?:\/|$)/.test(blocked.pathname))
            || blocked.hostname.endsWith('.blob.vercel-storage.com')
        );
        if (!isBlobRequest) return;
        const error = new Error('Unggah berkas diblokir oleh kebijakan koneksi situs. Muat ulang halaman, lalu coba lagi. Jika tetap gagal, hubungi administrator.');
        error.code = 'UPLOAD_BLOCKED_BY_POLICY';
        stop(error);
    };
    globalThis.document?.addEventListener('securitypolicyviolation', onPolicyViolation);
    const timer = setTimeout(() => {
        const error = getTimeoutError ? getTimeoutError() : uploadTimeoutError(true);
        stop(error);
    }, timeoutMs);
    try {
        // The SDK may be waiting in retry backoff rather than in a fetch/XHR.
        // Settle the caller immediately while aborting current and future I/O.
        return await Promise.race([operation(controller.signal), interrupted]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        globalThis.document?.removeEventListener('securitypolicyviolation', onPolicyViolation);
    }
}

function uploadConfirmationTimeout() {
    return Object.assign(new Error('Berkas sudah diunggah, tetapi server belum mengonfirmasi kesiapan penyimpanannya. Data belum disimpan. Tunggu sebentar; jika tetap terjadi, hubungi administrator.'), { code: 'UPLOAD_CONFIRMATION_TIMEOUT' });
}

export async function waitForVercelBlobReady(blobUrl, purpose, {
    apiClient = api,
    signal,
    timeoutMs = BLOB_CONFIRMATION_TIMEOUT_MS,
    sleepFn = sleep,
    now = () => Date.now(),
} = {}) {
    const deadline = now() + timeoutMs;
    return withUploadDeadline(async (confirmationSignal) => {
        let delayMs = 1000;
        while (now() < deadline) {
            confirmationSignal.throwIfAborted();
            let confirmation;
            try {
                confirmation = await apiClient.get('/api/client-upload/status', { blobUrl, purpose }, {
                    signal: confirmationSignal,
                    timeoutMs: Math.max(1, Math.min(10_000, deadline - now())),
                });
            } catch (error) {
                if (error?.code === 'REQUEST_TIMEOUT') throw uploadConfirmationTimeout();
                throw error;
            }
            confirmationSignal.throwIfAborted();
            if (now() >= deadline) throw uploadConfirmationTimeout();
            // The server checks owner, purpose, pending state and remaining
            // lease lifetime. The later record transaction still claims it.
            if (confirmation?.status === 'ready') return confirmation;
            if (confirmation?.status === 'unavailable') {
                throw Object.assign(new Error('Konfirmasi unggahan sudah tidak tersedia untuk berkas ini. Pilih kembali berkas sebelum menyimpan.'), { code: 'UPLOAD_CONFIRMATION_UNAVAILABLE' });
            }
            if (confirmation?.status !== 'waiting') {
                throw new Error('Server mengembalikan konfirmasi unggahan yang tidak valid. Data belum disimpan.');
            }
            await sleepFn(Math.min(delayMs, Math.max(0, deadline - now())), confirmationSignal);
            delayMs = 2000;
        }
        throw uploadConfirmationTimeout();
    }, { signal, timeoutMs, getTimeoutError: uploadConfirmationTimeout });
}

function sleep(delayMs, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(abortError());
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, delayMs);
        const onAbort = () => {
            clearTimeout(timer);
            reject(abortError());
        };
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

async function uploadFileToVercelBlob(file, { folder = 'uploads', purpose, ruleSetId, penyusutanId, arsipId, onProgress, signal, apiClient = api } = {}) {
    const regulatorySource = isRegulatorySource({ folder, purpose });
    const penyusutanEvidence = isPenyusutanEvidence({ purpose });
    const resolvedPurpose = regulatorySource ? 'regulatory_source'
        : penyusutanEvidence ? 'arsip'
            : folder === 'surat-masuk' ? 'surat_masuk'
                : folder === 'surat-keluar' ? 'surat_keluar'
                    : folder.startsWith('arsip-attachments/') ? 'arsip' : null;
    if (!resolvedPurpose) throw new Error('Tujuan unggahan Blob tidak didukung.');
    if (penyusutanEvidence && (!RULE_SET_ID.test(penyusutanId || '') || !RULE_SET_ID.test(arsipId || ''))) {
        throw new Error('Identitas batch penyusutan atau arsip tidak valid.');
    }
    const pathname = regulatorySource
        ? `regulatory-sources/${ruleSetId.toLowerCase()}/${file.name}`
        : penyusutanEvidence
            ? `arsip-attachments/${arsipId.toLowerCase()}/${file.name}`
            : `${folder}/${file.name}`;
    const clientPayload = regulatorySource
        ? JSON.stringify({ purpose: 'regulatory-source', ruleSetId: ruleSetId.toLowerCase() })
        : penyusutanEvidence
            ? JSON.stringify({
                purpose: 'penyusutan-evidence',
                penyusutanId: penyusutanId.toLowerCase(),
                arsipId: arsipId.toLowerCase(),
            })
            : undefined;
    const timeoutMs = regulatorySource ? REGULATORY_BLOB_UPLOAD_TIMEOUT_MS : businessUploadTimeoutMs(file.size);
    const deadline = Date.now() + timeoutMs;
    let waitingForConfirmation = false;
    const blob = await withUploadDeadline(async (uploadSignal) => {
        const { upload } = await import('@vercel/blob/client');
        uploadSignal.throwIfAborted();
        try {
            const uploaded = await upload(pathname, file, {
                access: 'private',
                handleUploadUrl: `${API_BASE_URL}/api/client-upload`,
                multipart: file.size > 4 * 1024 * 1024,
                ...(clientPayload ? { clientPayload } : {}),
                abortSignal: uploadSignal,
                onUploadProgress: onProgress ? (progress) => {
                    if (!uploadSignal.aborted) onProgress(progress);
                } : undefined,
            });
            waitingForConfirmation = true;
            const remainingMs = deadline - Date.now();
            if (remainingMs <= 0) throw uploadConfirmationTimeout();
            await waitForVercelBlobReady(uploaded.url, resolvedPurpose, {
                apiClient,
                signal: uploadSignal,
                timeoutMs: Math.min(BLOB_CONFIRMATION_TIMEOUT_MS, remainingMs),
            });
            return uploaded;
        } catch (error) {
            if (uploadSignal.aborted) throw uploadSignal.reason;
            if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) {
                const connectionError = new Error('Unggah berkas gagal terhubung ke penyimpanan. Periksa koneksi internet dan muat ulang halaman sebelum mencoba lagi.');
                connectionError.code = 'UPLOAD_CONNECTION_FAILED';
                throw connectionError;
            }
            if (GAGAL_TOKEN.test(error?.message || '')) {
                const sebab = await sebabTokenDitolak({
                    apiClient, pathname, clientPayload, multipart: file.size > 4 * 1024 * 1024, signal: uploadSignal,
                });
                if (uploadSignal.aborted) throw uploadSignal.reason;
                if (sebab) throw sebab;
            }
            // Galat SDK penyimpanan berbahasa Inggris ("Vercel Blob: ..."); staf melihat pesan Indonesia.
            if (/^Vercel Blob:/.test(error?.message || '')) {
                throw Object.assign(new Error(PESAN_UNGGAH_DITOLAK, { cause: error }), { code: 'UPLOAD_REJECTED' });
            }
            throw error;
        }
    }, {
        signal, timeoutMs,
        getTimeoutError: () => waitingForConfirmation ? uploadConfirmationTimeout() : uploadTimeoutError(regulatorySource),
    });

    return {
        url: blob.url,
        downloadUrl: blob.downloadUrl,
        pathname: blob.pathname,
    };
}

export async function uploadFileToBlob(file, options = {}) {
    const validationError = directUploadError(file, options);
    if (validationError) throw new Error(validationError);
    if (STORAGE_PROVIDER === 'disabled') {
        throw new Error('Unggah berkas dinonaktifkan pada deployment ini.');
    }
    return uploadFileToVercelBlob(file, options);
}

export default { uploadFileToBlob };
