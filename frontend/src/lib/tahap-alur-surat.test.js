import { describe, expect, it } from 'vitest'
import {
    TAHAP_ALUR, aksiUtama, daftarPeriksa, disposisiTerbuka, kalimatPosisi, menungguSiapa,
    ringkasanBerkasArsip, sisaHariBatas, tahapAlur, tahapDilewati, teksBatasWaktu,
} from './tahap-alur-surat'

const HARI_INI = '2026-12-24'
const alurAktif = (tambahan = {}) => ({
    rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'aktif', unitPencatat: { id: 'u-tu', nama: 'Tata Usaha' } },
    anggota: [{ jenis: 'surat_masuk' }],
    relasi: [],
    disposisi: [],
    aksiDiizinkan: [],
    ...tambahan,
})

describe('tahap alur surat', () => {
    it('mendaftar enam tahap berurutan', () => {
        expect(TAHAP_ALUR.map(item => item.label)).toEqual([
            'Dicatat', 'Didisposisikan', 'Ditindaklanjuti', 'Selesai Ditangani', 'Siap Diarsipkan', 'Diarsipkan',
        ])
    })

    it('menghitung sisa hari dan teks batas waktu', () => {
        expect(sisaHariBatas('2026-12-26', HARI_INI)).toBe(2)
        expect(sisaHariBatas(null, HARI_INI)).toBeNull()
        expect(teksBatasWaktu('2026-12-26', HARI_INI)).toBe('batas waktu: 2 hari lagi')
        expect(teksBatasWaktu('2026-12-24', HARI_INI)).toBe('batas waktu: hari ini')
        expect(teksBatasWaktu('2026-12-21', HARI_INI)).toBe('lewat batas waktu 3 hari')
        expect(teksBatasWaktu('', HARI_INI)).toBe('')
    })

    it('surat masuk bergerak dari tahap 1 sampai 3 menurut status alurnya', () => {
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { statusAlur: 'terdaftar' } })).toBe(1)
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan' }, alur: alurAktif() })).toBe(2)
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { statusAlur: 'ditindaklanjuti' }, alur: alurAktif() })).toBe(3)
    })

    it('alur aktif tanpa pekerjaan terbuka berada di tahap 4, alur selesai di tahap 5, berkas arsip di tahap 6', () => {
        const siap = alurAktif({
            disposisi: [{ status: 'processed' }],
            kesiapanArsip: { disposisiTerbuka: 0, suratKeluarTertahan: 0 },
        })
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan' }, alur: siap })).toBe(4)
        // Masih ada disposisi terbuka: belum selesai ditangani.
        expect(tahapAlur({
            jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan' },
            alur: alurAktif({ disposisi: [{ status: 'sent' }], kesiapanArsip: { disposisiTerbuka: 1, suratKeluarTertahan: 0 } }),
        })).toBe(2)
        const selesai = alurAktif({ rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'selesai' } })
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { statusAlur: 'selesai' }, alur: selesai })).toBe(5)
        expect(tahapAlur({ alur: { ...selesai, berkasArsip: { dapatDibuka: false } } })).toBe(6)
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { isArchived: true } })).toBe(6)
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { alurArsip: { sudahAdaBerkasArsip: true } } })).toBe(6)
    })

    it('surat tunggal yang sudah selesai langsung siap diarsipkan; anggota alur menunggu alurnya', () => {
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { status: 'sudah_dibalas', alurArsip: { melaluiRangkaian: false } } })).toBe(5)
        expect(tahapAlur({ jenis: 'surat_masuk', surat: { status: 'sudah_dibalas', alurArsip: { melaluiRangkaian: true } }, alur: alurAktif() })).toBe(4)
        expect(tahapAlur({ jenis: 'surat_keluar', surat: { approvalStatus: 'approved' } })).toBe(5)
    })

    it('surat keluar tidak melewati tahap disposisi', () => {
        expect(tahapAlur({ jenis: 'surat_keluar', surat: { approvalStatus: 'draft' } })).toBe(1)
        expect(tahapAlur({ jenis: 'surat_keluar', surat: { approvalStatus: 'pending' } })).toBe(3)
        expect(tahapDilewati({ jenis: 'surat_keluar' })).toEqual([2])
        expect(tahapDilewati({ jenis: 'surat_masuk', surat: { selesaiTanpaBalasan: true } })).toEqual([3])
        expect(tahapDilewati({ jenis: 'surat_masuk', surat: {} })).toEqual([])
    })
})

