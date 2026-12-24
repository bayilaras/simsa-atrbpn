import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { CatatanArsipAlur, KartuTahapSurat, StepperTahap } from '../TahapAlurSurat'

const svc = vi.hoisted(() => ({ tandaiSelesai: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/services/rangkaian.service', () => ({ default: svc, rangkaianService: svc }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('../BerkaskanDialog', () => ({
    BerkaskanDialog: ({ rangkaian, onBerhasil }) => <button type="button" onClick={onBerhasil}>Wizard arsip {rangkaian.kode}</button>,
}))

const ALUR = {
    rangkaian: { id: 'r-1', kode: 'RS-2026-000001', status: 'selesai', unitPencatat: { nama: 'Tata Usaha' } },
    anggota: [{ jenis: 'surat_masuk' }], relasi: [], disposisi: [], aksiDiizinkan: ['berkaskan'],
}
const tampil = props => render(<MemoryRouter><KartuTahapSurat {...props} /></MemoryRouter>)

beforeEach(() => { svc.tandaiSelesai.mockReset(); toast.mockReset() })
afterEach(cleanup)

describe('StepperTahap', () => {
    it('menandai tahap saat ini, yang sudah dilalui, dan yang tidak berlaku', () => {
        render(<StepperTahap tahap={4} dilewati={[2]} />)
        const butir = within(screen.getByRole('list', { name: 'Tahap alur surat' })).getAllByRole('listitem')
        expect(butir.map(li => li.dataset.keadaan)).toEqual(['lalu', 'lewati', 'lalu', 'kini', 'nanti', 'nanti'])
        expect(butir[3]).toHaveAttribute('aria-current', 'step')
        expect(butir[3]).toHaveTextContent('Selesai Ditangani')
    })
})

