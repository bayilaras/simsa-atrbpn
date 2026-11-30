/**
 * Alamat objek (blob:) untuk unduhan dilepas setelah jeda, bukan langsung
 * setelah `click()`: sebagian peramban (terutama Safari) baru membaca isinya
 * setelah klik selesai diproses, sehingga pelepasan seketika dapat
 * menggagalkan unduhan.
 */
export const JEDA_LEPAS_URL_MS = 60_000;

/** Lepaskan alamat objek setelah jeda. Mengembalikan id pewaktu. */
export function lepasUrlObjekNanti(url, jedaMs = JEDA_LEPAS_URL_MS) {
    return window.setTimeout(() => window.URL.revokeObjectURL(url), jedaMs);
}

/** Simpan blob sebagai berkas lewat peramban. */
export function unduhBlob(blob, namaBerkas) {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    try {
        link.href = url;
        link.download = namaBerkas;
        document.body.appendChild(link);
        link.click();
    } finally {
        link.remove();
        lepasUrlObjekNanti(url);
    }
}
