import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Card, CardHeader, CardTitle } from './card'

// Judul kartu harus terbaca sebagai heading agar halaman punya struktur di bawah h1.

afterEach(cleanup)

describe('CardTitle', () => {
    it('bawaannya heading tingkat 2', () => {
        render(<Card><CardHeader><CardTitle>Ringkasan Arsip</CardTitle></CardHeader></Card>)
        const judul = screen.getByRole('heading', { level: 2, name: 'Ringkasan Arsip' })
        expect(judul).toHaveAttribute('data-slot', 'card-title')
    })

    it('tingkat heading dapat diatur dengan prop as', () => {
        render(<CardTitle as="h3" className="text-base">Rincian</CardTitle>)
        const judul = screen.getByRole('heading', { level: 3, name: 'Rincian' })
        expect(judul).toHaveClass('text-base')
    })
})
