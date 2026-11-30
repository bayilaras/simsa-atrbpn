import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PenyusutanArsip from './PenyusutanArsip'

// Hapus draf usulan memakai dialog aplikasi, bukan window.confirm.

const mocks = vi.hoisted(() => ({
    findAll: vi.fn(), findById: vi.fn(), getCandidates: vi.fn(), deleteBatch: vi.fn(), toast: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'ditjen' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/penyusutan.service', () => ({ penyusutanService: mocks }))

const DRAF = { id: 'batch-0001-aaaa', nomorBA: 'BA-DRAF-01', status: 'draft', jenisPenyusutan: 'pemindahan', items: [] }

beforeEach(() => {
    vi.clearAllMocks()
    mocks.findAll.mockResolvedValue({ data: [DRAF], pagination: { total: 1 } })
    mocks.findById.mockResolvedValue(DRAF)
    mocks.getCandidates.mockResolvedValue([])
    mocks.deleteBatch.mockResolvedValue({ success: true })
    vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('window.confirm tidak boleh dipakai') })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const mintaHapus = async () => {
    render(<PenyusutanArsip />)
    fireEvent.click(await screen.findByRole('button', { name: /BA-DRAF-01/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Hapus Draft/ }))
    return within(await screen.findByRole('alertdialog', { name: 'Hapus usulan penyusutan?' }))
}

describe('hapus draf usulan penyusutan', () => {
    it('menghapus hanya setelah tombol Hapus di dialog aplikasi dipilih', async () => {
        const dialog = await mintaHapus()
        expect(mocks.deleteBatch).not.toHaveBeenCalled()
        fireEvent.click(dialog.getByRole('button', { name: 'Hapus' }))
        await waitFor(() => expect(mocks.deleteBatch).toHaveBeenCalledWith('batch-0001-aaaa', 'ditjen'))
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: 'Berhasil', description: 'Usulan berhasil dihapus' }))
    })

    it('Batal tidak menghapus apa pun', async () => {
        const dialog = await mintaHapus()
        fireEvent.click(dialog.getByRole('button', { name: 'Batal' }))
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
        expect(mocks.deleteBatch).not.toHaveBeenCalled()
    })
})