describe('KartuTahapSurat', () => {
    it('surat masuk baru: posisi, satu tombol utama, tombol pendamping, dan daftar periksa', () => {
        const disposisi = vi.fn()
        const tandaiSelesai = vi.fn()
        tampil({
            jenis: 'surat_masuk', namaUnit: 'Tata Usaha', bolehTandaiSelesai: true,
            surat: { statusAlur: 'terdaftar', aksiDiizinkan: ['disposisi'], adaBerkas: false, klasifikasiKode: 'HK.01' },
            aksi: { disposisi, tandai_selesai: tandaiSelesai },
        })
        const kartu = screen.getByLabelText('Posisi surat dalam alur')
        expect(within(kartu).getByText('Tahap 1/6: Dicatat')).toBeInTheDocument()
        expect(within(kartu).getByText(/Menunggu disposisi atau tindak lanjut dari Tata Usaha/)).toBeInTheDocument()
        const tindakan = within(kartu).getByRole('group', { name: 'Tindakan berikutnya' })
        expect(within(tindakan).getAllByRole('button').map(b => b.textContent)).toEqual(['Disposisikan Surat', 'Tandai Selesai Tanpa Balasan'])
        fireEvent.click(within(tindakan).getByRole('button', { name: 'Disposisikan Surat' }))
        fireEvent.click(within(tindakan).getByRole('button', { name: 'Tandai Selesai Tanpa Balasan' }))
        expect(disposisi).toHaveBeenCalledTimes(1)
        expect(tandaiSelesai).toHaveBeenCalledTimes(1)
        const periksa = within(kartu).getByRole('list', { name: 'Daftar periksa kesiapan arsip' })
        expect(within(periksa).getByText('PDF surat terunggah').parentElement).toHaveTextContent('(belum)')
        expect(within(periksa).getByText('Klasifikasi arsip dipilih').parentElement).toHaveTextContent('(sudah)')
    })

    it('tidak menampilkan tombol bila halaman tidak menyediakan aksinya', () => {
        tampil({ jenis: 'surat_masuk', surat: { statusAlur: 'terdaftar', aksiDiizinkan: ['disposisi'] } })
        expect(screen.queryByRole('group', { name: 'Tindakan berikutnya' })).toBeNull()
    })

    it('alur selesai: tombol Arsipkan sebagai Berkas membuka wizard dan memberi tahu halaman setelah berhasil', () => {
        const onAlurBerubah = vi.fn()
        tampil({ jenis: 'surat_masuk', surat: { statusAlur: 'selesai', aksiDiizinkan: [] }, alur: ALUR, onAlurBerubah })
        expect(screen.getByText('Tahap 5/6: Siap Diarsipkan')).toBeInTheDocument()
        expect(screen.getByText('Alur RS-2026-000001 siap Anda arsipkan sebagai satu berkas')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Arsipkan sebagai Berkas' }))
        fireEvent.click(screen.getByRole('button', { name: 'Wizard arsip RS-2026-000001' }))
        expect(toast).toHaveBeenCalledWith({ title: 'Berhasil', description: 'Alur RS-2026-000001 tersimpan sebagai berkas arsip' })
        expect(onAlurBerubah).toHaveBeenCalledTimes(1)
    })

    it('alur yang tinggal ditutup: Tandai Alur Selesai mengirim catatan ke server', async () => {
        svc.tandaiSelesai.mockResolvedValue({})
        const onAlurBerubah = vi.fn()
        tampil({
            jenis: 'surat_masuk', onAlurBerubah,
            surat: { statusAlur: 'didisposisikan', aksiDiizinkan: [] },
            alur: {
                ...ALUR, rangkaian: { ...ALUR.rangkaian, status: 'aktif' }, aksiDiizinkan: ['tandai_selesai'],
                disposisi: [{ status: 'processed' }], kesiapanArsip: { disposisiTerbuka: 0, suratKeluarTertahan: 0 },
            },
        })
        expect(screen.getByText('Tahap 4/6: Selesai Ditangani')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Tandai Alur Selesai' }))
        const dialog = await screen.findByRole('dialog', { name: 'Tandai Alur Selesai' })
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Sudah ditangani seluruh unit.' } })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }))
        await waitFor(() => expect(svc.tandaiSelesai).toHaveBeenCalledWith('r-1', 'Sudah ditangani seluruh unit.'))
        await waitFor(() => expect(onAlurBerubah).toHaveBeenCalledTimes(1))
    })

    it('berkas arsip: tautan Buka Detail Arsip dan lokasi fisik', () => {
        tampil({
            jenis: 'surat_masuk', surat: { statusAlur: 'diberkaskan', aksiDiizinkan: [] },
            alur: {
                ...ALUR, aksiDiizinkan: [],
                berkasArsip: { dapatDibuka: true, arsipId: 'a-1', nomorBerkas: 'RS-2026-000001', adaLokasi: true, lokasiSimpan: { jalur: ['Ruang 1', 'Boks 3'] }, statusPemicuRetensi: 'terverifikasi' },
            },
        })
        expect(screen.getByText('Tahap 6/6: Diarsipkan')).toBeInTheDocument()
        expect(screen.getByText('Berkas RS-2026-000001 · Lokasi: Ruang 1 / Boks 3 · Tanggal Mulai Hitung Retensi sudah diverifikasi')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Buka Detail Arsip' })).toHaveAttribute('href', '/arsip/detail/a-1')
    })

    it('menandai disposisi yang lewat batas waktu', () => {
        tampil({
            jenis: 'surat_masuk', surat: { statusAlur: 'didisposisikan', aksiDiizinkan: [] },
            alur: {
                ...ALUR, rangkaian: { ...ALUR.rangkaian, status: 'aktif' }, aksiDiizinkan: [],
                disposisi: [{ status: 'sent', batasWaktu: '2020-01-01', targetUnit: { nama: 'Direktorat A' } }],
                kesiapanArsip: { disposisiTerbuka: 1, suratKeluarTertahan: 0 },
            },
        })
        expect(screen.getByText('Lewat batas waktu')).toBeInTheDocument()
        expect(screen.getByText(/Menunggu Direktorat A menerima disposisi/)).toBeInTheDocument()
    })
})

describe('CatatanArsipAlur', () => {
    it('menjelaskan mengapa surat anggota alur tidak diarsipkan satu per satu dan menaut ke alurnya', () => {
        render(<MemoryRouter><CatatanArsipAlur surat={{
            rangkaian: { id: 'r-1' },
            alurArsip: { melaluiRangkaian: true, sudahAdaBerkasArsip: false, alasanDitahan: 'Surat ini bagian dari alur RS-2026-000001.' },
        }} /></MemoryRouter>)
        expect(screen.getByRole('note')).toHaveTextContent('Surat ini bagian dari alur RS-2026-000001.')
        expect(screen.getByRole('link', { name: 'Buka Alur Surat' })).toHaveAttribute('href', '/surat/lacak?rangkaian=r-1')
    })

    it('tidak tampil untuk surat tanpa alur atau yang sudah diarsipkan', () => {
        const { container, rerender } = render(<MemoryRouter><CatatanArsipAlur surat={{ alurArsip: { melaluiRangkaian: false } }} /></MemoryRouter>)
        expect(container).toBeEmptyDOMElement()
        rerender(<MemoryRouter><CatatanArsipAlur surat={{ isArchived: true, alurArsip: { alasanDitahan: 'x' } }} /></MemoryRouter>)
        expect(container).toBeEmptyDOMElement()
    })
})
