import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MulaiCepatHarian } from './MulaiCepatHarian'

beforeEach(() => {
    window.localStorage.clear()
})
afterEach(cleanup)

describe('MulaiCepatHarian', () => {
    it('menampilkan 4 kartu harian untuk Admin dan menavigasi saat diklik', () => {
        const onNavigate = vi.fn()
        render(<MulaiCepatHarian isAdmin onNavigate={onNavigate} />)

        expect(screen.getByText('Mulai Cepat — 4 Menu Harian')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: /Surat Masuk/ }))
        expect(onNavigate).toHaveBeenCalledWith('/surat/masuk/tambah')

        fireEvent.click(screen.getByRole('button', { name: /Disposisi/ }))
        expect(onNavigate).toHaveBeenCalledWith('/distribusi')

        fireEvent.click(screen.getByRole('button', { name: /Panduan 5 Menit/ }))
        expect(onNavigate).toHaveBeenCalledWith('/panduan')
    })

    it('menampilkan 4 kartu baca-saja untuk staf dan mendukung sembunyikan/tampilkan kembali', () => {
        const onNavigate = vi.fn()
        const { unmount } = render(<MulaiCepatHarian isAdmin={false} onNavigate={onNavigate} />)

        fireEvent.click(screen.getByRole('button', { name: /Layanan Arsip/ }))
        expect(onNavigate).toHaveBeenCalledWith('/layanan-arsip')

        fireEvent.click(screen.getByRole('button', { name: 'Sembunyikan' }))
        expect(screen.queryByText('Mulai Cepat — 4 Menu Harian')).toBeNull()
        expect(screen.getByRole('button', { name: 'Tampilkan panduan cepat' })).toBeInTheDocument()
        unmount()

        render(<MulaiCepatHarian isAdmin={false} onNavigate={onNavigate} />)
        expect(screen.queryByText('Mulai Cepat — 4 Menu Harian')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Tampilkan panduan cepat' }))
        expect(screen.getByText('Mulai Cepat — 4 Menu Harian')).toBeInTheDocument()
    })
})
