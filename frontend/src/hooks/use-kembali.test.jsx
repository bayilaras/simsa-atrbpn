import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { useKembali } from './use-kembali'
import { SuratTidakTermuat } from '@/pages/SuratTidakTermuat'
import { PerluPersetujuanAkses } from '@/components/PerluPersetujuanAkses'

afterEach(() => {
    cleanup()
    window.history.replaceState(null, '', '/')
})

function Lokasi() {
    return <output data-testid="lokasi">{useLocation().pathname}</output>
}

function TombolKembali() {
    const kembali = useKembali('/surat/masuk')
    return <button type="button" onClick={kembali}>Kembali</button>
}

function pasang(awal, halamanDetail = <TombolKembali />) {
    render(
        <MemoryRouter initialEntries={awal} initialIndex={awal.length - 1}>
            <Routes>
                <Route path="/" element={<Link to="/surat/masuk/sm-1">Buka detail</Link>} />
                <Route path="/surat/masuk" element={<h1>Daftar surat masuk</h1>} />
                <Route path="/surat/keluar" element={<h1>Daftar surat keluar</h1>} />
                <Route path="/surat/masuk/:id" element={halamanDetail} />
                <Route path="/arsip" element={<h1>Daftar arsip</h1>} />
                <Route path="/arsip/detail/:id" element={halamanDetail} />
            </Routes>
            <Lokasi />
        </MemoryRouter>,
    )
}

describe('useKembali', () => {
    it('halaman detail yang dibuka langsung kembali ke daftarnya', () => {
        pasang(['/surat/masuk/sm-1'])
        fireEvent.click(screen.getByRole('button', { name: 'Kembali' }))
        expect(screen.getByTestId('lokasi')).toHaveTextContent('/surat/masuk')
        expect(screen.getByRole('heading', { name: 'Daftar surat masuk' })).toBeInTheDocument()
    })

    it('halaman detail yang dibuka dari dalam aplikasi kembali ke halaman sebelumnya', () => {
        pasang(['/'])
        fireEvent.click(screen.getByRole('link', { name: 'Buka detail' }))
        expect(screen.getByTestId('lokasi')).toHaveTextContent('/surat/masuk/sm-1')
        fireEvent.click(screen.getByRole('button', { name: 'Kembali' }))
        expect(screen.getByTestId('lokasi')).toHaveTextContent(/^\/$/)
    })

    it('mengikuti urutan riwayat router peramban bila tersedia', () => {
        // Halaman pertama tab ini, meski kuncinya bukan "default" (mis. setelah replace).
        window.history.replaceState({ idx: 0, key: 'abc' }, '', '/surat/masuk/sm-1')
        pasang(['/', '/surat/masuk/sm-1'])
        fireEvent.click(screen.getByRole('button', { name: 'Kembali' }))
        expect(screen.getByRole('heading', { name: 'Daftar surat masuk' })).toBeInTheDocument()
    })

    it('kembali ke halaman sebelumnya bila router peramban mencatat entri sebelumnya', async () => {
        window.history.replaceState({ idx: 1, key: 'abc' }, '', '/surat/masuk/sm-1')
        pasang(['/', '/surat/masuk/sm-1'])
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kembali' })) })
        expect(screen.getByTestId('lokasi')).toHaveTextContent(/^\/$/)
    })
})

describe('tombol Kembali pada halaman detail yang dibuka langsung', () => {
    it('surat yang tidak termuat kembali ke daftar suratnya', () => {
        pasang(['/surat/masuk/sm-1'], <SuratTidakTermuat galat={{ status: 404 }} daftarPath="/surat/keluar" onCobaLagi={() => {}} />)
        fireEvent.click(screen.getByRole('button', { name: 'Kembali' }))
        expect(screen.getByRole('heading', { name: 'Daftar surat keluar' })).toBeInTheDocument()
    })

    it('rekaman yang perlu persetujuan akses kembali ke daftarnya', () => {
        const rekaman = { entityType: 'arsip', entityId: 'a-1', klasifikasi: 'rahasia', nomor: 'A-1', perihal: 'Uji' }
        pasang(['/arsip/detail/a-1'], <PerluPersetujuanAkses rekaman={rekaman} daftarPath="/arsip" daftarLabel="Kembali ke Daftar Arsip" />)
        fireEvent.click(screen.getByRole('button', { name: 'Kembali' }))
        expect(screen.getByRole('heading', { name: 'Daftar arsip' })).toBeInTheDocument()
    })
})
