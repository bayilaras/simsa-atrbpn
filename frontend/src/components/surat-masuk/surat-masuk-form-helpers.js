import { adalahPesanValidasiUmum } from '@/lib/pesan-galat';
import { validateSuratArchiveSelection } from '@/lib/surat-archive-selection';
import { BATAS_ISIAN_SURAT_MASUK, galatPanjangIsian } from '@/lib/periksa-isian-surat';
import { linkDokumenError } from '@/lib/surat-form-payload';
import { PESAN_TAHUN_DI_LUAR_RENTANG, galatNomorUrut, tahunDiLuarRentang } from '@/lib/surat-nomor-urut';
import { galatTanggalDiterima } from '@/lib/tanggal-diterima';
import { PESAN_TERKENDALI, galatBatasWaktu, isSifatTerkendali } from '@/lib/tindak-lanjut';

// Sifat Surat options with colors. Terbatas, Rahasia, dan Sangat Rahasia adalah
// kelas keamanan; saringOpsiKelas menyembunyikan yang di atas plafon peran.
export const SIFAT_SURAT_OPTIONS = [
    { value: 'biasa', label: 'Biasa', color: 'bg-muted text-foreground border-border' },
    { value: 'segera', label: 'Segera', color: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200' },
    { value: 'sangat_segera', label: 'Sangat Segera', color: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200' },
    { value: 'terbatas', label: 'Terbatas', color: 'bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200' },
    { value: 'rahasia', label: 'Rahasia', color: 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-200' },
    { value: 'sangat_rahasia', label: 'Sangat Rahasia', color: 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200' },
    { value: 'undangan', label: 'Undangan', color: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200' },
    { value: 'penting', label: 'Penting', color: 'bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200' },
];

// Nilai impor seperti 'Rahasia', 'Sangat Rahasia', atau 'Sangat Segera' dipetakan ke nilai opsi
// agar pilihan tampil terpilih; nilai di luar daftar dibiarkan apa adanya.
export const nilaiOpsiSifat = (nilai) => {
    const kunci = String(nilai ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!kunci) return 'biasa';
    return SIFAT_SURAT_OPTIONS.some(opt => opt.value === kunci) ? kunci : nilai;
};

export const KETERANGAN_OPTIONS = [
    { value: 'penanggung_jawab', label: 'Penanggung Jawab', icon: '👔' },
    { value: 'tembusan', label: 'Tembusan', icon: '📋' },
    { value: 'disposisi_menteri', label: 'Disposisi Menteri', icon: '📜' },
];

// Identitas surat yang perubahannya wajib beralasan bila surat anggota rangkaian (T24-3, F-I1).
export const KOLOM_IDENTITAS = ['nomorSurat', 'perihal', 'sifatSurat'];

// Isian server yang namanya berbeda dengan isian formulir.
const ISIAN_FORMULIR = { alasan: 'alasanKoreksi' };

// Galat validasi server membawa pesan per isian (err.details); ringkasannya
// tidak pernah menampilkan teks mentah "Validation failed".
export function uraikanGalatSimpan(err) {
    const rincian = Array.isArray(err?.details) ? err.details.filter(detail => detail?.message) : [];
    const perIsian = {};
    for (const detail of rincian) {
        const isian = String(detail.field ?? '').split('.')[0];
        const kunci = ISIAN_FORMULIR[isian] ?? isian;
        if (kunci && !perIsian[kunci]) perIsian[kunci] = detail.message;
    }
    const pesan = [...new Set(rincian.map(detail => detail.message))];
    if (pesan.length > 0) {
        return { ringkasan: `Surat belum dapat disimpan. Periksa isian berikut: ${pesan.join('; ')}`, perIsian };
    }
    const umum = err?.message && !adalahPesanValidasiUmum(err.message) ? err.message : '';
    return { ringkasan: umum || 'Gagal menyimpan surat masuk. Periksa kembali isian Anda, lalu coba lagi.', perIsian };
}

export function validasiFormulirSuratMasuk({
    resolvedUnitKerjaId,
    formData,
    isEditMode,
    tahunBaru,
    filesEnabled,
    perluAlasanKoreksi,
    alasanKoreksi,
    pisahkanDisposisi,
    sifatSurat,
    jalurAksesTerkendali,
}) {
    if (!resolvedUnitKerjaId) return { message: 'Pilih unit kerja terlebih dahulu' };
    const archiveSelectionError = validateSuratArchiveSelection(formData);
    if (archiveSelectionError) return { message: archiveSelectionError };
    if (!formData.jenisSurat) return { field: 'jenisSurat', message: 'Jenis Surat wajib diisi' };
    if (!formData.tanggalSurat) return { field: 'tanggalSurat', message: 'Tanggal Surat wajib diisi' };
    if ((!isEditMode || tahunBaru !== null) && tahunDiLuarRentang(formData.tanggalSurat)) {
        return { field: 'tanggalSurat', message: PESAN_TAHUN_DI_LUAR_RENTANG };
    }
    const galatDiterima = galatTanggalDiterima(formData.tanggalSurat, formData.tanggalDiterima);
    if (galatDiterima) return { field: 'tanggalDiterima', message: galatDiterima };
    const galatNoAgenda = isEditMode ? null : galatNomorUrut(formData.noUrut, 'No. Agenda');
    if (galatNoAgenda) return { field: 'noUrut', message: galatNoAgenda };
    if (!formData.perihal?.trim()) return { field: 'perihal', message: 'Perihal wajib diisi' };
    if (!formData.dari?.trim()) return { field: 'dari', message: 'Pengirim (Dari) wajib diisi' };
    if (!formData.kepada?.trim()) return { field: 'kepada', message: 'Penerima (Kepada) wajib diisi' };
    const galatPanjang = galatPanjangIsian(formData, BATAS_ISIAN_SURAT_MASUK);
    if (galatPanjang) return galatPanjang;
    const galatLink = filesEnabled ? linkDokumenError(formData.linkDokumen) : null;
    if (galatLink) return { field: 'linkDokumen', message: galatLink };
    if (perluAlasanKoreksi && alasanKoreksi.trim().length < 10) {
        return { field: 'alasanKoreksi', message: 'Alasan koreksi wajib diisi, minimal 10 karakter' };
    }
    if (!isEditMode) {
        const { targets } = pisahkanDisposisi(formData.disposisi);
        if (targets.length > 0 && isSifatTerkendali(sifatSurat) && !jalurAksesTerkendali) {
            return { field: 'disposisi', message: PESAN_TERKENDALI };
        }
        const galatBatas = targets.length > 0 ? galatBatasWaktu(formData.disposisiBatasWaktu) : null;
        if (galatBatas) return { field: 'disposisiBatasWaktu', message: galatBatas };
    }
    return null;
}
