/**
 * Keadaan tindak lanjut surat masuk, dasar warna merah/kuning/hijau:
 * - 'sudah'  : status sudah_dibalas (hijau);
 * - 'proses' : belum selesai, tetapi sudah didisposisikan atau ditindaklanjuti (kuning);
 * - 'belum'  : belum ada disposisi maupun tindak lanjut (merah).
 * sedangDiproses dihitung server; jawaban tanpa bidang itu dibaca sebagai 'belum'.
 */
export function keadaanTindakLanjut(surat) {
    if (surat?.status === 'sudah_dibalas') return 'sudah'
    return surat?.sedangDiproses === true ? 'proses' : 'belum'
}
