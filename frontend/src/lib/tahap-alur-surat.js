import { tanggalHariIniJakarta } from '@/lib/format-tanggal'
import { labelUmurSuratMasuk } from '@/lib/tindak-lanjut-surat-masuk'

/**
 * Enam tahap siklus hidup surat, dari dicatat sampai tersimpan sebagai arsip.
 * Semua nilai dihitung dari jawaban server yang sudah ada (statusAlur,
 * alurArsip, status rangkaian, disposisi); tidak ada yang disimpan.
 */
export const TAHAP_ALUR = [
    { nomor: 1, kunci: 'dicatat', label: 'Dicatat', warna: 'merah' },
    { nomor: 2, kunci: 'didisposisikan', label: 'Didisposisikan', warna: 'kuning' },
    { nomor: 3, kunci: 'ditindaklanjuti', label: 'Ditindaklanjuti', warna: 'jingga' },
    { nomor: 4, kunci: 'selesai', label: 'Selesai Ditangani', warna: 'biru' },
    { nomor: 5, kunci: 'siap_diarsipkan', label: 'Siap Diarsipkan', warna: 'ungu' },
    { nomor: 6, kunci: 'diarsipkan', label: 'Diarsipkan', warna: 'hijau' },
]

const SEHARI = 86_400_000
const DISPOSISI_TERBUKA = new Set(['sent', 'received'])

function nomorHari(teks) {
    const cocok = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof teks === 'string' ? teks : '')
    return cocok ? Date.UTC(Number(cocok[1]), Number(cocok[2]) - 1, Number(cocok[3])) / SEHARI : null
}

/** Selisih hari dari hari ini ke batas waktu (negatif = sudah lewat); null bila tanpa batas waktu. */
export function sisaHariBatas(batasWaktu, hariIni = tanggalHariIniJakarta()) {
    const batas = nomorHari(batasWaktu)
    const kini = nomorHari(hariIni)
    return batas === null || kini === null ? null : batas - kini
}

/** "batas waktu: 2 hari lagi", "batas waktu: hari ini", atau "lewat batas waktu 3 hari". */
export function teksBatasWaktu(batasWaktu, hariIni) {
    const sisa = sisaHariBatas(batasWaktu, hariIni)
    if (sisa === null) return ''
    if (sisa < 0) return `lewat batas waktu ${-sisa} hari`
    if (sisa === 0) return 'batas waktu: hari ini'
    return `batas waktu: ${sisa} hari lagi`
}

/** Disposisi yang masih menunggu unit tujuan, batas waktu terdekat lebih dulu. */
export function disposisiTerbuka(alur) {
    const daftar = Array.isArray(alur?.disposisi) ? alur.disposisi : []
    return daftar
        .filter((row) => DISPOSISI_TERBUKA.has(row.status))
        .sort((a, b) => (nomorHari(a.batasWaktu) ?? Infinity) - (nomorHari(b.batasWaktu) ?? Infinity))
}

function adaTindakLanjut(alur) {
    return (alur?.relasi?.length ?? 0) > 0 || (alur?.anggota ?? []).some((node) => node.jenis === 'surat_keluar')
}

function statusRangkaian(surat, alur) {
    return alur?.rangkaian?.status ?? surat?.rangkaian?.status ?? null
}

function selesaiSendiri(jenis, surat) {
    if (!surat) return false
    return jenis === 'surat_keluar' ? (surat.approvalStatus || 'draft') === 'approved' : surat.status === 'sudah_dibalas'
}

/** Surat ini diarsipkan utuh bersama alurnya (bukan satu per satu). */
function melaluiAlur(surat, alur) {
    if (typeof surat?.alurArsip?.melaluiRangkaian === 'boolean') return surat.alurArsip.melaluiRangkaian
    return ['aktif', 'selesai'].includes(statusRangkaian(surat, alur))
}

/**
 * Tahap (1–6) surat atau alur surat.
 * - `jenis`: 'surat_masuk' | 'surat_keluar' | null (hanya alur, mis. di Lacak Surat);
 * - `surat`: jawaban detail surat (boleh null);
 * - `alur`: jawaban detail alur surat (boleh null bila surat belum beralur).
 */