describe('siapa yang sedang ditunggu', () => {
    it('menyebut unit tujuan disposisi beserta batas waktunya dan menandai yang terlambat', () => {
        const alur = alurAktif({
            disposisi: [
                { status: 'sent', batasWaktu: '2026-12-26', targetUnit: { nama: 'Direktorat A' } },
                { status: 'received', batasWaktu: '2026-12-21', targetUnit: { nama: 'Direktorat B' } },
                { status: 'processed', targetUnit: { nama: 'Direktorat C' } },
            ],
            kesiapanArsip: { disposisiTerbuka: 2, suratKeluarTertahan: 0 },
        })
        expect(disposisiTerbuka(alur).map(row => row.targetUnit.nama)).toEqual(['Direktorat B', 'Direktorat A'])
        const hasil = menungguSiapa({ jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan' }, alur, hariIni: HARI_INI })
        expect(hasil).toEqual({
            tahap: 2,
            teks: 'Menunggu tindak lanjut dari Direktorat B dan 1 unit lain (lewat batas waktu 3 hari)',
            lewatBatas: true,
        })
        expect(kalimatPosisi({ jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan' }, alur, hariIni: HARI_INI }).kalimat)
            .toBe('Tahap 2/6: Didisposisikan · Menunggu tindak lanjut dari Direktorat B dan 1 unit lain (lewat batas waktu 3 hari)')
    })

    it('menjelaskan tahap persetujuan surat keluar', () => {
        expect(menungguSiapa({ jenis: 'surat_keluar', surat: { approvalStatus: 'pending' }, namaPenyetuju: 'Kasubbag TU' }).teks)
            .toBe('Menunggu persetujuan dari Kasubbag TU')
        expect(menungguSiapa({ jenis: 'surat_keluar', surat: { approvalStatus: 'pending' } }).teks)
            .toBe('Menunggu persetujuan dari penyetuju yang ditunjuk')
        expect(menungguSiapa({ jenis: 'surat_keluar', surat: { approvalStatus: 'draft' } }).teks)
            .toBe('Masih draf. Menunggu pembuat surat mengajukan persetujuan')
    })

    it('pada tahap 5 dan 6 menyebut pengarsipan, lokasi, dan retensi', () => {
        const selesai = alurAktif({ rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'selesai', unitPencatat: { nama: 'Tata Usaha' } } })
        expect(menungguSiapa({ jenis: 'surat_masuk', surat: {}, alur: selesai }).teks)
            .toBe('Menunggu Tata Usaha mengarsipkan alur RS-2026-000001 sebagai satu berkas')
        // Pengguna yang berwenang tidak diberi tahu "menunggu unit lain".
        expect(menungguSiapa({ jenis: 'surat_masuk', surat: {}, alur: { ...selesai, aksiDiizinkan: ['berkaskan'] } }).teks)
            .toBe('Alur RS-2026-000001 siap Anda arsipkan sebagai satu berkas')
        const tuntas = alurAktif({
            rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'aktif', unitPencatat: { nama: 'Tata Usaha' } },
            anggota: [{ jenis: 'surat_masuk' }, { jenis: 'surat_keluar' }],
            disposisi: [{ status: 'processed' }],
            kesiapanArsip: { disposisiTerbuka: 0, suratKeluarTertahan: 0 },
        })
        expect(menungguSiapa({ jenis: 'surat_masuk', surat: {}, alur: tuntas }).teks)
            .toBe('Menunggu Tata Usaha menandai alur RS-2026-000001 selesai')
        expect(menungguSiapa({ jenis: 'surat_masuk', surat: {}, alur: { ...tuntas, aksiDiizinkan: ['tandai_selesai', 'berkaskan'] } }).teks)
            .toBe('Semua tindak lanjut sudah selesai. Anda dapat menandai alur RS-2026-000001 selesai')
        const berkas = {
            dapatDibuka: true, arsipId: 'a-1', nomorBerkas: 'RS-2026-000001', adaLokasi: true,
            lokasiSimpan: { id: 'l-1', jalur: ['Ruang 1', 'Rak A', 'Boks 3'] }, statusPemicuRetensi: 'menunggu',
        }
        expect(ringkasanBerkasArsip(berkas)).toEqual({
            nomorBerkas: 'RS-2026-000001', lokasi: 'Ruang 1 / Rak A / Boks 3', adaLokasi: true,
            retensi: 'menunggu verifikasi', statusPemicu: 'menunggu',
        })
        expect(ringkasanBerkasArsip({ dapatDibuka: false })).toBeNull()
        expect(ringkasanBerkasArsip({ dapatDibuka: true, lokasiLama: { fc: '2', laci: '1', folder: '7' } }).lokasi).toBe('FC 2 / Laci 1 / Folder 7')
        expect(menungguSiapa({ alur: { ...selesai, berkasArsip: berkas } }))
            .toEqual({
                tahap: 6,
                teks: 'Berkas RS-2026-000001 · Lokasi: Ruang 1 / Rak A / Boks 3 · Tanggal Mulai Hitung Retensi menunggu verifikasi',
                lewatBatas: false,
            })
        expect(menungguSiapa({ alur: { ...selesai, berkasArsip: { dapatDibuka: false } } }).teks)
            .toBe('Sudah menjadi berkas arsip Unit Pengolah')
    })
})

describe('tombol utama', () => {
    it('surat masuk baru: Disposisikan Surat dengan pendamping Tandai Selesai Tanpa Balasan', () => {
        const surat = { statusAlur: 'terdaftar', aksiDiizinkan: ['disposisi', 'arsipkan'] }
        expect(aksiUtama({ jenis: 'surat_masuk', surat, bolehTandaiSelesai: true })).toEqual({
            kunci: 'disposisi', label: 'Disposisikan Surat',
            sekunder: { kunci: 'tandai_selesai', label: 'Tandai Selesai Tanpa Balasan' },
        })
        expect(aksiUtama({ jenis: 'surat_masuk', surat }).sekunder).toBeNull()
        // Tanpa hak disposisi dari server tidak ada tombol.
        expect(aksiUtama({ jenis: 'surat_masuk', surat: { statusAlur: 'terdaftar', aksiDiizinkan: [] } })).toBeNull()
    })

    it('unit tujuan disposisi: Terima lalu Buat Tindak Lanjut', () => {
        expect(aksiUtama({ jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan', aksiDiizinkan: ['terima'] } }))
            .toEqual({ kunci: 'terima', label: 'Terima & Buat Tindak Lanjut' })
        expect(aksiUtama({
            jenis: 'surat_masuk',
            surat: { statusAlur: 'didisposisikan', aksiDiizinkan: ['saya_balas', 'penyelesaian'], distribusiUnitSaya: { id: 'd-1' } },
        })).toEqual({ kunci: 'tindak_lanjut', label: 'Buat Tindak Lanjut' })
    })

    it('surat keluar: penyetuju meninjau, pembuat mengajukan', () => {
        expect(aksiUtama({ jenis: 'surat_keluar', surat: { approvalStatus: 'pending' }, penyetujuSaatIni: true }))
            .toEqual({ kunci: 'setujui', label: 'Tinjau & Setujui' })
        expect(aksiUtama({ jenis: 'surat_keluar', surat: { approvalStatus: 'draft' }, bolehAjukan: true }))
            .toEqual({ kunci: 'ajukan', label: 'Ajukan Persetujuan' })
    })

    it('alur yang siap: Arsipkan sebagai Berkas mendahului tombol lain; alur lama tanpa arsip mendapat tombol pelengkap', () => {
        const siap = alurAktif({
            rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'selesai' }, aksiDiizinkan: ['berkaskan', 'buka_kembali'],
        })
        expect(aksiUtama({ jenis: 'surat_masuk', surat: { aksiDiizinkan: ['disposisi'] }, alur: siap }))
            .toEqual({ kunci: 'arsipkan_berkas', label: 'Arsipkan sebagai Berkas' })
        const lama = alurAktif({ rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'diberkaskan' }, aksiDiizinkan: ['buat_berkas_arsip'] })
        expect(aksiUtama({ alur: lama })).toEqual({ kunci: 'arsipkan_berkas', label: 'Buat Berkas Arsip dari Alur Ini' })
        const tinggalTutup = alurAktif({
            disposisi: [{ status: 'processed' }], kesiapanArsip: { disposisiTerbuka: 0, suratKeluarTertahan: 0 },
            aksiDiizinkan: ['tandai_selesai'],
        })
        expect(aksiUtama({ jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan', aksiDiizinkan: [] }, alur: tinggalTutup }))
            .toEqual({ kunci: 'tandai_alur_selesai', label: 'Tandai Alur Selesai' })
    })

    it('surat tunggal yang selesai: Arsipkan Surat; setelah menjadi berkas: Buka Detail Arsip', () => {
        expect(aksiUtama({ jenis: 'surat_masuk', surat: { status: 'sudah_dibalas', alurArsip: { melaluiRangkaian: false }, aksiDiizinkan: ['arsipkan'] } }))
            .toEqual({ kunci: 'arsipkan_surat', label: 'Arsipkan Surat' })
        expect(aksiUtama({ alur: alurAktif({ berkasArsip: { dapatDibuka: true, arsipId: 'a-1' } }) }))
            .toEqual({ kunci: 'buka_arsip', label: 'Buka Detail Arsip', arsipId: 'a-1' })
        expect(aksiUtama({ alur: alurAktif({ berkasArsip: { dapatDibuka: false } }) })).toBeNull()
    })
})

describe('daftar periksa kesiapan arsip', () => {
    it('hanya menampilkan butir yang dapat dinilai dari data yang tersedia', () => {
        const alur = alurAktif({
            anggota: [{ jenis: 'surat_masuk' }, { jenis: 'surat_keluar' }],
            disposisi: [{ status: 'processed' }, { status: 'sent' }],
            kesiapanArsip: { disposisiTerbuka: 1, suratKeluarTertahan: 0 },
        })
        const butir = daftarPeriksa({ jenis: 'surat_masuk', surat: { adaBerkas: true, klasifikasiKode: 'HK.01' }, alur })
        expect(butir.map(item => [item.kunci, item.terpenuhi])).toEqual([
            ['pdf', true], ['klasifikasi', true], ['disposisi', false], ['surat_keluar', true],
        ])
        // Ada-tidaknya PDF tidak diketahui: butirnya tidak ditampilkan.
        expect(daftarPeriksa({ jenis: 'surat_keluar', surat: { approvalStatus: 'approved' } }).map(item => item.kunci))
            .toEqual(['klasifikasi', 'persetujuan'])
        const diarsipkan = alurAktif({ berkasArsip: { dapatDibuka: true, adaLokasi: false, statusPemicuRetensi: 'terverifikasi' } })
        expect(daftarPeriksa({ alur: diarsipkan }).map(item => [item.kunci, item.terpenuhi]))
            .toEqual([['lokasi', false], ['retensi', true]])
    })

    it('menganggap klasifikasi terpenuhi begitu alurnya sudah menjadi berkas arsip', () => {
        const surat = { adaBerkas: false, approvalStatus: 'approved' }
        const belum = daftarPeriksa({ jenis: 'surat_keluar', surat, alur: alurAktif() })
        expect(belum.find(item => item.kunci === 'klasifikasi').terpenuhi).toBe(false)
        const sudah = daftarPeriksa({ jenis: 'surat_keluar', surat, alur: alurAktif({ berkasArsip: { dapatDibuka: false } }) })
        expect(sudah.find(item => item.kunci === 'klasifikasi').terpenuhi).toBe(true)
    })
})
