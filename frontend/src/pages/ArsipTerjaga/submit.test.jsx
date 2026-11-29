import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipTerjaga from './index'
import { PESAN_PERIODE } from './payload'

const mocks = vi.hoisted(() => ({
    findAll: vi.fn(), getStats: vi.fn(), getDueForReporting: vi.fn(), create: vi.fn(), update: vi.fn(),
    toast: vi.fn(), formPatch: {}, editPatch: {}, formulirTerakhir: null,
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'ditjen' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/arsip-terjaga.service', () => ({ arsipTerjagaService: mocks }))
vi.mock('./ReportingDialog', () => ({ default: () => null }))
vi.mock('./ArsipTerjagaTable', () => ({
    default: ({ data, onOpenDetail }) => data.map(item => (
        <button key={item.id} onClick={() => onOpenDetail(item)}>Buka {item.nomorBerkas}</button>
    )),
}))
vi.mock('./ArsipTerjagaForm', () => ({
    default: ({ open, form, setForm, onSubmit }) => {
        mocks.formulirTerakhir = form
        return open ? (
            <div>
                <button onClick={() => setForm(f => ({ ...f, ...mocks.formPatch }))}>Isi formulir</button>
                <button onClick={onSubmit}>Tetapkan</button>
            </div>
        ) : null
    },
}))
vi.mock('./ArsipTerjagaDetail', () => ({
    default: ({ open, setForm, onUpdate }) => open ? (
        <div>
            <button onClick={() => setForm(f => ({ ...f, ...mocks.editPatch }))}>Ubah formulir</button>
            <button onClick={onUpdate}>Simpan Perubahan</button>
        </div>
    ) : null,
}))

const ARSIP_ID = '11111111-1111-4111-8111-111111111111'
const TERSIMPAN = {
    id: 'terjaga-1', arsipId: ARSIP_ID, nomorBerkas: 'TERJAGA-1', kategoriTerjaga: 'kepulauan',
    dasarHukum: null, uraianIsi: 'Peta pulau terluar', tanggalPenetapan: '2026-11-01',
    tanggalReviewSelanjutnya: '2027-11-01', periodePelaporanHari: 365, catatan: null,
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.formPatch = {}
    mocks.editPatch = {}
    mocks.findAll.mockResolvedValue({ success: true, data: [], total: 0, page: 1, totalPages: 0 })
    mocks.getStats.mockResolvedValue({ success: true, data: { total: 0, byStatus: [] } })
    mocks.getDueForReporting.mockResolvedValue({ success: true, data: [] })
    mocks.create.mockResolvedValue({ success: true })
    mocks.update.mockResolvedValue({ success: true })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

async function bukaFormulirBaru() {
    render(<ArsipTerjaga />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tetapkan Arsip Terjaga' }))
}

describe('penetapan arsip terjaga', () => {
    it('memakai tanggal hari ini di Jakarta setiap kali formulir dibuka', async () => {
        // 30 November 18.30 UTC = 1 Desember 01.30 WIB.
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-30T18:30:00.000Z') })
        await bukaFormulirBaru()
        expect(mocks.formulirTerakhir).toMatchObject({ tanggalPenetapan: '2026-12-01', tanggalReviewSelanjutnya: '2027-12-01' })

        // Tab dibiarkan terbuka sampai lusa: formulir berikutnya tidak memakai tanggal lama.
        vi.setSystemTime(new Date('2026-12-02T03:00:00.000Z'))
        fireEvent.click(screen.getByRole('button', { name: 'Tetapkan Arsip Terjaga' }))
        expect(mocks.formulirTerakhir).toMatchObject({ tanggalPenetapan: '2026-12-02', tanggalReviewSelanjutnya: '2027-12-02' })
    })

    it('tidak mengirim isian opsional yang dikosongkan', async () => {
        mocks.formPatch = { arsipId: ARSIP_ID, kategoriTerjaga: 'kepulauan', tanggalPenetapan: '2026-12-01', tanggalReviewSelanjutnya: '', periodePelaporanHari: '' }
        await bukaFormulirBaru()
        fireEvent.click(screen.getByRole('button', { name: 'Isi formulir' }))
        fireEvent.click(screen.getByRole('button', { name: 'Tetapkan' }))

        await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
        expect(mocks.create.mock.calls[0][0]).toStrictEqual({
            arsipId: ARSIP_ID, unitKerjaId: 'ditjen', kategoriTerjaga: 'kepulauan', tanggalPenetapan: '2026-12-01',
        })
    })

    it('menolak periode di luar batas sebelum mengirim', async () => {
        mocks.formPatch = { arsipId: ARSIP_ID, kategoriTerjaga: 'kepulauan', periodePelaporanHari: '0' }
        await bukaFormulirBaru()
        fireEvent.click(screen.getByRole('button', { name: 'Isi formulir' }))
        fireEvent.click(screen.getByRole('button', { name: 'Tetapkan' }))
        expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: PESAN_PERIODE, variant: 'destructive' }))
        expect(mocks.create).not.toHaveBeenCalled()
    })

    it('mengabaikan klik Tetapkan kedua selama permintaan pertama berjalan', async () => {
        let selesaikan
        mocks.create.mockImplementation(() => new Promise((resolve) => { selesaikan = resolve }))
        mocks.formPatch = { arsipId: ARSIP_ID, kategoriTerjaga: 'kepulauan' }
        await bukaFormulirBaru()
        fireEvent.click(screen.getByRole('button', { name: 'Isi formulir' }))
        const tetapkan = screen.getByRole('button', { name: 'Tetapkan' })
        fireEvent.click(tetapkan)
        fireEvent.click(tetapkan)

        await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
        selesaikan({ success: true })
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Berhasil' })))
        expect(mocks.create).toHaveBeenCalledTimes(1)
    })
})

describe('perubahan arsip terjaga', () => {
    beforeEach(() => {
        mocks.findAll.mockResolvedValue({ success: true, total: 1, page: 1, totalPages: 1, data: [TERSIMPAN] })
    })

    it('tidak mengirim balik nilai kosong dari server dan menghapus isian yang dikosongkan dengan null', async () => {
        mocks.editPatch = { tanggalReviewSelanjutnya: '', catatan: 'Ditinjau ulang' }
        render(<ArsipTerjaga />)
        fireEvent.click(await screen.findByRole('button', { name: 'Buka TERJAGA-1' }))
        fireEvent.click(screen.getByRole('button', { name: 'Ubah formulir' }))
        fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }))

        await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
        expect(mocks.update.mock.calls[0]).toStrictEqual(['terjaga-1', {
            kategoriTerjaga: 'kepulauan',
            uraianIsi: 'Peta pulau terluar',
            tanggalPenetapan: '2026-11-01',
            tanggalReviewSelanjutnya: null,
            periodePelaporanHari: 365,
            catatan: 'Ditinjau ulang',
        }])
    })

    it('mengabaikan klik Simpan Perubahan kedua selama permintaan pertama berjalan', async () => {
        let selesaikan
        mocks.update.mockImplementation(() => new Promise((resolve) => { selesaikan = resolve }))
        render(<ArsipTerjaga />)
        fireEvent.click(await screen.findByRole('button', { name: 'Buka TERJAGA-1' }))
        const simpan = screen.getByRole('button', { name: 'Simpan Perubahan' })
        fireEvent.click(simpan)
        fireEvent.click(simpan)

        await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1))
        selesaikan({ success: true })
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Berhasil' })))
        expect(mocks.update).toHaveBeenCalledTimes(1)
    })
})
