import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { Mail } from 'lucide-react'
import { IndikatorGulir, KepalaBagian } from './KerangkaFormulirSurat'
import { bagianTergulir } from '@/lib/bagian-tergulir'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function aturGulir({ scrollTop, scrollHeight, clientHeight }) {
    const elemen = document.documentElement
    Object.defineProperty(elemen, 'scrollTop', { configurable: true, value: scrollTop })
    Object.defineProperty(elemen, 'scrollHeight', { configurable: true, value: scrollHeight })
    Object.defineProperty(elemen, 'clientHeight', { configurable: true, value: clientHeight })
}

describe('bagianTergulir', () => {
    it('menghitung bagian halaman yang sudah digulir', () => {
        expect(bagianTergulir({ scrollTop: 250, scrollHeight: 1500, clientHeight: 500 })).toBe(0.25)
        expect(bagianTergulir({ scrollTop: 1000, scrollHeight: 1500, clientHeight: 500 })).toBe(1)
    })

    it('halaman yang tidak dapat digulir menghasilkan 0, bukan NaN', () => {
        expect(bagianTergulir({ scrollTop: 0, scrollHeight: 500, clientHeight: 500 })).toBe(0)
        expect(bagianTergulir({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })).toBe(0)
    })

    it('tidak pernah keluar dari rentang 0 sampai 1', () => {
        expect(bagianTergulir({ scrollTop: 2000, scrollHeight: 1500, clientHeight: 500 })).toBe(1)
        expect(bagianTergulir({ scrollTop: -50, scrollHeight: 1500, clientHeight: 500 })).toBe(0)
    })
})

describe('IndikatorGulir', () => {
    it('mengikuti gulir halaman tanpa merender ulang komponen induknya', () => {
        const renderInduk = vi.fn()
        function Induk() {
            renderInduk()
            return <div><IndikatorGulir warna="emerald" /><p>Isi formulir</p></div>
        }
        const view = render(<Induk />)
        const bilah = view.container.querySelector('[data-indikator-gulir]')
        expect(bilah).toHaveStyle({ width: '0%' })
        expect(bilah).toHaveClass('bg-emerald-600')
        const renderAwal = renderInduk.mock.calls.length

        aturGulir({ scrollTop: 300, scrollHeight: 1100, clientHeight: 500 })
        act(() => { window.dispatchEvent(new Event('scroll')) })

        expect(bilah).toHaveStyle({ width: '50%' })
        expect(renderInduk.mock.calls.length).toBe(renderAwal)
    })

    it('melepas pendengar gulir saat dilepas', () => {
        const lepas = vi.spyOn(window, 'removeEventListener')
        const view = render(<IndikatorGulir />)
        view.unmount()
        expect(lepas).toHaveBeenCalledWith('scroll', expect.any(Function))
    })
})

describe('KepalaBagian', () => {
    it('menampilkan judul, langkah, dan keterangan', () => {
        render(<KepalaBagian icon={Mail} title="Identitas Surat" step={2} description="Nomor dan tanggal" />)
        expect(screen.getByRole('heading', { name: 'Identitas Surat' })).toBeInTheDocument()
        expect(screen.getByText('Langkah 2')).toBeInTheDocument()
        expect(screen.getByText('Nomor dan tanggal')).toBeInTheDocument()
    })

    it('tetap elemen yang sama saat induknya dirender ulang', () => {
        function Induk() {
            const [hitung, setHitung] = useState(0)
            return (
                <div>
                    <button type="button" onClick={() => setHitung(hitung + 1)}>Render ulang {hitung}</button>
                    <KepalaBagian icon={Mail} title="Identitas Surat" />
                </div>
            )
        }
        render(<Induk />)
        const sebelum = screen.getByRole('heading', { name: 'Identitas Surat' })
        act(() => { screen.getByRole('button').click() })
        expect(screen.getByRole('heading', { name: 'Identitas Surat' })).toBe(sebelum)
    })
})
