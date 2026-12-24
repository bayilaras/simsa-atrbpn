import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KartuKinerjaAlur } from './KartuKinerjaAlur'

const mocks = vi.hoisted(() => ({ getKinerjaAlur: vi.fn() }))
vi.mock('@/services/dashboard.service', () => ({ default: { getKinerjaAlur: mocks.getKinerjaAlur } }))

const tahapKosong = { rataRataHari: null, jumlahAlur: 0 }
const kinerja = {
    waktuPenyelesaian: {
        disposisiKeSelesai: { rataRataHari: 3, jumlahAlur: 2 },
        selesaiKeDiarsipkan: { rataRataHari: 1.5, jumlahAlur: 1250 },
        disposisiKeDiarsipkan: tahapKosong,
    },
    berkasArsip: 4,
    berkasTanpaLokasi: 2,
    verifikasiPemicu: { terverifikasi: 1, menungguVerifikasi: 0, belumDicatat: 3 },
    perUnit: [
        { unitKerjaId: 'unit-a', unitKerjaNama: 'Unit Sintetis A', berkasArsip: 3, tanpaLokasi: 1, terverifikasi: 1, menungguVerifikasi: 0, belumDicatat: 2 },
        { unitKerjaId: 'unit-b', unitKerjaNama: null, berkasArsip: 1, tanpaLokasi: 1, terverifikasi: 0, menungguVerifikasi: 0, belumDicatat: 1 },
    ],
}
const kinerjaKosong = {
    waktuPenyelesaian: { disposisiKeSelesai: tahapKosong, selesaiKeDiarsipkan: tahapKosong, disposisiKeDiarsipkan: tahapKosong },
    berkasArsip: 0, berkasTanpaLokasi: 0, verifikasiPemicu: { terverifikasi: 0, menungguVerifikasi: 0, belumDicatat: 0 }, perUnit: [],
}
const petak = (label) => screen.getByText(label).parentElement

beforeEach(() => {
    mocks.getKinerjaAlur.mockReset().mockResolvedValue(kinerja)
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('kartu Kinerja Alur Surat dan Arsip', () => {
    it('menampilkan keadaan memuat lalu rata-rata waktu, hitungan berkas, dan tabel per unit', async () => {
        render(<KartuKinerjaAlur />)
        expect(screen.getByRole('heading', { name: 'Kinerja Alur Surat dan Arsip' })).toBeInTheDocument()
        expect(screen.getByRole('status')).toHaveTextContent('Memuat ringkasan kinerja')

        await waitFor(() => expect(petak('Disposisi pertama → selesai')).toHaveTextContent('3 hari'))
        expect(petak('Disposisi pertama → selesai')).toHaveTextContent('dari 2 alur surat')
        // Angka memakai format Indonesia: koma desimal dan titik ribuan.
        expect(petak('Selesai → diarsipkan')).toHaveTextContent('1,5 hari')
        expect(petak('Selesai → diarsipkan')).toHaveTextContent('dari 1.250 alur surat')
        // Tahap tanpa data tidak ditampilkan sebagai nol hari.
        expect(petak('Disposisi pertama → diarsipkan')).toHaveTextContent('—')
        expect(petak('Disposisi pertama → diarsipkan')).toHaveTextContent('Belum ada data')
        expect(petak('Disposisi pertama → diarsipkan')).not.toHaveTextContent('0 hari')

        expect(petak('Jumlah berkas arsip')).toHaveTextContent('4')
        expect(petak('Belum ada lokasi simpan')).toHaveTextContent('2')
        expect(petak('Tanggal mulai hitung retensi terverifikasi')).toHaveTextContent('1')
        expect(petak('Tanggal mulai hitung menunggu verifikasi')).toHaveTextContent('0')
        expect(petak('Tanggal mulai hitung belum dicatat')).toHaveTextContent('3')

        const baris = screen.getAllByRole('row')
        expect(baris).toHaveLength(3)
        expect(within(baris[1]).getAllByRole('cell').map((sel) => sel.textContent)).toEqual(['Unit Sintetis A', '3', '1', '1', '0', '2'])
        // Tanpa nama unit, kode unit yang ditampilkan.
        expect(within(baris[2]).getAllByRole('cell')[0]).toHaveTextContent('unit-b')
        expect(mocks.getKinerjaAlur).toHaveBeenCalledTimes(1)
    })

    it('menampilkan keadaan kosong bila belum ada alur yang selesai atau diarsipkan', async () => {
        mocks.getKinerjaAlur.mockResolvedValue(kinerjaKosong)
        render(<KartuKinerjaAlur />)
        expect(await screen.findByText('Belum ada alur surat yang selesai atau diarsipkan untuk diringkas.')).toBeInTheDocument()
        expect(screen.queryByRole('table')).toBeNull()
        expect(screen.queryByText('Jumlah berkas arsip')).toBeNull()
    })

    it('gagal muat dan jawaban yang bentuknya tidak dikenali tidak menjadi angka nol', async () => {
        mocks.getKinerjaAlur.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]).mockResolvedValueOnce(kinerja)
        render(<KartuKinerjaAlur />)
        const galat = await screen.findByRole('alert')
        expect(galat).toHaveTextContent('Gagal memuat ringkasan kinerja alur surat dan arsip.')
        expect(screen.queryByText('Jumlah berkas arsip')).toBeNull()

        fireEvent.click(within(galat).getByRole('button', { name: 'Coba lagi' }))
        await waitFor(() => expect(mocks.getKinerjaAlur).toHaveBeenCalledTimes(2))
        expect(await screen.findByRole('alert')).toHaveTextContent('Gagal memuat ringkasan kinerja')
        expect(screen.queryByText('Jumlah berkas arsip')).toBeNull()

        fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Coba lagi' }))
        await waitFor(() => expect(petak('Disposisi pertama → selesai')).toHaveTextContent('3 hari'))
        expect(screen.queryByRole('alert')).toBeNull()
    })

    it('muat ulang yang gagal mempertahankan angka terakhir dengan tanda belum diperbarui', async () => {
        const { rerender } = render(<KartuKinerjaAlur muatUlangKe={1} />)
        await waitFor(() => expect(petak('Disposisi pertama → selesai')).toHaveTextContent('3 hari'))

        mocks.getKinerjaAlur.mockRejectedValueOnce(new Error('offline'))
        rerender(<KartuKinerjaAlur muatUlangKe={2} />)
        expect(await screen.findByText(/Ringkasan belum dapat diperbarui/)).toBeInTheDocument()
        expect(petak('Disposisi pertama → selesai')).toHaveTextContent('3 hari')
        expect(screen.queryByRole('alert')).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        await waitFor(() => expect(screen.queryByText(/Ringkasan belum dapat diperbarui/)).toBeNull())
        expect(mocks.getKinerjaAlur).toHaveBeenCalledTimes(3)
    })
})
