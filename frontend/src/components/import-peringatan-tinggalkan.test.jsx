import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ImportCsvDialog from './ImportCsvDialog'
import ImportFileDialog from './ImportFileDialog'
import { adaPerubahanBelumDisimpan } from '@/lib/perubahan-belum-disimpan'

// A11: menutup atau memuat ulang tab di tengah impor menghentikannya, jadi
// peramban diminta menanyakan konfirmasi selama impor berjalan.
const mocks = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { post: mocks.post } }))

const tinggalkan = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
}
const tertunda = () => {
    let selesai
    const janji = new Promise((resolve) => { selesai = resolve })
    return { janji, selesai }
}

beforeEach(() => mocks.post.mockReset())
afterEach(cleanup)

describe('peringatan meninggalkan halaman selama impor', () => {
    it('Impor CSV: hanya memperingatkan selama impor berjalan', async () => {
        const csvPreview = { success: true, dryRun: true, valid: 1, imported: 0, skipped: 0, duplicates: 0, errors: [], rows: [
            { row: 2, status: 'valid', sourceDate: '2026-09-11', normalizedDate: '2026-09-11' },
        ] }
        const impor = tertunda()
        mocks.post.mockResolvedValueOnce({ data: csvPreview }).mockReturnValueOnce(impor.janji)
        render(<ImportCsvDialog type="surat-masuk" unitKerjaId="unit-a" onImportComplete={vi.fn()} />)
        fireEvent.click(screen.getByRole('button', { name: 'Impor CSV' }))
        fireEvent.change(await screen.findByLabelText('Berkas CSV'), {
            target: { files: [new File(['Nomor Surat\nSM-1'], 'sumber.csv', { type: 'text/csv' })] },
        })
        fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Impor data valid' })).toBeEnabled())
        await waitFor(() => expect(tinggalkan()).toBe(false))

        fireEvent.click(screen.getByRole('button', { name: 'Impor data valid' }))
        await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2))
        expect(tinggalkan()).toBe(true)
        expect(adaPerubahanBelumDisimpan()).toBe(true)

        await act(async () => { impor.selesai({ data: { ...csvPreview, dryRun: false, imported: 1, rows: [] } }) })
        await waitFor(() => expect(tinggalkan()).toBe(false))
        expect(adaPerubahanBelumDisimpan()).toBe(false)
    })

    it('Impor CSV/XLSX: memperingatkan selama berkas diproses', async () => {
        const proses = tertunda()
        mocks.post.mockReturnValueOnce(proses.janji)
        render(<ImportFileDialog type="surat-keluar" unitKerjaId="unit-a" onImportComplete={vi.fn()} />)
        fireEvent.click(screen.getByRole('button', { name: 'Impor CSV/XLSX' }))
        fireEvent.change(await screen.findByLabelText('Berkas CSV atau XLSX'), {
            target: { files: [new File(['Nomor Surat;Hal'], 'register.csv', { type: 'text/csv' })] },
        })
        expect(tinggalkan()).toBe(false)
        fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))
        await waitFor(() => expect(tinggalkan()).toBe(true))

        await act(async () => { proses.selesai({}) })
        await waitFor(() => expect(tinggalkan()).toBe(false))
    })
})
