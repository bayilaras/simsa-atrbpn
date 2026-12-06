import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { BilahSimpanSurat } from '@/components/surat/BilahSimpanSurat'

const mocks = vi.hoisted(() => ({ getById: vi.fn(), toast: vi.fn(), canWrite: vi.fn(() => true) }))
vi.mock('@/hooks/use-nama-unit-kerja', () => ({ useNamaUnitKerja: () => '' }))
vi.mock('@/components/tunjuk-silang/KartuTunjukSilang', () => ({ KartuTunjukSilang: () => null }))
vi.mock('@/services/surat-masuk.service', () => ({ default: { getById: mocks.getById, archive: vi.fn() } }))
vi.mock('@/services/distribution.service', () => ({ default: { receive: vi.fn(), getById: vi.fn(), getKandidatPenyelesaian: vi.fn(), process: vi.fn() } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ canWrite: mocks.canWrite, user: { id: 'user-a', role: 'admin_unit', unitKerjaId: 'dir_bppt' } }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { files: false } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/components/ArchiveDialog', () => ({
    ArchiveDialog: ({ open }) => (open ? <div role="dialog" aria-label="Dialog Arsipkan Terbuka">Arsipkan Surat</div> : null),
}))
vi.mock('@/components/DistributeDialog', () => ({ DistributeDialog: () => null }))
vi.mock('@/components/surat-masuk/FilePreviewSection', () => ({ FilePreviewSection: () => null }))
vi.mock('@/components/surat/AlurSuratPanel', () => ({ AlurSuratPanel: () => null }))

import SuratMasukDetail from './SuratMasukDetail'

const surat = {
    id: 'sm-99', nomorSurat: 'SM-99/2026', perihal: 'Surat Uji Simpan & Arsipkan', unitKerjaId: 'dir_bppt',
    dari: 'Kanwil A', tanggalSurat: '2026-12-06', status: 'belum_dibalas', sifatSurat: 'biasa', isArchived: false,
    aksesMelalui: 'owner', aksiDiizinkan: ['arsipkan'],
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.canWrite.mockReturnValue(true)
    mocks.getById.mockResolvedValue(surat)
})
afterEach(cleanup)

describe('Alur 1-langkah Simpan & Arsipkan', () => {
    it('otomatis membuka ArchiveDialog saat detail surat masuk dibuka dengan state bukaArsipkan', async () => {
        render(
            <MemoryRouter initialEntries={[{ pathname: '/surat/masuk/sm-99', state: { bukaArsipkan: true } }]}>
                <Routes>
                    <Route path="/surat/masuk/:id" element={<SuratMasukDetail />} />
                </Routes>
            </MemoryRouter>,
        )

        expect(await screen.findByRole('dialog', { name: 'Dialog Arsipkan Terbuka' })).toBeInTheDocument()
    })

    it('tidak membuka ArchiveDialog bila surat sudah diarsipkan atau pengguna tidak punya hak tulis', async () => {
        mocks.getById.mockResolvedValueOnce({ ...surat, isArchived: true })
        render(
            <MemoryRouter initialEntries={[{ pathname: '/surat/masuk/sm-99', state: { bukaArsipkan: true } }]}>
                <Routes>
                    <Route path="/surat/masuk/:id" element={<SuratMasukDetail />} />
                </Routes>
            </MemoryRouter>,
        )

        await waitFor(() => expect(mocks.getById).toHaveBeenCalledWith('sm-99'))
        expect(screen.queryByRole('dialog', { name: 'Dialog Arsipkan Terbuka' })).toBeNull()
    })

    it('BilahSimpanSurat menampilkan tombol Simpan & Arsipkan hanya saat tambah baru dan memanggil handler', () => {
        const onSimpanDanLanjut = vi.fn()
        const { rerender } = render(
            <BilahSimpanSurat
                statusDraf="siap"
                kemajuanUnggah={null}
                unggahBisaDibatalkan={false}
                onBatalkanUnggah={vi.fn()}
                onBatal={vi.fn()}
                saveLocked={false}
                submitDisabled={false}
                isSubmitting={false}
                success={false}
                isEditMode={false}
                labelSimpanDanLanjut="Simpan & Arsipkan"
                onSimpanDanLanjut={onSimpanDanLanjut}
            />,
        )

        fireEvent.click(screen.getByRole('button', { name: 'Simpan & Arsipkan' }))
        expect(onSimpanDanLanjut).toHaveBeenCalledOnce()

        rerender(
            <BilahSimpanSurat
                statusDraf="siap"
                kemajuanUnggah={null}
                unggahBisaDibatalkan={false}
                onBatalkanUnggah={vi.fn()}
                onBatal={vi.fn()}
                saveLocked={false}
                submitDisabled={false}
                isSubmitting={false}
                success={false}
                isEditMode
                labelSimpanDanLanjut="Simpan & Arsipkan"
                onSimpanDanLanjut={onSimpanDanLanjut}
            />,
        )
        expect(screen.queryByRole('button', { name: 'Simpan & Arsipkan' })).toBeNull()
    })
})
