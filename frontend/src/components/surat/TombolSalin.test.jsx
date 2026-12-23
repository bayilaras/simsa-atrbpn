import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TombolSalin } from './TombolSalin'

const mocks = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))

function pasangPapanKlip(writeText) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined })
}

describe('TombolSalin', () => {
    beforeEach(() => vi.clearAllMocks())
    afterEach(() => {
        cleanup()
        vi.useRealTimers()
        pasangPapanKlip(null)
        delete document.execCommand
    })

    it('menyalin nilai tanpa spasi tepi dan mengumumkannya', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        pasangPapanKlip(writeText)
        render(<TombolSalin nilai="  12/SM/2026  " label="nomor surat" />)

        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salin nomor surat' })) })

        expect(writeText).toHaveBeenCalledWith('12/SM/2026')
        expect(screen.getByRole('status')).toHaveTextContent('nomor surat disalin')
        expect(mocks.toast).not.toHaveBeenCalled()
    })

    it('tanda "disalin" hilang lagi setelah dua detik', async () => {
        vi.useFakeTimers()
        pasangPapanKlip(vi.fn().mockResolvedValue(undefined))
        render(<TombolSalin nilai="12/SM/2026" label="nomor surat" />)

        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salin nomor surat' })) })
        expect(screen.getByRole('status')).toHaveTextContent('nomor surat disalin')

        act(() => { vi.advanceTimersByTime(2000) })
        expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('memberi tahu bila peramban menolak papan klip', async () => {
        pasangPapanKlip(vi.fn().mockRejectedValue(new Error('NotAllowedError')))
        render(<TombolSalin nilai="12/SM/2026" label="nomor surat" />)

        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salin nomor surat' })) })

        expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Tidak dapat menyalin', variant: 'destructive' }))
        expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })

    it('memberi tahu bila papan klip tidak tersedia (halaman tanpa HTTPS)', async () => {
        pasangPapanKlip(null)
        render(<TombolSalin nilai="12/SM/2026" label="nomor surat" />)

        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salin nomor surat' })) })

        expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Tidak dapat menyalin' }))
    })

    it('memakai cara cadangan bila papan klip ditolak, lalu mengembalikan fokus ke tombol', async () => {
        pasangPapanKlip(vi.fn().mockRejectedValue(new Error('NotAllowedError')))
        const disalin = []
        document.execCommand = vi.fn(() => { disalin.push(document.activeElement.value); return true })
        render(<TombolSalin nilai="12/SM/2026" label="nomor surat" />)
        const tombol = screen.getByRole('button', { name: 'Salin nomor surat' })
        tombol.focus()

        await act(async () => { fireEvent.click(tombol) })

        expect(document.execCommand).toHaveBeenCalledWith('copy')
        expect(disalin).toEqual(['12/SM/2026'])
        expect(screen.getByRole('status')).toHaveTextContent('nomor surat disalin')
        expect(mocks.toast).not.toHaveBeenCalled()
        expect(tombol).toHaveFocus()
        expect(document.querySelector('textarea')).toBeNull()
    })

    it('tidak tampil bila nilainya kosong', () => {
        const { container } = render(<TombolSalin nilai="   " label="nomor surat" />)
        expect(container).toBeEmptyDOMElement()
    })
})
