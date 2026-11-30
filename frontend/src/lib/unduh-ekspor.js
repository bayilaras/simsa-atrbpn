import api from '@/services/api';
import { unduhBlob } from '@/lib/unduh-blob';

/** Nama berkas dari header Content-Disposition; `cadangan` bila server tidak mengirimnya. */
export function namaBerkasUnduhan(contentDisposition, cadangan) {
    const cocok = contentDisposition?.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
    const nama = cocok ? cocok[1].replace(/['"]/g, '') : '';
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
