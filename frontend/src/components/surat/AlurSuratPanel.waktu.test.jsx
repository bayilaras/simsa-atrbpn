import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getBySurat: vi.fn() }))
vi.mock('@/services/rangkaian.service', () => ({ default: { getBySurat: mocks.getBySurat } }))
vi.mock('./KoreksiBerkasSection', () => ({ default: () => null }))
vi.mock('./AlurSuratActions', () => ({
    AlurSuratActions: () => null, AjukanAksesButton: () => null, BatalRelasiButton: () => null, TutupDisposisiButton: () => null,
}))

import { AlurSuratPanel } from './AlurSuratPanel'

const baris = (id, unit, lain) => ({
    id, targetUnit: { nama: unit }, status: 'sent', batasWaktu: null, penanggungJawab: false, ditutupPengawas: false,
    instruction: null, catatanPenyelesaian: null, rejectionReason: null, penyelesaianAnggotaId: null, masked: false, ...lain,
})

const rangkaian = (disposisi) => ({
    rangkaian: { id: 'rs-1', kode: 'RS-2026-000001', judul: 'Rangkaian Uji', status: 'aktif', unitPencatat: { nama: 'Sekretariat Ditjen' }, unitPengolah: null, diberkaskanAt: null },
    peserta: [], anggota: [], relasi: [], rangkaianTerkait: [], truncated: false, disposisi,
})

const barisUnit = async (unit) => (await screen.findByText(unit)).closest('tr')

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

it('menampilkan waktu kirim, waktu diterima, dan selisihnya per unit', async () => {
    mocks.getBySurat.mockResolvedValue(rangkaian([
        baris('d1', 'Dit. BPPT', { status: 'received', sentAt: '2026-11-24T02:05:00.000Z', receivedAt: '2026-11-24T04:15:00.000Z' }),
    ]))
    render(<AlurSuratPanel jenis="surat_masuk" suratId="sm-1" />)

    const tr = await barisUnit('Dit. BPPT')
    expect(within(tr).getByText(/^Dikirim \d{2} Nov 2026, \d{2}:\d{2}$/)).toBeInTheDocument()
    expect(tr).toHaveTextContent(/Diterima \d{2} Nov 2026, \d{2}:\d{2} \(setelah 2 jam 10 menit\)/)
})

it('disposisi yang belum diterima hanya menampilkan waktu kirim', async () => {
    mocks.getBySurat.mockResolvedValue(rangkaian([
        baris('d2', 'Dit. PTEP', { sentAt: '2026-11-24T02:05:00.000Z', receivedAt: null }),
    ]))
    render(<AlurSuratPanel jenis="surat_masuk" suratId="sm-1" />)

    const sel = within(await barisUnit('Dit. PTEP'))
    expect(sel.getByText(/^Dikirim /)).toBeInTheDocument()
    expect(sel.queryByText(/Diterima \d/)).not.toBeInTheDocument()
    expect(sel.queryByText(/setelah/)).not.toBeInTheDocument()
})

it('jawaban lama tanpa waktu kirim tetap tampil seperti semula', async () => {
    mocks.getBySurat.mockResolvedValue(rangkaian([baris('d3', 'Dit. KTPP', {})]))
    render(<AlurSuratPanel jenis="surat_masuk" suratId="sm-1" />)

    const sel = within(await barisUnit('Dit. KTPP'))
    expect(sel.getByText('Terkirim')).toBeInTheDocument()
    expect(sel.queryByText(/Dikirim/)).not.toBeInTheDocument()
})
