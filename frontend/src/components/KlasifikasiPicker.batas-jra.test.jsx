import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { BATAS_JRA_SEMUA, KlasifikasiPicker } from './KlasifikasiPicker'

// Tab "Semua" memuat ratusan butir JRA; yang dirender dibatasi dan ditambah
// atas permintaan.

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'staff' } }) }))

const klasifikasi = { id: 81, kode: 'TU.02.03', jenis: 'Pembinaan Kearsipan', tipe: 'fasilitatif', isSelectable: true }
const butir = (n) => ({
    id: n, kode: `F.${String(n).padStart(4, '0')}`, uraian: `Butir retensi nomor ${String(n).padStart(4, '0')}`,
    retensiAktif: '2 tahun', retensiInaktif: '3 tahun', keterangan: 'Musnah', isSelectable: true,
})
const semua = Array.from({ length: 250 }, (_, i) => butir(i + 1))

beforeEach(() => {
    api.get.mockReset()
    api.get.mockImplementation(async (url) => {
        if (url.includes('/mapping/')) return { success: true, suggestedJRA: [], mappings: [] }
        if (url.endsWith('/jra')) return { success: true, data: semua }
        return { success: true, data: [klasifikasi] }
    })
})
afterEach(cleanup)

async function bukaTabSemua() {
    render(<KlasifikasiPicker value="" onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pilih Klasifikasi Arsip' }))
    fireEvent.click(await screen.findByRole('button', { name: /Pembinaan Kearsipan/ }))
    fireEvent.click(await screen.findByRole('button', { name: /^Semua \(/ }))
    await screen.findByRole('button', { name: /Butir retensi nomor 0001/ })
    return within(screen.getByRole('dialog'))
}

const jumlahButir = (dialog) => dialog.queryAllByRole('button', { name: /Butir retensi nomor/ }).length

describe('batas butir JRA di tab Semua', () => {
    it('merender paling banyak seratus butir dan menyebut berapa yang belum tampil', async () => {
        const dialog = await bukaTabSemua()

        expect(BATAS_JRA_SEMUA).toBe(100)
        expect(jumlahButir(dialog)).toBe(100)
        expect(dialog.getByText(/Menampilkan 100 dari 250 butir/)).toBeInTheDocument()
        expect(dialog.queryByRole('button', { name: /Butir retensi nomor 0101/ })).toBeNull()
    })

    it('menambah seratus butir tiap diminta sampai semuanya tampil', async () => {
        const dialog = await bukaTabSemua()

        fireEvent.click(dialog.getByRole('button', { name: 'Tampilkan 100 butir berikutnya' }))
        expect(jumlahButir(dialog)).toBe(200)
        expect(dialog.getByText(/Menampilkan 200 dari 250 butir/)).toBeInTheDocument()

        fireEvent.click(dialog.getByRole('button', { name: 'Tampilkan 50 butir berikutnya' }))
        expect(jumlahButir(dialog)).toBe(250)
        expect(dialog.queryByText(/Menampilkan \d+ dari/)).toBeNull()
        expect(dialog.queryByRole('button', { name: /butir berikutnya/ })).toBeNull()
    })

    it('pencarian menemukan butir di luar seratus pertama dan mengembalikan batas ke awal', async () => {
        const dialog = await bukaTabSemua()
        fireEvent.click(dialog.getByRole('button', { name: 'Tampilkan 100 butir berikutnya' }))
        expect(jumlahButir(dialog)).toBe(200)

        fireEvent.change(dialog.getByPlaceholderText('Cari JRA...'), { target: { value: 'nomor 0240' } })
        await waitFor(() => expect(jumlahButir(dialog)).toBe(1))
        expect(dialog.getByRole('button', { name: /Butir retensi nomor 0240/ })).toBeInTheDocument()

        fireEvent.change(dialog.getByPlaceholderText('Cari JRA...'), { target: { value: '' } })
        await waitFor(() => expect(jumlahButir(dialog)).toBe(100))
    })

    it('daftar pendek tampil seluruhnya tanpa tombol tambahan', async () => {
        api.get.mockImplementation(async (url) => {
            if (url.includes('/mapping/')) return { success: true, suggestedJRA: [], mappings: [] }
            if (url.endsWith('/jra')) return { success: true, data: semua.slice(0, 12) }
            return { success: true, data: [klasifikasi] }
        })
        const dialog = await bukaTabSemua()

        expect(jumlahButir(dialog)).toBe(12)
        expect(dialog.queryByRole('button', { name: /butir berikutnya/ })).toBeNull()
    })
})
