/**
 * Pemeriksaan isian formulir surat yang dijalankan sebelum berkas diunggah.
 * Batas panjang mengikuti skema server (backend/src/validators/schemas.ts);
 * tanpa pemeriksaan ini pengguna menunggu unggahan selesai dulu, baru menerima
 * penolakan dari server dan harus mengunggah ulang.
 */

export const BATAS_ISIAN_SURAT_MASUK = Object.freeze({
    nomorSurat: 255,
    perihal: 2000,
    dari: 255,
    kepada: 255,
    keterangan: 2000,
})

export const BATAS_ISIAN_SURAT_KELUAR = Object.freeze({
    nomorSurat: 255,
    perihal: 2000,
    kepada: 2000,
})

const LABEL_ISIAN = Object.freeze({
    nomorSurat: 'Nomor surat',
    perihal: 'Perihal',
    dari: 'Pengirim (Dari)',
    kepada: 'Penerima (Kepada)',
    keterangan: 'Keterangan',
})

/**
 * Isian pertama yang melebihi batasnya sebagai { field, message }, atau null.
 * `label` menimpa nama isian bawaan (mis. "Kepada" di surat keluar).
 */
export function galatPanjangIsian(formData, batas, label = {}) {
    for (const [isian, maks] of Object.entries(batas)) {
        const nilai = formData?.[isian]
        if (typeof nilai !== 'string' || nilai.length <= maks) continue
        const nama = label[isian] || LABEL_ISIAN[isian] || isian
        return {
            field: isian,
            message: `${nama} maksimal ${maks} karakter; saat ini ${nilai.length} karakter.`,
        }
    }
    return null
}

export const PESAN_UNGGAH_DIBATALKAN = 'Unggah berkas dibatalkan. Surat belum disimpan; isian formulir tidak berubah.'

/** Galat dari unggahan yang dibatalkan pengguna (AbortController). */
export function unggahDibatalkan(galat) {
    return galat?.name === 'AbortError'
}
