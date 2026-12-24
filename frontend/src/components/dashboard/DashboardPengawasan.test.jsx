import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import DashboardPengawasan from './DashboardPengawasan'

const mocks = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/services/api', () => ({ api: { get: mocks.get }, default: { get: mocks.get } }))
vi.mock('react-chartjs-2', () => {
    const Chart = ({ options }) => <div data-testid="chart" data-animation={String(options.animation)} />
    return { Line: Chart, Bar: Chart }
})
const kinerja = {
    waktuPenyelesaian: {
        disposisiKeSelesai: { rataRataHari: 3, jumlahAlur: 2 },
        selesaiKeDiarsipkan: { rataRataHari: 1.5, jumlahAlur: 4 },
        disposisiKeDiarsipkan: { rataRataHari: null, jumlahAlur: 0 },
    },
    berkasArsip: 4,
    berkasTanpaLokasi: 2,
    verifikasiPemicu: { terverifikasi: 1, menungguVerifikasi: 1, belumDicatat: 2 },
    perUnit: [{ unitKerjaId: 'unit-a', unitKerjaNama: 'Unit Sintetis A', berkasArsip: 4, tanpaLokasi: 2, terverifikasi: 1, menungguVerifikasi: 1, belumDicatat: 2 }],
}
const respond = async path => {
    if (path === '/api/dashboard/kinerja-alur') return { success: true, data: kinerja }
    return path.endsWith('/compliance') ? { verifiedCoveragePercent: 75, verified: 3, totalArchives: 4 } : []
}
beforeEach(() => {
    mocks.get.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('supervision status fidelity', () => {
    it('shows a failed request and retry instead of 100% verified or an empty healthy queue', async () => {
        mocks.get.mockRejectedValue(new Error('offline'))
        render(<MemoryRouter><DashboardPengawasan /></MemoryRouter>)
        expect(await screen.findByRole('alert')).toHaveTextContent('Gagal memuat data pengawasan')
        expect(screen.queryByText('100%')).not.toBeInTheDocument()
        expect(screen.queryByText('Tidak ada masalah kualitas yang terbuka.')).not.toBeInTheDocument()
        mocks.get.mockImplementation(respond)
        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        expect(await screen.findByText('75%')).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        for (const chart of screen.getAllByTestId('chart')) expect(chart).toHaveAttribute('data-animation', 'false')
    })
    it('keeps the last successful data with an explicit stale label when a refresh fails', async () => {
        mocks.get.mockImplementation(respond)
        render(<MemoryRouter><DashboardPengawasan /></MemoryRouter>)
        await screen.findByText('75%')
        mocks.get.mockRejectedValue(new Error('offline'))
        fireEvent.click(screen.getByRole('button', { name: 'Perbarui data pengawasan' }))
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Data terakhir'))
        expect(screen.getByText('75%')).toBeInTheDocument()
        expect(screen.queryByText('Tidak ada masalah kualitas yang terbuka.')).not.toBeInTheDocument()
    })
    it('does not turn a malformed response into an empty healthy queue', async () => {
        mocks.get.mockResolvedValue({})
        render(<MemoryRouter><DashboardPengawasan /></MemoryRouter>)
        expect(await screen.findByRole('alert')).toHaveTextContent('Gagal memuat data pengawasan')
        expect(screen.queryByText('100%')).not.toBeInTheDocument()
        expect(screen.queryByText(/Tidak ada masalah kualitas/)).not.toBeInTheDocument()
    })
    it('supports wrapped responses without inventing missing numeric metrics', async () => {
        mocks.get.mockImplementation(async path => ({ data: path.endsWith('/compliance') ? {} : [] }))
        render(<MemoryRouter><DashboardPengawasan /></MemoryRouter>)
        expect(await screen.findByText('Cakupan Aturan Terverifikasi')).toBeInTheDocument()
        expect(screen.queryByText('100%')).not.toBeInTheDocument()
        expect(screen.queryByText('0 dari 0 arsip')).not.toBeInTheDocument()
    })
    it('shows the flow performance card and refreshes it with the supervision data', async () => {
        mocks.get.mockImplementation(respond)
        render(<MemoryRouter><DashboardPengawasan /></MemoryRouter>)
        expect(await screen.findByRole('heading', { name: 'Kinerja Alur Surat dan Arsip' })).toBeInTheDocument()
        expect(await screen.findByText('3 hari')).toBeInTheDocument()
        expect(screen.getByText('Unit Sintetis A')).toBeInTheDocument()
        const panggilan = () => mocks.get.mock.calls.filter(([path]) => path === '/api/dashboard/kinerja-alur').length
        expect(panggilan()).toBe(1)
        fireEvent.click(screen.getByRole('button', { name: 'Perbarui data pengawasan' }))
        await waitFor(() => expect(panggilan()).toBe(2))
        expect(screen.getByText('3 hari')).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    it('keeps the supervision data visible when only the flow performance summary fails', async () => {
        mocks.get.mockImplementation(async path => {
            if (path === '/api/dashboard/kinerja-alur') throw new Error('offline')
            return respond(path)
        })
        render(<MemoryRouter><DashboardPengawasan /></MemoryRouter>)
        expect(await screen.findByText('75%')).toBeInTheDocument()
        expect(await screen.findByRole('alert')).toHaveTextContent('Gagal memuat ringkasan kinerja alur surat dan arsip.')
        expect(screen.queryByText('Gagal memuat data pengawasan.')).not.toBeInTheDocument()
    })
})