export function tahapAlur({ jenis = null, surat = null, alur = null } = {}) {
    if (alur?.berkasArsip || surat?.alurArsip?.sudahAdaBerkasArsip === true || surat?.isArchived === true) return 6
    const status = statusRangkaian(surat, alur)
    if (status === 'selesai' || status === 'diberkaskan') return 5
    if (selesaiSendiri(jenis, surat)) return melaluiAlur(surat, alur) ? 4 : 5
    const kesiapan = alur?.kesiapanArsip
    if (status === 'aktif' && kesiapan && kesiapan.disposisiTerbuka === 0 && kesiapan.suratKeluarTertahan === 0
        && ((alur.disposisi?.length ?? 0) > 0 || adaTindakLanjut(alur))) return 4
    if (jenis === 'surat_keluar') {
        if ((surat?.approvalStatus || 'draft') === 'pending' || surat?.statusAlur === 'ditindaklanjuti') return 3
        return status ? 3 : 1
    }
    const statusAlur = surat?.statusAlur
        ?? (adaTindakLanjut(alur) ? 'ditindaklanjuti' : (alur?.disposisi?.length ?? 0) > 0 ? 'didisposisikan' : 'terdaftar')
    if (statusAlur === 'ditindaklanjuti') return 3
    if (statusAlur === 'didisposisikan') return 2
    return 1
}

/** Tahap yang tidak berlaku untuk jenis surat ini (ditampilkan redup, bukan "sudah dilalui"). */
export function tahapDilewati({ jenis = null, surat = null } = {}) {
    if (jenis === 'surat_keluar') return [2]
    if (jenis === 'surat_masuk' && surat?.selesaiTanpaBalasan === true) return [3]
    return []
}

function teksDisposisi(terbuka, hariIni) {
    const [pertama, ...lain] = terbuka
    const unit = pertama.targetUnit?.nama || 'unit tujuan'
    const pokok = pertama.status === 'sent' ? `Menunggu ${unit} menerima disposisi` : `Menunggu tindak lanjut dari ${unit}`
    const tambahan = lain.length > 0 ? ` dan ${lain.length} unit lain` : ''
    const batas = teksBatasWaktu(pertama.batasWaktu, hariIni)
    return `${pokok}${tambahan}${batas ? ` (${batas})` : ''}`
}

const LABEL_PEMICU = {
    terverifikasi: 'sudah diverifikasi',
    menunggu: 'menunggu verifikasi',
    belum: 'belum dicatat',
}

function teksLokasi(berkas) {
    if (berkas.lokasiSimpan?.jalur?.length) return berkas.lokasiSimpan.jalur.join(' / ')
    if (berkas.lokasiLama) {
        return [berkas.lokasiLama.fc && `FC ${berkas.lokasiLama.fc}`, berkas.lokasiLama.laci && `Laci ${berkas.lokasiLama.laci}`, berkas.lokasiLama.folder && `Folder ${berkas.lokasiLama.folder}`]
            .filter(Boolean).join(' / ')
    }
    return ''
}

/** Lokasi fisik dan status retensi berkas arsip untuk tahap 6 dan kartu Status Arsip. */
export function ringkasanBerkasArsip(berkas) {
    if (!berkas?.dapatDibuka) return null
    return {
        nomorBerkas: berkas.nomorBerkas || '-',
        lokasi: teksLokasi(berkas) || 'Belum diisi',
        adaLokasi: berkas.adaLokasi === true,
        retensi: LABEL_PEMICU[berkas.statusPemicuRetensi] ?? LABEL_PEMICU.belum,
        statusPemicu: berkas.statusPemicuRetensi ?? 'belum',
    }
}

/**
 * Siapa yang sedang ditunggu pada tahap ini. `namaUnit` adalah nama unit
 * pemilik surat (dipakai bila alur belum ada). Mengembalikan
 * { teks, lewatBatas }.
 */
