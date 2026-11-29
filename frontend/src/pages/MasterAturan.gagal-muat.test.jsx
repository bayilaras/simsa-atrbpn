import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import KlasifikasiArsip from './KlasifikasiArsip'
import JadwalRetensi from './JadwalRetensi'

// Daftar klasifikasi dan JRA yang gagal dimuat tidak boleh tampak sebagai
// "belum ada data".

const mocks = vi.hoisted(() => ({
    get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn(), toast: vi.fn(), getById: vi.fn(), getActive: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'sa', role: 'super_admin' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/api', () => ({ api: mocks, default: mocks }))
vi.mock('@/services/regulatory-rule-set.service', () => ({ default: { getById: mocks.getById, getActive: mocks.getActive } }))

const halaman = [
    ['klasifikasi', KlasifikasiArsip, { id: 11, kode: 'HK.01', jenis: 'Produk hukum sintetis', level: 0, children: [] }, 'Produk hukum sintetis', 'Daftar klasifikasi gagal dimuat', 'Belum ada data klasifikasi'],
    ['JRA', JadwalRetensi, { id: 21, kode: 'HK.01', uraian: 'Retensi produk hukum sintetis', level: 0, children: [] }, 'Retensi produk hukum sintetis', 'Daftar JRA gagal dimuat', 'Belum ada data JRA'],
]

// Jawaban daftar diatur per uji; statistik selalu berhasil.
function aturDaftar(...jawaban) {
    let urutan = 0
    mocks.get.mockImplementation(async (url) => {
        if (url.endsWith('/stats')) return { success: true, data: null }
        const berikut = jawaban[Math.min(urutan, jawaban.length - 1)]
        urutan += 1
        if (berikut instanceof Error) throw berikut
        return berikut
    })
}

const tampil = (Komponen) => render(<MemoryRouter initialEntries={['/master?ruleSetId=rs-1&mode=draft']}><Komponen /></MemoryRouter>)

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getById.mockResolvedValue({ success: true, data: { id: 'rs-1', status: 'draft' } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe.each(halaman)('daftar %s', (_nama, Komponen, butir, teks, judulGagal, teksKosong) => {
    it('galat jaringan menampilkan "gagal dimuat" dan Coba lagi memuat datanya', async () => {
        aturDaftar(new Error('Tidak dapat terhubung ke server.'), { success: true, data: [butir] })
        tampil(Komponen)

        expect(await screen.findByRole('heading', { name: judulGagal })).toBeInTheDocument()
        expect(screen.queryByText(teksKosong)).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))

        expect(await screen.findByText(teks)).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: judulGagal })).toBeNull()
    })

    it('jawaban server yang menyatakan gagal juga bukan "belum ada data"', async () => {
        aturDaftar({ success: false, message: 'Versi aturan tidak tersedia' })
        tampil(Komponen)

        expect(await screen.findByRole('heading', { name: judulGagal })).toBeInTheDocument()
        expect(screen.queryByText(teksKosong)).toBeNull()
    })

    it('jawaban kosong tetap berarti belum ada data', async () => {
        aturDaftar({ success: true, data: [] })
        tampil(Komponen)

        expect(await screen.findByText(teksKosong)).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: judulGagal })).toBeNull()
    })
})
