import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipElektronik from './index'

const mocks = vi.hoisted(() => ({
    getAll: vi.fn(), getStats: vi.fn(), getPending: vi.fn(), verify: vi.fn(), create: vi.fn(), toast: vi.fn(),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/arsip-elektronik.service', () => ({ arsipElektronikService: mocks }))
vi.mock('./ArsipElektronikTable', () => ({
    default: ({ data, onOpenVerify }) => data.map(item => (
        <button key={item.id} onClick={() => onOpenVerify(item)}>Buka {item.registrationCode}</button>
    )),
}))
vi.mock('./ArsipElektronikForm', () => ({
    default: ({ open, setForm, onSubmit, menyimpan }) => open ? (
        <div>
            <button onClick={() => setForm(f => ({ ...f, arsipId: 'arsip-1', fileAttachmentId: 'lampiran-1' }))}>Isi formulir</button>
            <button onClick={onSubmit}>Registrasikan</button>
            <output>{menyimpan ? 'menyimpan' : 'siap'}</output>
        </div>
    ) : null,
}))
vi.mock('./ArsipElektronikDetail', () => ({
    default: ({ open, onVerify, menyimpan }) => open ? (
        <div>
            <button onClick={() => onVerify('verified')}>Setujui dokumen</button>
            <button onClick={() => onVerify('rejected')}>Tolak dokumen</button>
            <output>{menyimpan ? 'menyimpan' : 'siap'}</output>
        </div>
    ) : null,
}))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAll.mockResolvedValue({ data: [{ id: 'el-1', registrationCode: 'REG-1' }], totalPages: 1, total: 1 })
    mocks.getStats.mockResolvedValue({})
    mocks.getPending.mockResolvedValue({ data: [] })
})
afterEach(cleanup)

describe('aksi arsip elektronik dikirim satu kali', () => {
    it('mengabaikan klik Verifikasi atau Tolak berikutnya selama permintaan pertama berjalan', async () => {
        let selesaikan
        mocks.verify.mockImplementation(() => new Promise((resolve) => { selesaikan = resolve }))
        render(<ArsipElektronik />)
        fireEvent.click(await screen.findByRole('button', { name: 'Buka REG-1' }))
        fireEvent.click(screen.getByRole('button', { name: 'Setujui dokumen' }))
        fireEvent.click(screen.getByRole('button', { name: 'Setujui dokumen' }))
        fireEvent.click(screen.getByRole('button', { name: 'Tolak dokumen' }))

        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('menyimpan'))
        expect(mocks.verify).toHaveBeenCalledTimes(1)
        expect(mocks.verify).toHaveBeenCalledWith('el-1', 'verified', '')

        selesaikan({})
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: 'Dokumen diverifikasi' }))
        expect(mocks.verify).toHaveBeenCalledTimes(1)
    })

    it('mengabaikan klik Registrasikan kedua selama permintaan pertama berjalan', async () => {
        let selesaikan
        mocks.create.mockImplementation(() => new Promise((resolve) => { selesaikan = resolve }))
        render(<ArsipElektronik />)
        fireEvent.click(await screen.findByRole('button', { name: /Tambah Metadata/ }))
        fireEvent.click(screen.getByRole('button', { name: 'Isi formulir' }))
        const daftar = screen.getByRole('button', { name: 'Registrasikan' })
        fireEvent.click(daftar)
        fireEvent.click(daftar)

        await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1))
        selesaikan({})
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledTimes(1))
        expect(mocks.create).toHaveBeenCalledTimes(1)
    })
})