export function menungguSiapa({ jenis = null, surat = null, alur = null, namaUnit = '', namaPenyetuju = '', hariIni } = {}) {
    const tahap = tahapAlur({ jenis, surat, alur })
    const terbuka = disposisiTerbuka(alur)
    const lewatBatas = terbuka.some((row) => (sisaHariBatas(row.batasWaktu, hariIni) ?? 0) < 0)
    const pencatat = alur?.rangkaian?.unitPencatat?.nama || namaUnit || 'unit pencatat'
    const kode = alur?.rangkaian?.kode ?? surat?.rangkaian?.kode ?? ''
    const hasil = (teks) => ({ tahap, teks, lewatBatas: tahap < 5 && lewatBatas })
    // Bila pengguna ini sendiri yang berwenang, kalimatnya tidak menyebut "menunggu unit lain".
    const aksiAlur = new Set(Array.isArray(alur?.aksiDiizinkan) ? alur.aksiDiizinkan : [])

    if (tahap === 6) {
        const berkas = ringkasanBerkasArsip(alur?.berkasArsip)
        if (berkas) return hasil(`Berkas ${berkas.nomorBerkas} · Lokasi: ${berkas.lokasi} · Tanggal Mulai Hitung Retensi ${berkas.retensi}`)
        return hasil(alur?.berkasArsip || surat?.alurArsip?.sudahAdaBerkasArsip ? 'Sudah menjadi berkas arsip Unit Pengolah' : 'Surat sudah tersimpan sebagai arsip')
    }
    if (tahap === 5) {
        const status = statusRangkaian(surat, alur)
        if (status === 'diberkaskan') return hasil(`Alur ${kode} sudah ditutup, tetapi berkas arsipnya belum dibuat`)
        if (status === 'selesai') {
            return hasil(aksiAlur.has('berkaskan')
                ? `Alur ${kode} siap Anda arsipkan sebagai satu berkas`.replace('  ', ' ')
                : `Menunggu ${pencatat} mengarsipkan alur ${kode} sebagai satu berkas`)
        }
        return hasil(`Menunggu diarsipkan oleh ${namaUnit || 'unit pemilik surat'}`)
    }
    if (tahap === 4) {
        if (terbuka.length > 0) return hasil(`Surat ini selesai ditangani. ${teksDisposisi(terbuka, hariIni)}`)
        if (aksiAlur.has('tandai_selesai')) return hasil(`Semua tindak lanjut sudah selesai. Anda dapat menandai alur ${kode} selesai`.replace('  ', ' '))
        return hasil(`Menunggu ${pencatat} menandai alur ${kode} selesai`.replace('  ', ' '))
    }
    if (jenis === 'surat_keluar') {
        const persetujuan = surat?.approvalStatus || 'draft'
        if (persetujuan === 'pending') return hasil(`Menunggu persetujuan${namaPenyetuju ? ` dari ${namaPenyetuju}` : ' dari penyetuju yang ditunjuk'}`)
        if (persetujuan === 'rejected') return hasil('Dikembalikan untuk diperbaiki. Menunggu perbaikan dari pembuat surat')
        if (persetujuan === 'draft') return hasil('Masih draf. Menunggu pembuat surat mengajukan persetujuan')
    }
    if (terbuka.length > 0) return hasil(teksDisposisi(terbuka, hariIni))
    if (tahap === 3) {
        const tertahan = alur?.kesiapanArsip?.suratKeluarTertahan ?? 0
        if (tertahan > 0) return hasil(`Menunggu persetujuan ${tertahan} surat keluar`)
        if (aksiAlur.has('tandai_selesai')) return hasil('Semua tindak lanjut sudah selesai. Anda dapat menandai alur selesai')
        return hasil(`Menunggu ${pencatat} menandai alur selesai`)
    }
    if (tahap === 2) return hasil('Semua disposisi sudah ditanggapi. Menunggu tindak lanjut atau penyelesaian')
    const umur = jenis === 'surat_masuk' ? labelUmurSuratMasuk(surat, hariIni) : null
    return hasil(`Menunggu disposisi atau tindak lanjut dari ${namaUnit || pencatat}${umur ? ` (${umur.toLowerCase()})` : ''}`)
}

/** Kalimat ringkas di atas detail: "Tahap 2/6: Didisposisikan · Menunggu …". */
export function kalimatPosisi(args) {
    const { tahap, teks, lewatBatas } = menungguSiapa(args)
    const label = TAHAP_ALUR[tahap - 1].label
    return { tahap, label, teks, lewatBatas, kalimat: `Tahap ${tahap}/${TAHAP_ALUR.length}: ${label} · ${teks}` }
}

/**
 * Satu tombol utama sesuai peran dan keadaan. Semua syarat memakai
 * `aksiDiizinkan` dari server; fungsi ini hanya memilih mana yang paling
 * relevan. Mengembalikan { kunci, label } atau null; `sekunder` (opsional)
 * adalah satu tombol pendamping.
 */
