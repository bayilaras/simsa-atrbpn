/**
 * Isian angka disimpan sebagai teks mentah selama diketik (kosong tetap
 * kosong, tidak menjadi NaN) dan baru diubah menjadi bilangan saat dikirim.
 *
 * Mengembalikan `{ kosong: true }` untuk isian kosong, `{ nilai }` untuk
 * bilangan bulat dalam batas, atau `{ galat }` berisi pesan untuk pengguna.
 */
export function bacaBilanganBulat(teks, { label = 'Nilai', min = 1, max } = {}) {
    const isian = String(teks ?? '').trim()
    if (isian === '') return { kosong: true }
    const batas = max === undefined ? `minimal ${min}` : `${min} sampai ${max}`
    if (!/^\d+$/.test(isian)) return { galat: `${label} harus berupa bilangan bulat ${batas}.` }
    const nilai = Number(isian)
    if (nilai < min || (max !== undefined && nilai > max)) return { galat: `${label} harus ${batas}.` }
    return { nilai }
}
