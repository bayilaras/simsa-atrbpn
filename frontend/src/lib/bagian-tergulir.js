/** Bagian halaman yang sudah digulir, 0 sampai 1; 0 bila halaman tidak dapat digulir. */
export function bagianTergulir(elemen = document.documentElement) {
    const tinggi = elemen.scrollHeight - elemen.clientHeight;
    if (!(tinggi > 0)) return 0;
    return Math.min(1, Math.max(0, elemen.scrollTop / tinggi));
}
