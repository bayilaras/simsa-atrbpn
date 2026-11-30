import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipVitalForm from './ArsipVitalForm'
import ArsipTerjagaForm from '../ArsipTerjaga/ArsipTerjagaForm'

// Label formulir Tetapkan terhubung ke kontrolnya, dan isian yang belum
// disimpan tidak hilang saat dialog ditutup tanpa sengaja.

const mocks = vi.hoisted(() => ({ search: vi.fn() }))
vi.mock('@/services/arsip.service', () => ({ arsipService: { search: mocks.search } }))

const FORM_KOSONG = {
    arsipId: '', kategoriVital: '', tingkatKekritisan: '', kategoriTerjaga: '', alasanPenetapan: '',
    metodeProteksi: '', jadwalBackup: '', lokasiBackup: '', mediaBackup: '', penanggungJawab: '',
    dasarHukum: '', uraianIsi: '', tanggalPenetapan: '', tanggalReviewSelanjutnya: '', periodePelaporanHari: '365', catatan: '',
}

function Pembungkus({ Formulir }) {
    const [open, setOpen] = useState(true)
    const [form, setForm] = useState(FORM_KOSONG)
    return (
        <>
            <p>{open ? 'Dialog terbuka' : 'Dialog tertutup'}</p>
            <Formulir open={open} onOpenChange={setOpen} form={form} setForm={setForm} onSubmit={() => {}} unitKerjaId="ditjen" />
        </>
    )
}

let routers = []
function tampilkan(Formulir) {
    const router = createMemoryRouter([{ path: '/', element: <Pembungkus Formulir={Formulir} /> }])
    routers.push(router)
    return render(<RouterProvider router={router} />)
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.search.mockResolvedValue({ success: true, data: [] })
})
afterEach(() => { cleanup(); routers.forEach(router => router.dispose()); routers = [] })

describe('label formulir Tetapkan Arsip Vital', () => {
    it('setiap isian dapat ditemukan lewat labelnya', () => {
        tampilkan(ArsipVitalForm)
        for (const label of ['Kategori Vital *', 'Tingkat Kekritisan *', 'Metode Proteksi', 'Jadwal Backup']) {
            expect(screen.getByLabelText(label)).toHaveAttribute('role', 'combobox')
        }
        for (const label of ['Alasan Penetapan', 'Lokasi Backup/Simpan', 'Media Backup', 'Tgl. Penetapan', 'Tgl. Review Berikutnya', 'Penanggung Jawab']) {
            expect(screen.getByLabelText(label)).toBeInTheDocument()
        }
    })
})

describe('label formulir Tetapkan Arsip Terjaga', () => {
    it('setiap isian dapat ditemukan lewat labelnya', () => {
        tampilkan(ArsipTerjagaForm)
        expect(screen.getByLabelText('Kategori Terjaga (sesuai Permen) *')).toHaveAttribute('role', 'combobox')
        for (const label of ['Dasar Hukum Penetapan', 'Uraian Isi Ringkas', 'Tgl. Penetapan', 'Tinjauan Berikutnya', 'Periode (Hari)', 'Catatan Tambahan']) {
            expect(screen.getByLabelText(label)).toBeInTheDocument()
        }
    })
})

describe.each([
    ['Arsip Vital', ArsipVitalForm, 'Penanggung Jawab'],
    ['Arsip Terjaga', ArsipTerjagaForm, 'Catatan Tambahan'],
])('isian belum disimpan pada formulir Tetapkan %s', (_nama, Formulir, isian) => {
    it('menutup langsung bila belum ada isian', async () => {
        tampilkan(Formulir)
        fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
        expect(await screen.findByText('Dialog tertutup')).toBeInTheDocument()
        expect(screen.queryByText('Buang isian?')).not.toBeInTheDocument()
    })

    it('bertanya dulu sebelum membuang isian, dan tetap terbuka bila pengguna lanjut mengisi', async () => {
        tampilkan(Formulir)
        fireEvent.change(screen.getByLabelText(isian), { target: { value: 'Isian uji' } })
        fireEvent.click(screen.getByRole('button', { name: 'Batal' }))

        expect(await screen.findByText('Buang isian?')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Lanjut mengisi' }))
        await waitFor(() => expect(screen.queryByText('Buang isian?')).not.toBeInTheDocument())
        expect(screen.getByText('Dialog terbuka')).toBeInTheDocument()
        expect(screen.getByLabelText(isian)).toHaveValue('Isian uji')

        fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
        fireEvent.click(await screen.findByRole('button', { name: 'Buang isian' }))
        expect(await screen.findByText('Dialog tertutup')).toBeInTheDocument()
    })
})
