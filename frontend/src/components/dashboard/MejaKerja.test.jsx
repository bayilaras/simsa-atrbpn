import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { MejaKerja } from './MejaKerja'

const svc = vi.hoisted(() => ({ ringkasanPerluDilengkapi: vi.fn() }))
vi.mock('@/services/rangkaian.service', () => ({ default: svc, rangkaianService: svc }))

const RINGKASAN = {
    total: 12,
    perKategori: {
        sm_belum_ditindaklanjuti: 3, disposisi_terbuka: 2, tindak_lanjut_tertahan: 1,
        sk_tanpa_nd_penjelas: 1, sk_tanpa_asal: 1,
        siap_diberkaskan: 2, arsip_tanpa_lokasi: 2, berkas_tanpa_arsip: 0,
    },
}
const tampil = props => render(<MemoryRouter><MejaKerja aktif peran="admin_unit" {...props} /></MemoryRouter>)

beforeEach(() => { svc.ringkasanPerluDilengkapi.mockReset() })
afterEach(cleanup)

describe('MejaKerja', () => {
    it('mengelompokkan pekerjaan ke tiga ember dengan jumlah dan tautan per kategori', async () => {
        svc.ringkasanPerluDilengkapi.mockResolvedValue(RINGKASAN)
        tampil()
        const meja = await screen.findByRole('region', { name: 'Meja Kerja' })
        const ember = kunci => meja.querySelector(`[data-ember="${kunci}"]`)

        expect(within(ember('perlu_tindakan')).getByText('Perlu Tindakan Saya')).toBeInTheDocument()
        expect(within(ember('perlu_tindakan')).getByLabelText('6 butir')).toBeInTheDocument()
        expect(within(ember('menunggu_pihak_lain')).getByLabelText('2 butir')).toBeInTheDocument()
        expect(within(ember('siap_diarsipkan')).getByLabelText('4 butir')).toBeInTheDocument()

        expect(within(ember('siap_diarsipkan')).getByRole('link', { name: /Siap diarsipkan/ }))
            .toHaveAttribute('href', '/surat/lacak?tab=perlu-dilengkapi&kategori=siap_diberkaskan')
        expect(within(ember('siap_diarsipkan')).getByRole('link', { name: /Berkas tanpa Lokasi Simpan/ }))
            .toHaveAttribute('href', '/surat/lacak?tab=perlu-dilengkapi&kategori=arsip_tanpa_lokasi')
        // Berkas lama tidak dihitung di ringkasan bawaan; tautannya membuka daftar data lama.
        expect(within(ember('siap_diarsipkan')).getByRole('link', { name: /Berkas lama tanpa arsip/ }))
            .toHaveAttribute('href', '/surat/lacak?tab=perlu-dilengkapi&kategori=berkas_tanpa_arsip&dataLama=1')
        expect(within(ember('siap_diarsipkan')).getByRole('link', { name: /Verifikasi Tanggal Mulai Hitung Retensi/ }))
            .toHaveAttribute('href', '/retention-governance')
    })

    it('tidak memuat apa pun untuk peran baca-saja dan tidak tampil bila ringkasan gagal dimuat', async () => {
        const { unmount } = tampil({ aktif: false })
        expect(svc.ringkasanPerluDilengkapi).not.toHaveBeenCalled()
        expect(screen.queryByRole('region', { name: 'Meja Kerja' })).toBeNull()
        unmount()

        svc.ringkasanPerluDilengkapi.mockRejectedValue(new Error('gagal'))
        tampil()
        await waitFor(() => expect(svc.ringkasanPerluDilengkapi).toHaveBeenCalledTimes(1))
        expect(screen.queryByRole('region', { name: 'Meja Kerja' })).toBeNull()
    })
})