export function aksiUtama({ jenis = null, surat = null, alur = null, bolehTandaiSelesai = false, bolehAjukan = false, penyetujuSaatIni = false } = {}) {
    const aksiSurat = new Set(Array.isArray(surat?.aksiDiizinkan) ? surat.aksiDiizinkan : [])
    const aksiAlur = new Set(Array.isArray(alur?.aksiDiizinkan) ? alur.aksiDiizinkan : [])
    const tahap = tahapAlur({ jenis, surat, alur })
    const milik = (surat?.aksesMelalui ?? 'owner') === 'owner'

    if (aksiAlur.has('berkaskan') && tahap >= 4) return { kunci: 'arsipkan_berkas', label: 'Arsipkan sebagai Berkas' }
    if (aksiAlur.has('buat_berkas_arsip')) return { kunci: 'arsipkan_berkas', label: 'Buat Berkas Arsip dari Alur Ini' }
    if (jenis === 'surat_masuk') {
        if (aksiSurat.has('terima')) return { kunci: 'terima', label: 'Terima & Buat Tindak Lanjut' }
        if (['penyelesaian', 'saya_balas', 'buat_nota_dinas'].some((kode) => aksiSurat.has(kode)) && surat?.distribusiUnitSaya) {
            return { kunci: 'tindak_lanjut', label: 'Buat Tindak Lanjut' }
        }
        if (tahap === 1 && aksiSurat.has('disposisi')) {
            return {
                kunci: 'disposisi',
                label: 'Disposisikan Surat',
                sekunder: bolehTandaiSelesai ? { kunci: 'tandai_selesai', label: 'Tandai Selesai Tanpa Balasan' } : null,
            }
        }
    }
    if (jenis === 'surat_keluar') {
        if (penyetujuSaatIni) return { kunci: 'setujui', label: 'Tinjau & Setujui' }
        if (bolehAjukan) return { kunci: 'ajukan', label: 'Ajukan Persetujuan' }
    }
    if (tahap === 4 && aksiAlur.has('tandai_selesai')) return { kunci: 'tandai_alur_selesai', label: 'Tandai Alur Selesai' }
    if (tahap === 5 && milik && aksiSurat.has('arsipkan') && surat?.isArchived !== true) return { kunci: 'arsipkan_surat', label: 'Arsipkan Surat' }
    if (tahap === 6 && alur?.berkasArsip?.dapatDibuka && alur.berkasArsip.arsipId) return { kunci: 'buka_arsip', label: 'Buka Detail Arsip', arsipId: alur.berkasArsip.arsipId }
    return null
}

/**
 * Daftar periksa kesiapan arsip. Butir dengan `terpenuhi: null` belum dapat
 * dinilai dari data yang tersedia bagi pengguna ini dan tidak ditampilkan.
 */
export function daftarPeriksa({ jenis = null, surat = null, alur = null } = {}) {
    const butir = []
    if (surat) {
        butir.push({ kunci: 'pdf', label: 'PDF surat terunggah', terpenuhi: adaBerkasSurat(surat) })
        butir.push({
            kunci: 'klasifikasi',
            label: 'Klasifikasi arsip dipilih',
            // Berkas arsip sebuah alur selalu dibuat dengan klasifikasi dan JRA, jadi butir ini
            // terpenuhi walau surat ini sendiri tidak membawa klasifikasi.
            terpenuhi: alur?.berkasArsip
                ? true
                : jenis === 'surat_keluar'
                    ? Boolean(surat.klasifikasiFasilitatifKode || surat.klasifikasiSubstantifKode || surat.klasifikasiFasilitatif || surat.klasifikasiSubstantif)
                    : Boolean(surat.klasifikasiKode || surat.klasifikasi),
        })
    }
    if (jenis === 'surat_keluar' && surat) {
        butir.push({ kunci: 'persetujuan', label: 'Surat disetujui', terpenuhi: (surat.approvalStatus || 'draft') === 'approved' })
    }
    const adaDisposisi = (alur?.disposisi?.length ?? 0) > 0
    if (alur && adaDisposisi) {
        butir.push({ kunci: 'disposisi', label: 'Semua disposisi selesai', terpenuhi: disposisiTerbuka(alur).length === 0 })
    }
    const tertahan = alur?.kesiapanArsip?.suratKeluarTertahan
    if (typeof tertahan === 'number' && adaTindakLanjut(alur)) {
        butir.push({ kunci: 'surat_keluar', label: 'Semua surat keluar dalam alur disetujui', terpenuhi: tertahan === 0 })
    }
    if (alur?.berkasArsip?.dapatDibuka) {
        butir.push({ kunci: 'lokasi', label: 'Lokasi simpan berkas diisi', terpenuhi: alur.berkasArsip.adaLokasi === true })
        butir.push({ kunci: 'retensi', label: 'Tanggal Mulai Hitung Retensi diverifikasi', terpenuhi: alur.berkasArsip.statusPemicuRetensi === 'terverifikasi' })
    }
    return butir.filter((item) => item.terpenuhi !== null)
}

/** Benar/salah bila server memberi tahu ada-tidaknya berkas; null bila tidak diketahui. */
function adaBerkasSurat(surat) {
    if (typeof surat.adaBerkas === 'boolean') return surat.adaBerkas
    if (Array.isArray(surat.attachments)) return surat.attachments.length > 0 || Boolean(surat.filePath || surat.fileUrl)
    if ('filePath' in surat || 'fileUrl' in surat || 'linkDokumen' in surat) return Boolean(surat.filePath || surat.fileUrl || surat.linkDokumen)
    return null
}
