import { selectedSuratArchiveRules } from '@/lib/surat-archive-selection'
import { normalisasiSifat } from '@/lib/tindak-lanjut'

export const TINGKAT_PERKEMBANGAN_OPTIONS = [
    { value: 'Asli', label: 'Asli' },
    { value: 'Salinan', label: 'Salinan' },
    { value: 'Tembusan', label: 'Tembusan' },
]

export const KLASIFIKASI_KEAMANAN_OPTIONS = [
    { value: 'biasa', label: 'Biasa/Terbuka' },
    { value: 'terbatas', label: 'Terbatas' },
    { value: 'rahasia', label: 'Rahasia' },
    { value: 'sangat_rahasia', label: 'Sangat Rahasia' },
]

export const RANK_KELAS = { biasa: 0, terbatas: 1, rahasia: 2, sangat_rahasia: 3 }
export const rankKelas = (kelas) => (Object.hasOwn(RANK_KELAS, kelas) ? RANK_KELAS[kelas] : undefined)

export const kelasSumberSurat = (record = {}, suratType) => {
    const jenis = suratType || (record.klasifikasiKeamanan !== undefined ? 'keluar' : 'masuk')
    return normalisasiSifat(jenis === 'keluar' ? record.klasifikasiKeamanan ?? 'terbatas' : record.sifatSurat)
}

export const JUDUL_ARSIP_PERMANEN = 'Pengarsipan bersifat permanen.'
export const PESAN_ARSIP_PERMANEN =
    'Setelah disimpan, surat ini terkunci: tidak dapat diubah atau dihapus, dan berkas PDF tidak dapat lagi ditambahkan dari halaman surat. Pengarsipan tidak dapat dibatalkan, dan arsip tidak dapat dihapus dari aplikasi.'
export const PERNYATAAN_ARSIP_PERMANEN = 'Saya memahami bahwa pengarsipan ini permanen dan tidak dapat dibatalkan.'
export const GALAT_PERNYATAAN_ARSIP = 'Centang pernyataan di atas sebelum menyimpan arsip.'

export const UNIT_PENGOLAH_OPTIONS = [
    { value: 'Ditjen', label: 'Ditjen' },
    { value: 'SekDitjen', label: 'Sesditjen' },
    { value: 'Dit. BPPT', label: 'Dit. BPPT' },
    { value: 'Dit. PTEP', label: 'Dit. PTEP' },
    { value: 'Dit. KTPP', label: 'Dit. KTPP' },
]

export const buildFormData = (record = {}, kelasSumber) => ({
    nomorBerkas: record.nomorSurat || '',
    kodeKlasifikasi: record.klasifikasiKode || record.klasifikasiFasilitatifKode || record.klasifikasiSubstantifKode || '',
    klasifikasiItemId: record.klasifikasiItemId || '',
    klasifikasiArsip: selectedSuratArchiveRules(record).classification?.jenis || '',
    uraianBerkas: record.perihal || '',
    unitPengolah: '',
    kurunWaktuDari: '',
    kurunWaktuSampai: '',
    jraKode: record.jraKode || '',
    jraItemId: record.jraItemId || '',
    jraUraianPreview: record.jraUraian || '',
    retensiAktifPreview: record.jraRetensiAktif ?? '',
    retensiInaktifPreview: record.jraRetensiInaktif ?? '',
    hasilAkhirPreview: record.jraKeterangan || '',
    jraVersionPreview: record.jraVersion || '',
    jraReferencePreview: record.jraReference || '',
    klasifikasiKeamanan: rankKelas(kelasSumber) === undefined ? '' : kelasSumber,
    personInCharge: '',
    keterangan: '',
    storageLocationId: '',
})

export const buildItems = ({ perihal, tanggalSurat }) => ([
    {
        nomor: '1',
        uraian: perihal || '',
        perkembangan: 'Asli',
        tanggal: tanggalSurat || '',
        jumlah: 1,
        lokasiFc: '',
        lokasiLaci: '',
        lokasiFolder: '',
    },
])

export const idPetunjuk = (id) => `${id}-petunjuk`
