import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from './pagination'

afterEach(cleanup)

describe('kontrol pagination', () => {
    it('tanpa href berupa tombol yang terjangkau papan ketik dan dapat dinonaktifkan', () => {
        const mundur = vi.fn()
        const maju = vi.fn()
        render(
            <Pagination><PaginationContent>
                <PaginationItem><PaginationPrevious onClick={mundur} disabled /></PaginationItem>
                <PaginationItem><PaginationNext onClick={maju} /></PaginationItem>
            </PaginationContent></Pagination>,
        )
        const sebelumnya = screen.getByRole('button', { name: 'Ke halaman sebelumnya' })
        const berikutnya = screen.getByRole('button', { name: 'Ke halaman berikutnya' })
        expect(sebelumnya).toBeDisabled()
        expect(sebelumnya).toHaveAttribute('type', 'button')
        expect(berikutnya).toBeEnabled()

        // Elemen <a> tanpa href tidak dapat difokus; tombol dapat.
        berikutnya.focus()
        expect(berikutnya).toHaveFocus()
        fireEvent.click(berikutnya)
        fireEvent.click(sebelumnya)
        expect(maju).toHaveBeenCalledTimes(1)
        expect(mundur).not.toHaveBeenCalled()
    })

    it('dengan href tetap berupa tautan', () => {
        render(<PaginationLink href="/arsip?halaman=2" isActive>2</PaginationLink>)
        const tautan = screen.getByRole('link', { name: '2' })
        expect(tautan).toHaveAttribute('href', '/arsip?halaman=2')
        expect(tautan).toHaveAttribute('aria-current', 'page')
        expect(tautan).not.toHaveAttribute('type')
    })
})
