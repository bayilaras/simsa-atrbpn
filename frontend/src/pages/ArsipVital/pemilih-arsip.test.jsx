import { useState } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipVitalForm from './ArsipVitalForm'
import ArsipTerjagaForm from '../ArsipTerjaga/ArsipTerjagaForm'

const mocks = vi.hoisted(() => ({ search: vi.fn() }))
vi.mock('@/services/arsip.service', () => ({ arsipService: { search: mocks.search } }))

const ARSIP = [
    { id: 'a-1', nomorBerkas: 'B-001', uraianBerkas: 'Sertipikat tanah negara' },
    { id: 'a-2', nomorBerkas: 'B-002', uraianBerkas: 'Perjanjian batas wilayah' },
]

function Pembungkus({ Formulir, onSubmit = () => {}, menyimpan = false }) {
    const [form, setForm] = useState({
        arsipId: '', kategoriVital: '', tingkatKekritisan: '', kategoriTerjaga: '', alasanPenetapan: '',
        metodeProteksi: '', jadwalBackup: '', lokasiBackup: '', mediaBackup: '', penanggungJawab: '',
        dasarHukum: '', uraianIsi: '', tanggalPenetapan: '', tanggalReviewSelanjutnya: '', periodePelaporanHari: '365', catatan: '',
    })
    return <Formulir open onOpenChange={() => {}} form={form} setForm={setForm} onSubmit={onSubmit} unitKerjaId="ditjen" menyimpan={menyimpan} />
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.search.mockResolvedValue({ success: true, data: ARSIP })
})
// useBlocker (dipakai peringatan isian belum disimpan) membutuhkan data router.
let routers = []
function tampilkan(ui) {
    const router = createMemoryRouter([{ path: '/', element: ui }])
    routers.push(router)
    return render(<RouterProvider router={router} />)
}

afterEach(() => { cleanup(); routers.forEach(router => router.dispose()); routers = [] })

describe.each([
    ['Arsip Vital', ArsipVitalForm],
    ['Arsip Terjaga', ArsipTerjagaForm],
])('pemilih arsip pada formulir Tetapkan %s', (_nama, Formulir) => {
    it('menampilkan hasil pencarian sebagai tombol yang dapat dipilih tanpa tetikus', async () => {
        tampilkan(<Pembungkus Formulir={Formulir} />)
        const tetapkan = screen.getByRole('button', { name: 'Tetapkan' })
        expect(tetapkan).toBeDisabled()

        fireEvent.change(screen.getByLabelText('Cari Arsip dari Database *'), { target: { value: 'B-00' } })
        const hasil = within(await screen.findByRole('list', { name: 'Hasil pencarian arsip' })).getAllByRole('button')
        expect(hasil).toHaveLength(2)
        expect(hasil[1]).toHaveAttribute('type', 'button')
        expect(hasil[1]).toHaveTextContent('B-002')
        hasil[1].focus()
        expect(hasil[1]).toHaveFocus()

        fireEvent.click(hasil[1])
        expect(await screen.findByText('Arsip berhasil dipilih')).toBeInTheDocument()
        expect(screen.getByLabelText('Cari Arsip dari Database *')).toHaveValue('B-002')
        expect(tetapkan).toBeEnabled()
    })

    it('mengabaikan jawaban pencarian lama yang datang setelah pencarian terbaru', async () => {
        let jawabLama
        mocks.search
            .mockImplementationOnce(() => new Promise((resolve) => { jawabLama = resolve }))
            .mockResolvedValueOnce({ success: true, data: [ARSIP[1]] })
        tampilkan(<Pembungkus Formulir={Formulir} />)
        const cari = screen.getByLabelText('Cari Arsip dari Database *')
        fireEvent.change(cari, { target: { value: 'ser' } })
        fireEvent.change(cari, { target: { value: 'perjanjian' } })
        const daftar = await screen.findByRole('list', { name: 'Hasil pencarian arsip' })
        expect(within(daftar).getAllByRole('button')).toHaveLength(1)

        jawabLama({ success: true, data: [ARSIP[0]] })
        await waitFor(() => expect(mocks.search).toHaveBeenCalledTimes(2))
        expect(within(daftar).getByRole('button')).toHaveTextContent('B-002')
        expect(screen.queryByText('B-001')).not.toBeInTheDocument()
    })

    it('menonaktifkan Tetapkan dan Batal selama penyimpanan berjalan', () => {
        tampilkan(<Pembungkus Formulir={Formulir} menyimpan />)
        expect(screen.getByRole('button', { name: 'Menyimpan…' })).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Batal' })).toBeDisabled()
    })
})
