export const ARCHIVE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const REGULATORY_SOURCE_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
export const MAX_UPLOAD_FILENAME_LENGTH = 200;

const EVIDENCE_ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const EVIDENCE_ALLOWED_EXT = /\.(?:pdf|jpe?g|png)$/i;

function hasUnsafeFilenameChars(value) {
    for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        const code = value.charCodeAt(i);
        if (
            ch === '/' || ch === '\\'
            || code <= 0x1f
            || (code >= 0x7f && code <= 0x9f)
            || code === 0x061c || code === 0x200e || code === 0x200f
            || (code >= 0x202a && code <= 0x202e)
            || (code >= 0x2066 && code <= 0x2069)
        ) {
            return true;
        }
    }
    return false;
}

export function uploadFileNameError(fileName) {
    const nama = typeof fileName === 'string' ? fileName.trim() : '';
    if (!nama) return 'Nama berkas wajib diisi.';
    if (nama.length > MAX_UPLOAD_FILENAME_LENGTH) {
        return `Nama berkas tidak boleh melebihi ${MAX_UPLOAD_FILENAME_LENGTH} karakter. Persingkat nama berkas, lalu coba lagi.`;
    }
    if (nama.includes('..') || hasUnsafeFilenameChars(nama)) {
        return 'Nama berkas mengandung karakter tidak diizinkan (seperti "..", garis miring, atau karakter kontrol). Ganti nama berkas, lalu coba lagi.';
    }
    return null;
}

function pdfUploadError(file, maximumBytes, sizeError) {
    if (file?.type !== 'application/pdf' || !/\.pdf$/i.test(file?.name || '')) {
        return 'Hanya berkas PDF dengan nama .pdf yang diperbolehkan.';
    }
    const nameError = uploadFileNameError(file?.name);
    if (nameError) return nameError;
    if (!Number.isSafeInteger(file.size) || file.size <= 0) return 'Berkas PDF tidak boleh kosong.';
    if (file.size > maximumBytes) return sizeError;
    return null;
}

export function archiveUploadError(file) {
    return pdfUploadError(file, ARCHIVE_UPLOAD_MAX_BYTES, 'Ukuran file maksimal 10 MiB.');
}

export function regulatorySourceUploadError(file) {
    return pdfUploadError(file, REGULATORY_SOURCE_UPLOAD_MAX_BYTES, 'Ukuran PDF sumber regulasi maksimal 50 MiB.');
}

export function executionEvidenceUploadError(file) {
    if (!EVIDENCE_ALLOWED_TYPES.has(file?.type) || !EVIDENCE_ALLOWED_EXT.test(file?.name || '')) {
        return 'Hanya berkas PDF, JPEG, atau PNG yang diperbolehkan untuk bukti pelaksanaan.';
    }
    const nameError = uploadFileNameError(file?.name);
    if (nameError) return nameError;
    if (!Number.isSafeInteger(file.size) || file.size <= 0) return 'Berkas bukti tidak boleh kosong.';
    if (file.size > ARCHIVE_UPLOAD_MAX_BYTES) return 'Ukuran berkas bukti maksimal 10 MiB.';
    return null;
}
