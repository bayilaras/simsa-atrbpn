import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import SuratMasuk from './SuratMasuk'
import SuratKeluar from './SuratKeluar'

const mocks = vi.hoisted(() => ({
    user: { id: 'sa', role: 'super_admin', unitKerjaId: null },
    toast: vi.fn(),
    masuk: { getAll: vi.fn(), getStats: vi.fn() },
    keluar: { getAll: vi.fn(), getStats: vi.fn() },
    units: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, canWrite: () => false }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { fileUploads: false } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/surat-masuk.service', () => ({ default: mocks.masuk, suratMasukService: mocks.masuk }))
vi.mock('@/services/surat-keluar.service', () => ({ default: mocks.keluar, suratKeluarService: mocks.keluar }))
vi.mock('@/services/settings.service', () => ({ default: { getAllUnitKerja: mocks.units } }))
vi.mock('@/components/ExportButton', () => ({ ExportButton: () => null }))
vi.mock('@/components/surat/DaftarSuratTerhapus', () => ({
    DaftarSuratTerhapus: ({ jenis, unitKerjaId }) => <div data-testid="surat-terhapus">{`${jenis}|${unitKerjaId ?? 'semua'}`}</div>,
}))
vi.mock('@/components/ui/select', async () => {
    const { Children } = await import('react')
    return {
        Select: ({ children, value, onValueChange }) => {
            const trigger = Children.toArray(children).find(child => child.props?.id)
            return <select id={trigger?.props.id} value={value} onChange={event => onValueChange(event.target.value)}>{children}</select>
        },
        SelectTrigger: () => null,
        SelectValue: () => null,
        SelectContent: ({ children }) => <>{children}</>,
        SelectItem: ({ children, value }) => <option value={value}>{children}</option>,
    }
})

const baris = {
    id: 'surat-1', unitKerjaId: 'sesditjen', unitKerjaNama: 'Sekretariat Direktorat Jenderal',
    nomorSurat: '001/UJI/2026', perihal: 'Perihal uji daftar', tanggalSurat: '2026-09-11',
    dari: 'Kanwil', kepada: 'Kantah', jenisSurat: 'Surat Dinas', naskahDinas: 'Surat Dinas', status: 'belum_dibalas',
}
const halaman = { success: true, data: [baris], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } }
const daftar = [
    { jenis: 'masuk', Component: SuratMasuk, filter: 'Jenis Surat', param: 'jenisSurat' },
    { jenis: 'keluar', Component: SuratKeluar, filter: 'Naskah Dinas', param: 'naskahDinas' },
]

beforeEach(() => {
    mocks.user = { id: 'sa', role: 'super_admin', unitKerjaId: null }
    for (const service of [mocks.masuk, mocks.keluar]) {
        service.getAll.mockReset().mockResolvedValue(halaman)
        service.getStats.mockReset().mockResolvedValue({ total: 1, belumDibalas: 1, sudahDibalas: 0, diarsipkan: 0 })
    }
    mocks.units.mockReset().mockResolvedValue([
        { id: 'sesditjen', name: 'Sekretariat Direktorat Jenderal', unitType: 'sesditjen' },
        { id: 'dir_bppt', name: 'Direktorat BPPT', unitType: 'direktorat' },
    ])
    mocks.toast.mockClear()
})
afterEach(cleanup)

const tampil = (Component) => render(<MemoryRouter><Component /></MemoryRouter>)

it('daftar surat masuk tidak lagi menampilkan label tanggal terima yang selalu kosong', async () => {
    tampil(SuratMasuk)
    await screen.findByText('Perihal uji daftar')
    expect(screen.queryByText(/\(Trm\)/)).not.toBeInTheDocument()
})

it('daftar surat masuk menampilkan tanggal diterima dan dapat menyaring menurut tanggal itu', async () => {
    mocks.masuk.getAll.mockResolvedValue({ success: true, data: [{ ...baris, tanggalDiterima: '2026-09-25' }], pagination: halaman.pagination })
    const view = tampil(SuratMasuk)
    await screen.findByText('Perihal uji daftar')
    expect(screen.getByText(/^Diterima /)).toBeInTheDocument()
    expect(mocks.masuk.getAll.mock.lastCall[0].acuanTanggal).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    fireEvent.change(view.container.querySelector('#surat-masuk-acuan-tanggal'), { target: { value: 'diterima' } })
    await waitFor(() => expect(mocks.masuk.getAll).toHaveBeenLastCalledWith(expect.objectContaining({ acuanTanggal: 'diterima', page: 1 })))
})

describe.each(daftar)('perihal pada daftar surat $jenis', ({ Component, jenis }) => {
    it('adalah tautan ke halaman detail suratnya', async () => {
        tampil(Component)
        const perihal = await screen.findByRole('link', { name: 'Perihal uji daftar' })
        expect(perihal).toHaveAttribute('href', `/surat/${jenis}/surat-1`)
    })
})

describe.each(daftar)('filter jenis pada daftar surat $jenis', ({ Component, jenis, filter, param }) => {
    it('menawarkan setiap jenis yang dapat disimpan formulir', async () => {
        tampil(Component)
        await screen.findByText('Perihal uji daftar')
        fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
        fireEvent.click(screen.getByRole('combobox', { name: filter }))
        for (const nama of ['Naskah Dinas Lainnya', 'Prosedur Tetap (Protap)', 'Tindak Lanjut Pengaduan',
            'Surat Keputusan Hak Wakaf', 'Permohonan Hak Milik', 'Pembatalan Hak']) {
            expect(await screen.findByRole('option', { name: nama })).toBeInTheDocument()
        }
        fireEvent.click(screen.getByRole('option', { name: 'Permohonan Hak Milik' }))
        await waitFor(() => expect(mocks[jenis].getAll).toHaveBeenLastCalledWith(expect.objectContaining({ [param]: 'Permohonan Hak Milik' })))
    })
})

describe.each(daftar)('urutan daftar surat $jenis', ({ Component, jenis }) => {
    it('menawarkan urutan menurut tanggal surat dan mengirim pilihannya dari halaman pertama', async () => {
        tampil(Component)
        await screen.findByText('Perihal uji daftar')
        expect(mocks[jenis].getAll.mock.lastCall[0].urutan).toBeUndefined()
        const urutan = screen.getByLabelText('Urutkan')
        expect([...urutan.options].map(option => option.textContent)).toEqual([
            'Terakhir dicatat', 'Tanggal surat (terbaru)', 'Tanggal surat (terlama)',
            // Hanya surat masuk yang mencatat tanggal diterima dan punya penanda tindak lanjut.
            ...(jenis === 'masuk' ? ['Tanggal diterima (terbaru)', 'Tanggal diterima (terlama)', 'Paling lama belum diproses'] : []),
        ])
        if (jenis === 'masuk') {
            fireEvent.change(urutan, { target: { value: 'belum_diproses_terlama' } })
            await waitFor(() => expect(mocks[jenis].getAll).toHaveBeenLastCalledWith(expect.objectContaining({ urutan: 'belum_diproses_terlama', page: 1 })))
        }
        fireEvent.change(urutan, { target: { value: 'tanggal_terlama' } })
        await waitFor(() => expect(mocks[jenis].getAll).toHaveBeenLastCalledWith(expect.objectContaining({ urutan: 'tanggal_terlama', page: 1 })))
        fireEvent.change(urutan, { target: { value: 'dicatat_terbaru' } })
        await waitFor(() => expect(mocks[jenis].getAll.mock.lastCall[0].urutan).toBeUndefined())
    })
})

describe.each(daftar)('kolom Unit Kerja pada daftar surat $jenis', ({ Component, jenis }) => {
    it('Super Admin pada Semua Unit Kerja melihat nama unit tiap baris; kolom hilang setelah memilih satu unit', async () => {
        tampil(Component)
        await screen.findByText('Perihal uji daftar')
        expect(screen.getByRole('columnheader', { name: 'Unit Kerja' })).toBeInTheDocument()
        expect(screen.getByText('Sekretariat Direktorat Jenderal', { selector: 'td' })).toBeInTheDocument()
        expect(screen.queryByText('sesditjen', { selector: 'td' })).not.toBeInTheDocument()
        fireEvent.change(await screen.findByLabelText('Unit kerja'), { target: { value: 'sesditjen' } })
        await waitFor(() => expect(mocks[jenis].getAll).toHaveBeenLastCalledWith(expect.objectContaining({ unitKerjaId: 'sesditjen' })))
        await screen.findByText('Perihal uji daftar')
        expect(screen.queryByRole('columnheader', { name: 'Unit Kerja' })).not.toBeInTheDocument()
    })

    it('peran lain hanya melihat unitnya sendiri, tanpa kolom unit', async () => {
        mocks.user = { id: 'admin-ses', role: 'admin_unit', unitKerjaId: 'sesditjen' }
        tampil(Component)
        await screen.findByText('Perihal uji daftar')
        expect(screen.queryByRole('columnheader', { name: 'Unit Kerja' })).not.toBeInTheDocument()
    })
})

describe.each(daftar)('tab Surat Terhapus pada daftar surat $jenis', ({ Component, jenis }) => {
    it('Super Admin dapat beralih ke Surat Terhapus dan kembali ke daftar', async () => {
        tampil(Component)
        await screen.findByText('Perihal uji daftar')
        expect(screen.queryByTestId('surat-terhapus')).not.toBeInTheDocument()
        fireEvent.mouseDown(screen.getByRole('tab', { name: 'Surat Terhapus' }), { button: 0, ctrlKey: false })
        expect(await screen.findByTestId('surat-terhapus')).toHaveTextContent(`${jenis}|semua`)
        fireEvent.mouseDown(screen.getByRole('tab', { name: 'Daftar Surat' }), { button: 0, ctrlKey: false })
        await waitFor(() => expect(screen.queryByTestId('surat-terhapus')).not.toBeInTheDocument())
    })

    it('peran lain tidak melihat tab Surat Terhapus', async () => {
        mocks.user = { id: 'admin-ses', role: 'admin_unit', unitKerjaId: 'sesditjen' }
        tampil(Component)
        await screen.findByText('Perihal uji daftar')
        expect(screen.queryByRole('tab', { name: 'Surat Terhapus' })).not.toBeInTheDocument()
    })
})
