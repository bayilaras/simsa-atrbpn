import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import SuratMasuk from './SuratMasuk'
import SuratKeluar from './SuratKeluar'

// Super Admin memilih unit lewat pemilih unit kerja di daftar surat. Bila
// daftar unit gagal dimuat, halaman harus mengatakannya, bukan tampil tanpa pemilih.

const mocks = vi.hoisted(() => ({ units: vi.fn(), toast: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({
    user: { id: 'super-1', role: 'super_admin', unitKerjaId: null }, canWrite: () => true,
}) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({
    mode: 'full', capabilities: { metadata: true, files: false, fileUploads: false, externalIntegrations: false },
}) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/settings.service', () => ({ default: { getAllUnitKerja: mocks.units } }))
const kosong = { success: true, data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }
vi.mock('@/services/surat-masuk.service', () => ({ default: {
    getAll: vi.fn(async () => kosong), getStats: vi.fn(async () => ({ total: 0 })),
} }))
vi.mock('@/services/surat-keluar.service', () => ({ default: {
    getAll: vi.fn(async () => kosong), getStats: vi.fn(async () => ({ total: 0 })),
} }))
vi.mock('@/services/approval.service', () => ({ default: { getPending: async () => [] }, approvalService: { getPending: async () => [] } }))
vi.mock('@/components/ArchiveDialog', () => ({ ArchiveDialog: () => null }))
vi.mock('@/components/DistributeDialog', () => ({ DistributeDialog: () => null }))
vi.mock('@/components/ExportButton', () => ({ ExportButton: () => null }))
vi.mock('@/components/ImportFromGDrive', () => ({ default: () => null }))
vi.mock('@/components/ImportCsvDialog', () => ({ default: () => null }))
vi.mock('@/components/ImportFileDialog', () => ({ default: () => null }))

const PESAN = 'Daftar unit kerja gagal dimuat, pemilih unit belum tersedia.'

beforeEach(() => {
    mocks.units.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe.each([
    ['Surat Masuk', SuratMasuk],
    ['Surat Keluar', SuratKeluar],
])('pemilih unit kerja di daftar %s', (_nama, Halaman) => {
    it('daftar unit yang gagal dimuat diberitahukan, dan Coba lagi memunculkan pemilihnya', async () => {
        mocks.units
            .mockRejectedValueOnce(new Error('Tidak dapat terhubung ke server.'))
            .mockResolvedValue([{ id: 'unit-a', name: 'Unit A' }])
        render(<MemoryRouter><Halaman /></MemoryRouter>)

        expect(await screen.findByText(PESAN)).toBeInTheDocument()
        expect(screen.queryByRole('combobox', { name: /Unit kerja/ })).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))

        expect(await screen.findByRole('combobox', { name: /Unit kerja/ })).toBeInTheDocument()
        expect(screen.queryByText(PESAN)).toBeNull()
    })
})
