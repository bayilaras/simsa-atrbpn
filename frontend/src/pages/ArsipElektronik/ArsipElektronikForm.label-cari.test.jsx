import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipElektronikForm from './ArsipElektronikForm'

// Label isian terhubung ke kontrolnya, dan jawaban pencarian arsip induk yang
// datang terlambat tidak menimpa hasil kata kunci terbaru.

const state = vi.hoisted(() => ({ get: vi.fn(), search: vi.fn() }))
vi.mock('@/context/AuthContext', async () => ({ default: (await import('react')).createContext(null) }))
vi.mock('@/services/arsip-attachment-upload.service', () => ({ uploadArsipAttachment: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get: state.get } }))
vi.mock('@/services/arsip.service', () => ({ arsipService: { search: state.search } }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { files: true, fileUploads: true } }) }))

function Form({ awal = {} }) {
    const [form, setForm] = useState({
        arsipId: '', fileAttachmentId: '', sourceType: 'born_digital', jumlahHalaman: '', mediaAsal: '',
        tanggalDigitalisasi: '', alatDigitalisasi: '', softwareDigitalisasi: '', catatanKonversi: '', ...awal,
    })
    return <ArsipElektronikForm open onOpenChange={vi.fn()} form={form} setForm={setForm} onSubmit={vi.fn()} />
}

beforeEach(() => {
    vi.clearAllMocks()
    state.get.mockResolvedValue({ data: [] })
    state.search.mockResolvedValue({ data: [] })
})
afterEach(cleanup)

describe('label formulir Registrasi Arsip Elektronik', () => {
    it('setiap isian dapat ditemukan lewat labelnya', () => {
        render(<Form awal={{ arsipId: 'arsip-1' }} />)
        for (const label of ['Bitstream/lampiran terkendali *', 'Sumber rekod *', 'Media asal']) {
            expect(screen.getByLabelText(label)).toHaveAttribute('role', 'combobox')
        }
        expect(screen.getByLabelText('Jumlah halaman')).toHaveAttribute('type', 'number')
        expect(screen.getByLabelText('Tanggal digitalisasi')).toHaveAttribute('type', 'date')
        expect(screen.getByLabelText('Alat digitalisasi')).toHaveAttribute('placeholder', 'Merek/tipe scanner')
        expect(screen.getByLabelText('Perangkat lunak')).toHaveAttribute('placeholder', 'Nama dan versi')
        expect(screen.getByLabelText('Catatan proses/konversi')).toHaveAttribute('placeholder', 'Provenans, QC, atau perubahan format')
    })
})

describe('pencarian arsip induk', () => {
    it('mengabaikan jawaban lama yang datang setelah jawaban kata kunci terbaru', async () => {
        let jawabLama
        state.search.mockImplementation(({ q }) => q === 'lama'
            ? new Promise(resolve => { jawabLama = resolve })
            : Promise.resolve({ data: q === 'baru' ? [{ id: 'b', nomorBerkas: 'BARU-002' }] : [] }))
        render(<Form />)
        fireEvent.click(screen.getByRole('button', { name: 'Cari' }))
        const cari = await screen.findByRole('textbox', { name: 'Cari arsip induk' })

        fireEvent.change(cari, { target: { value: 'lama' } })
        await waitFor(() => expect(state.search).toHaveBeenCalledWith({ q: 'lama', limit: 10 }))
        fireEvent.change(cari, { target: { value: 'baru' } })
        expect(await screen.findByText('BARU-002')).toBeInTheDocument()

        jawabLama({ data: [{ id: 'a', nomorBerkas: 'LAMA-001' }] })
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(screen.queryByText('LAMA-001')).not.toBeInTheDocument()
        expect(screen.getByText('BARU-002')).toBeInTheDocument()
    })
})
