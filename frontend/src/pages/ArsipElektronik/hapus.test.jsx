import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipElektronik from './index'

// Hapus metadata elektronik memakai dialog aplikasi, bukan window.confirm.

const mocks = vi.hoisted(() => ({
    getAll: vi.fn(), getStats: vi.fn(), getPending: vi.fn(), delete: vi.fn(), toast: vi.fn(),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/arsip-elektronik.service', () => ({ arsipElektronikService: mocks }))
vi.mock('./ArsipElektronikTable', () => ({
    default: ({ data, onDelete }) => data.map(item => (
        <button key={item.id} onClick={() => onDelete(item.id)}>Hapus {item.registrationCode}</button>
    )),
}))
vi.mock('./ArsipElektronikForm', () => ({ default: () => null }))
vi.mock('./ArsipElektronikDetail', () => ({ default: () => null }))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAll.mockResolvedValue({ data: [{ id: 'el-1', registrationCode: 'REG-1' }], totalPages: 1, total: 1 })
    mocks.getStats.mockResolvedValue({})
    mocks.getPending.mockResolvedValue({ data: [] })
    mocks.delete.mockResolvedValue({ success: true })
    vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('window.confirm tidak boleh dipakai') })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const mintaHapus = async () => {
    render(<ArsipElektronik />)
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus REG-1' }))
    return within(await screen.findByRole('alertdialog', { name: 'Hapus metadata elektronik?' }))
}

describe('hapus metadata arsip elektronik', () => {
    it('menghapus hanya setelah tombol Hapus di dialog aplikasi dipilih', async () => {
        const dialog = await mintaHapus()
        expect(mocks.delete).not.toHaveBeenCalled()
        fireEvent.click(dialog.getByRole('button', { name: 'Hapus' }))
        await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith('el-1'))
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: 'Berhasil dihapus' }))
    })

    it('Batal tidak menghapus apa pun', async () => {
        const dialog = await mintaHapus()
        fireEvent.click(dialog.getByRole('button', { name: 'Batal' }))
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
        expect(mocks.delete).not.toHaveBeenCalled()
    })
})
