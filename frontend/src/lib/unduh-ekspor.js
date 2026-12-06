import api from '@/services/api';
import { unduhBlob } from '@/lib/unduh-blob';

/** Nama berkas dari header Content-Disposition (prioritas RFC 8187 filename*); `cadangan` bila tidak ada. */
export function namaBerkasUnduhan(contentDisposition, cadangan) {
    if (typeof contentDisposition !== 'string' || !contentDisposition) return cadangan;
    const encodedMatch = contentDisposition.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i);
    if (encodedMatch?.[1]) {
        try {
            const decoded = decodeURIComponent(encodedMatch[1].trim().replace(/^["']|["']$/g, ''));
            if (decoded) return decoded;
        } catch {
            // Fall through to plain filename.
        }
    }
    const cocok = contentDisposition.match(/(?:^|;)\s*filename\s*=\s*((['"]).*?\2|[^;\n]*)/i);
    const nama = cocok ? cocok[1].trim().replace(/^['"]|['"]$/g, '') : '';
    return nama || cadangan;
}

/**
 * Minta berkas ekspor lalu simpan lewat browser. Penolakan server (422 batas
 * ekspor, 429, 403) dilempar sebagai galat `api.js` dengan pesan berbahasa
 * Indonesia; pemanggil cukup menampilkan `error.message`.
 */
export async function unduhEkspor(endpoint, params, namaCadangan) {
    const response = await api.get(endpoint, params, { responseType: 'response' });
    const filename = namaBerkasUnduhan(response.headers.get('Content-Disposition'), namaCadangan);
    const blob = await response.blob();
    unduhBlob(blob, filename);
    return filename;
}
