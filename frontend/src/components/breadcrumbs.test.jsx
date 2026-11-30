import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { Breadcrumbs } from './breadcrumbs'
import { NAMA_HALAMAN } from '@/lib/nama-halaman'

afterEach(cleanup)
function Location() { return <output data-testid="location">{useLocation().pathname}</output> }
function mount(path) { render(<MemoryRouter initialEntries={[path]}><Breadcrumbs /><Location /></MemoryRouter>) }

describe('judul tab', () => {
    it.each([
        ['/surat/masuk', 'Surat \u203a Surat Masuk \u00b7 '],
        ['/surat/masuk/tambah', 'Surat \u203a Surat Masuk \u203a Tambah \u00b7 '],
        ['/arsip/detail/11111111-1111-4111-8111-111111111111', 'Arsip Aktif \u203a Detail \u00b7 '],
        ['/storage-locations', 'Lokasi Simpan \u00b7 '],
        ['/users', 'Manajemen Pengguna \u00b7 '],
        ['/', 'Dashboard \u00b7 '],
    ])('mengikuti halaman %s', (path, awalan) => {
        mount(path)
        expect(document.title.startsWith(awalan)).toBe(true)
        expect(document.title.length).toBeGreaterThan(awalan.length)
    })

    it('kembali ke nama aplikasi saat kerangka halaman dilepas', () => {
        mount('/surat/masuk')
        const judulHalaman = document.title
        cleanup()
        expect(document.title).not.toBe(judulHalaman)
        expect(judulHalaman.endsWith(document.title)).toBe(true)
    })
})

describe('breadcrumb destinations', () => {
    it.each(['masuk', 'keluar'])('keeps Surat as a grouping label and navigates to the real %s list', kind => {
        mount(`/surat/${kind}/tambah`)
        expect(screen.getByText('Surat')).toBeVisible()
        expect(screen.queryByRole('link', { name: 'Surat', exact: true })).not.toBeInTheDocument()
        const name = kind === 'masuk' ? 'Surat Masuk' : 'Surat Keluar'
        fireEvent.click(screen.getByRole('link', { name, exact: true }))
        expect(screen.getByTestId('location')).toHaveTextContent(`/surat/${kind}`)
        expect(screen.queryByRole('link', { name, exact: true })).not.toBeInTheDocument()
    })

    it.each([
        ['/master/klasifikasi', 'Master Data'],
        ['/integrations/srikandi', 'Integrasi'],
        ['/surat/masuk/edit/11111111-1111-4111-8111-111111111111', 'Edit'],
        ['/surat/keluar/edit/11111111-1111-4111-8111-111111111111', 'Edit'],
        ['/arsip/detail/11111111-1111-4111-8111-111111111111', 'Detail'],
    ])('does not offer a broken intermediate link on %s', (path, label) => {
        mount(path)
        expect(screen.getAllByText(label).length).toBeGreaterThan(0)
        expect(screen.queryByRole('link', { name: label, exact: true })).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/')
    })

    it.each([
        ['/not-found', 'Halaman tidak tersedia'],
        ['/monitoring-operasional', 'Monitoring Operasional'],
        ['/layanan-arsip/create', 'Buat Baru'],
        ['/arsip-elektronik', 'Arsip Elektronik'],
        ['/arsip-terjaga', 'Arsip Terjaga'],
        ['/arsip-vital', 'Arsip Vital'],
        ['/tunjuk-silang', 'Tunjuk Silang'],
    ])('menamai %s dengan label Indonesia, bukan potongan alamatnya', (path, label) => {
        mount(path)
        const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
        expect(trail.getByText(label)).toHaveAttribute('aria-current', 'page')
        expect(trail.queryByText(/Not found|Create|operasional$|elektronik$|terjaga$|vital$|silang$/)).not.toBeInTheDocument()
    })

    it.each([
        ['/arsip/detail/11111111-1111-4111-8111-111111111111', 'Detail', ['Arsip Aktif', 'Detail']],
        ['/surat/masuk/edit/11111111-1111-4111-8111-111111111111', 'Edit', ['Surat', 'Surat Masuk', 'Edit']],
        ['/surat/keluar/11111111-1111-4111-8111-111111111111', 'Detail', ['Surat', 'Surat Keluar', 'Detail']],
    ])('tidak mengulang nama halaman untuk id pada %s', (path, label, urutan) => {
        mount(path)
        const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
        expect(trail.getAllByText(label)).toHaveLength(1)
        expect(trail.getByText(label)).toHaveAttribute('aria-current', 'page')
        expect(trail.getAllByText(/^(Surat|Surat Masuk|Surat Keluar|Arsip Aktif|Detail|Edit)$/).map(el => el.textContent)).toEqual(urutan)
    })

    it.each([
        ['/storage-locations', 'Lokasi Simpan'],
        ['/archive-lending', 'Peminjaman'],
        ['/record-access-grants', 'Persetujuan Akses Arsip'],
        ['/arsip/masuk', 'Arsip Surat Masuk'],
        ['/arsip/keluar', 'Arsip Surat Keluar'],
        ['/integrations/srikandi', 'Integrasi SRIKANDI'],
    ])('memakai nama menu samping untuk %s', (path, label) => {
        mount(path)
        const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
        expect(trail.getByText(label)).toHaveAttribute('aria-current', 'page')
        expect(label).toBe(NAMA_HALAMAN[path])
    })

    it('Arsip Aktif menaut ke daftar arsip dari halaman tabnya', () => {
        mount('/arsip/masuk')
        expect(screen.getByRole('link', { name: 'Arsip Aktif' })).toHaveAttribute('href', '/arsip')
    })

    it('menamai halaman Lacak Surat tanpa tautan perantara yang rusak', () => {
        mount('/surat/lacak')
        expect(screen.getByText('Lacak Surat')).toBeVisible()
        expect(screen.queryByRole('link', { name: 'Surat', exact: true })).not.toBeInTheDocument()
    })
})
