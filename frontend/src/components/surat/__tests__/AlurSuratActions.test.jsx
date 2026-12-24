import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { AjukanAksesButton, AlurSuratActions, BatalRelasiButton, TautkanDialog, TutupDisposisiButton } from '../AlurSuratActions'

const mocks = vi.hoisted(() => ({
    svc: {
        tandaiSelesai: vi.fn(), bukaKembali: vi.fn(), opsiBerkas: vi.fn(), berkaskan: vi.fn(), opsiArsip: vi.fn(), arsipkan: vi.fn(), ubahUnitPengolah: vi.fn(),
        pratinjauGabung: vi.fn(), gabung: vi.fn(), tutupDisposisi: vi.fn(), ajukanAkses: vi.fn(), batalRelasi: vi.fn(),
        tautkanKeSurat: vi.fn(), lacak: vi.fn(),
    },
    toast: vi.fn(),
}))
vi.mock('@/services/rangkaian.service', () => ({ rangkaianService: mocks.svc, default: mocks.svc }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/components/KlasifikasiPicker', () => ({
    KlasifikasiPicker: ({ onChange }) => (
        <button type="button" onClick={() => onChange('PT.02', { id: 9, kode: 'PT.02', jenis: 'Pengadaan tanah' }, { id: 31, kode: 'PT.02.1', uraian: 'Pengadaan', retensiAktif: '1 tahun', retensiInaktif: '4 tahun', keterangan: 'Permanen' })}>
            Pilih klasifikasi lain
        </button>
    ),
}))
vi.mock('@/components/arsip/LokasiSimpanPicker', () => ({
    LokasiSimpanPicker: ({ onChange }) => <button type="button" onClick={() => onChange('lok-1')}>Pilih lokasi contoh</button>,
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-1', role: 'admin_unit', unitKerjaId: 'dir_bppt' } }) }))
vi.mock('@/components/surat-keluar/ReferensiSection', () => ({
    ReferensiSection: ({ referensi, onPilih, label }) => (referensi
        ? <p>{label}: {referensi.nomorSurat}</p>
        : <button type="button" onClick={() => onPilih({ jenis: 'surat_keluar', suratId: 'sk-9', nomorSurat: 'ND-9/2026', perihal: 'Rujukan', jenisRelasi: 'tindak_lanjut', terkunci: false })}>Pilih surat tujuan</button>),
}))

const peserta = [
    { unitKerjaId: 'sesditjen', nama: 'Sekretariat Ditjen', sumber: 'pencatat' },
    { unitKerjaId: 'dir_bppt', nama: 'Dit. BPPT', sumber: 'pengolah' },
]
const detail = (aksi) => ({ rangkaian: { id: 'rs-1', kode: 'RS-2026-000001', status: 'selesai' }, aksiDiizinkan: aksi, disposisi: [], relasi: [], peserta })
const OPSI_ARSIP = {
    status: 'selesai', unitPengolahId: 'dir_bppt', kode: 'RS-2026-000001', tahun: 2026,
    klasifikasiInduk: { id: 7, kode: 'PT.01', jenis: 'Penetapan hak' }, klasifikasiBerkas: null,
    jraInduk: { id: 21, kode: 'PT.01.1', uraian: 'Penetapan', retensiAktif: '2 tahun', retensiInaktif: '3 tahun', hasilAkhir: 'Musnah' },
    unitDalamJangkauan: [{ id: 'dir_bppt', name: 'Dit. BPPT' }, { id: 'sesditjen', name: 'Sekretariat Direktorat Jenderal' }],
    kelasTertinggi: 'biasa',
    anggota: [
        { anggotaId: 'a-1', jenis: 'surat_masuk', unitNama: 'Sekretariat Ditjen', masked: false, suratId: 'sm-1', nomorSurat: '001/SM/2026', perihal: 'Permohonan data', tanggalSurat: '2026-12-01', adaBerkas: false, sudahDiarsipkanTersendiri: false },
        { anggotaId: 'a-2', jenis: 'surat_keluar', unitNama: 'Dit. BPPT', masked: true },
    ],
    penghalang: { disposisiTerbuka: 0, suratKeluarTertahan: 0 },
    sudahAdaBerkasArsip: false,
}

beforeEach(() => {
    vi.clearAllMocks()
    for (const fn of Object.values(mocks.svc)) fn.mockResolvedValue({})
    mocks.svc.opsiArsip.mockResolvedValue(OPSI_ARSIP)
    mocks.svc.opsiBerkas.mockResolvedValue({
        status: 'selesai', unitPengolahId: 'dir_bppt', klasifikasiInduk: { id: 7, kode: 'PT.01', jenis: 'Penetapan hak' },
        unitDalamJangkauan: [{ id: 'dir_bppt', name: 'Dit. BPPT' }, { id: 'sesditjen', name: 'Sekretariat Direktorat Jenderal' }, { id: 'dir_ptep', name: 'Dit. PTEP' }],
    })
})
afterEach(cleanup)

describe('AlurSuratActions', () => {
    it('hanya menampilkan aksi yang diizinkan server', () => {
        render(<AlurSuratActions detail={detail(['tandai_selesai'])} onChanged={vi.fn()} />)
        expect(screen.getByRole('button', { name: 'Tandai Selesai' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Arsipkan Berkas|Buat Berkas Arsip/ })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Gabungkan Alur Surat' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Buka Kembali' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Ubah Unit Pengolah' })).toBeNull()
    })

    it('tidak merender apa pun tanpa aksi', () => {
        const { container } = render(<AlurSuratActions detail={detail([])} onChanged={vi.fn()} />)
        expect(container).toBeEmptyDOMElement()
    })

    it('Tandai Selesai wajib catatan ≥10 karakter', async () => {
        const onChanged = vi.fn()
        render(<AlurSuratActions detail={detail(['tandai_selesai'])} onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('button', { name: 'Tandai Selesai' }))
        const dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Catatan penyelesaian'), { target: { value: 'singkat' } })
        expect(dialog.getByRole('button', { name: 'Simpan' })).toBeDisabled()
        fireEvent.change(dialog.getByLabelText('Catatan penyelesaian'), { target: { value: 'Ditangani lewat rapat koordinasi' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Simpan' }))
        await waitFor(() => expect(mocks.svc.tandaiSelesai).toHaveBeenCalledWith('rs-1', 'Ditangani lewat rapat koordinasi'))
        expect(onChanged).toHaveBeenCalled()
    })

    it('Buka Kembali meminta alasan dan menampilkan galat server tanpa menutup dialog', async () => {
        // Bentuk nyata backend publicErrorResponse + api.js createApiError: error = nama kelas, message = pesan domain.
        const pesan = 'Rangkaian selesai otomatis; tambahkan disposisi atau tindak lanjut baru untuk membukanya kembali'
        const body = { success: false, error: 'ConflictError', message: pesan, code: 'CONFLICT' }
        const galat = Object.assign(new Error(pesan), { status: 409, data: body, response: { status: 409, data: body } })
        mocks.svc.bukaKembali.mockRejectedValueOnce(galat)
        const onChanged = vi.fn()
        render(<AlurSuratActions detail={detail(['buka_kembali'])} onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('button', { name: 'Buka Kembali' }))
        const dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Alasan'), { target: { value: 'Ada tindak lanjut susulan' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Simpan' }))
        expect(await dialog.findByRole('alert')).toHaveTextContent('Rangkaian selesai otomatis')
        expect(dialog.getByRole('alert')).not.toHaveTextContent('ConflictError')
        expect(mocks.svc.bukaKembali).toHaveBeenCalledWith('rs-1', 'Ada tindak lanjut susulan')
        expect(onChanged).not.toHaveBeenCalled()
        expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('Arsipkan Berkas memandu tiga langkah lalu menyimpan alur sebagai satu berkas arsip', async () => {
        const onChanged = vi.fn()
        mocks.svc.arsipkan.mockResolvedValue({
            rangkaian: { id: 'rs-1', kode: 'RS-2026-000001', status: 'diberkaskan', unitPengolahId: 'dir_bppt' },
            arsip: { id: 'ar-1', nomorBerkas: 'RS-2026-000001', jumlahButir: 2, dapatDibuka: true },
            pemicuRetensi: { dicatat: true, eventId: 'ev-1', tanggal: '2026-12-24' },
        })
        render(<MemoryRouter><AlurSuratActions detail={detail(['berkaskan'])} onChanged={onChanged} /></MemoryRouter>)
        fireEvent.click(screen.getByRole('button', { name: 'Arsipkan Berkas' }))
        const dialog = within(await screen.findByRole('dialog', { name: 'Arsipkan Berkas' }))

        // Langkah 1: isi berkas, termasuk surat yang isinya tidak boleh dibaca pengguna ini.
        const isi = within(await dialog.findByRole('list', { name: 'Surat dalam alur' }))
        expect(isi.getByText('001/SM/2026 · Permohonan data')).toBeInTheDocument()
        expect(isi.getByText(/Dikecualikan/)).toBeInTheDocument()
        expect(dialog.getByRole('status')).toHaveTextContent('1 surat belum memiliki berkas PDF')
        expect(within(dialog.getByRole('list', { name: 'Langkah pengarsipan' })).getByText('1. Cek Kelengkapan')).toHaveAttribute('aria-current', 'step')
        fireEvent.click(dialog.getByRole('button', { name: 'Lanjut' }))

        // Langkah 2: unit pengolah, klasifikasi, dan JRA terisi dari surat induk.
        expect(dialog.getByRole('radio', { name: 'Dit. BPPT' })).toBeChecked()
        expect(dialog.getByTestId('ringkasan-retensi')).toHaveTextContent('Masa Aktif: 2 tahun · Inaktif: 3 tahun · Nasib Akhir: Musnah')
        fireEvent.click(dialog.getByRole('button', { name: 'Lanjut' }))

        // Langkah 3: nomor dan uraian berkas terisi; simpan baru aktif setelah pernyataan dicentang.
        expect(dialog.getByLabelText(/Nomor Berkas/)).toHaveValue('RS-2026-000001')
        expect(dialog.getByLabelText(/Uraian Berkas/)).toHaveValue('Permohonan data')
        fireEvent.click(dialog.getByRole('button', { name: 'Pilih lokasi contoh' }))
        const simpan = dialog.getByRole('button', { name: 'Simpan ke Arsip Aktif' })
        expect(simpan).toBeDisabled()
        fireEvent.click(dialog.getByRole('checkbox', { name: /pengarsipan ini permanen/ }))
        fireEvent.click(simpan)
        await waitFor(() => expect(mocks.svc.arsipkan).toHaveBeenCalledWith('rs-1', {
            unitPengolahId: 'dir_bppt', klasifikasiItemId: 7, jraItemId: 21,
            nomorBerkas: 'RS-2026-000001', uraianBerkas: 'Permohonan data',
            storageLocationId: 'lok-1', catatPemicuRetensi: true,
        }))

        // Ringkasan hasil tetap terbaca; halaman baru diberi tahu setelah dialog ditutup.
        expect(await dialog.findByText('Berkas RS-2026-000001 tersimpan di Arsip Aktif milik Dit. BPPT dengan 2 butir surat.')).toBeInTheDocument()
        expect(dialog.getByRole('link', { name: 'Buka Detail Arsip' })).toHaveAttribute('href', '/arsip/detail/ar-1')
        expect(onChanged).not.toHaveBeenCalled()
        fireEvent.click(dialog.getByRole('button', { name: 'Selesai' }))
        await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
        expect(mocks.toast).toHaveBeenCalledWith({ title: 'Berhasil', description: 'Alur RS-2026-000001 tersimpan sebagai berkas arsip' })
    })

    it('Arsipkan Berkas menahan langkah pertama selama masih ada pekerjaan terbuka', async () => {
        mocks.svc.opsiArsip.mockResolvedValueOnce({ ...OPSI_ARSIP, penghalang: { disposisiTerbuka: 2, suratKeluarTertahan: 1 } })
        render(<MemoryRouter><AlurSuratActions detail={detail(['berkaskan'])} onChanged={vi.fn()} /></MemoryRouter>)
        fireEvent.click(screen.getByRole('button', { name: 'Arsipkan Berkas' }))
        const dialog = within(await screen.findByRole('dialog', { name: 'Arsipkan Berkas' }))
        expect(await dialog.findByRole('alert')).toHaveTextContent('Alur ini belum dapat diarsipkan: 2 disposisi belum selesai dan 1 surat keluar belum disetujui.')
        expect(dialog.getByRole('button', { name: 'Lanjut' })).toBeDisabled()
        expect(mocks.svc.arsipkan).not.toHaveBeenCalled()
    })

    it('Arsipkan Berkas tanpa klasifikasi induk menahan langkah kedua sampai klasifikasi dan JRA dipilih', async () => {
        mocks.svc.opsiArsip.mockResolvedValueOnce({ ...OPSI_ARSIP, unitPengolahId: null, klasifikasiInduk: null, jraInduk: null })
        render(<MemoryRouter><AlurSuratActions detail={detail(['berkaskan'])} onChanged={vi.fn()} /></MemoryRouter>)
        fireEvent.click(screen.getByRole('button', { name: 'Arsipkan Berkas' }))
        const dialog = within(await screen.findByRole('dialog', { name: 'Arsipkan Berkas' }))
        fireEvent.click(await dialog.findByRole('button', { name: 'Lanjut' }))
        const radio = dialog.getByRole('radio', { name: 'Dit. BPPT' })
        expect(radio).not.toBeChecked()
        expect(dialog.getByRole('button', { name: 'Lanjut' })).toBeDisabled()
        fireEvent.click(radio)
        expect(dialog.getByRole('button', { name: 'Lanjut' })).toBeDisabled()
        fireEvent.click(dialog.getByRole('button', { name: 'Pilih klasifikasi lain' }))
        expect(dialog.getByTestId('ringkasan-retensi')).toHaveTextContent('Masa Aktif: 1 tahun · Inaktif: 4 tahun · Nasib Akhir: Permanen')
        expect(dialog.getByRole('button', { name: 'Lanjut' })).toBeEnabled()
    })

    it('alur lama yang sudah ditutup dilengkapi berkas arsipnya tanpa mengubah unit dan klasifikasi', async () => {
        mocks.svc.opsiArsip.mockResolvedValueOnce({
            ...OPSI_ARSIP, status: 'diberkaskan', klasifikasiBerkas: { id: 7, kode: 'PT.01', jenis: 'Penetapan hak' },
        })
        mocks.svc.arsipkan.mockResolvedValue({
            arsip: { id: 'ar-2', nomorBerkas: 'RS-2026-000001', jumlahButir: 2, dapatDibuka: false },
            pemicuRetensi: { dicatat: false, alasan: 'tidak_diminta' },
        })
        const lama = { ...detail(['buat_berkas_arsip']), rangkaian: { id: 'rs-1', kode: 'RS-2026-000001', status: 'diberkaskan' } }
        render(<MemoryRouter><AlurSuratActions detail={lama} onChanged={vi.fn()} /></MemoryRouter>)
        fireEvent.click(screen.getByRole('button', { name: 'Buat Berkas Arsip dari Alur Ini' }))
        const dialog = within(await screen.findByRole('dialog', { name: 'Arsipkan Berkas' }))
        fireEvent.click(await dialog.findByRole('button', { name: 'Lanjut' }))
        expect(dialog.queryByRole('radio')).toBeNull()
        expect(dialog.getByText('PT.01 – Penetapan hak')).toBeInTheDocument()
        fireEvent.click(dialog.getByRole('button', { name: 'Lanjut' }))
        fireEvent.click(dialog.getByRole('checkbox', { name: /Catat tanggal berkas ditutup/ }))
        fireEvent.click(dialog.getByRole('checkbox', { name: /pengarsipan ini permanen/ }))
        fireEvent.click(dialog.getByRole('button', { name: 'Simpan ke Arsip Aktif' }))
        await waitFor(() => expect(mocks.svc.arsipkan).toHaveBeenCalledWith('rs-1', {
            jraItemId: 21, nomorBerkas: 'RS-2026-000001', uraianBerkas: 'Permohonan data', catatPemicuRetensi: false,
        }))
        expect(await dialog.findByText(/Lokasi simpan belum diisi/)).toBeInTheDocument()
        expect(dialog.getByText('Tanggal Mulai Hitung Retensi belum dicatat. Catat di menu Tata Kelola Retensi.')).toBeInTheDocument()
        expect(dialog.queryByRole('link', { name: 'Buka Detail Arsip' })).toBeNull()
    })

    it('berkas berkelas terbatas: layar hasil menjelaskan siapa yang melengkapi lokasi dan tanggal retensi', async () => {
        mocks.svc.opsiArsip.mockResolvedValueOnce({ ...OPSI_ARSIP, kelasTertinggi: 'terbatas' })
        mocks.svc.arsipkan.mockResolvedValue({
            arsip: { id: 'ar-3', nomorBerkas: 'RS-2026-000001', jumlahButir: 2, dapatDibuka: false },
            pemicuRetensi: { dicatat: false, alasan: 'tidak_diminta' },
        })
        render(<MemoryRouter><AlurSuratActions detail={detail(['berkaskan'])} onChanged={vi.fn()} /></MemoryRouter>)
        fireEvent.click(screen.getByRole('button', { name: 'Arsipkan Berkas' }))
        const dialog = within(await screen.findByRole('dialog', { name: 'Arsipkan Berkas' }))
        fireEvent.click(await dialog.findByRole('button', { name: 'Lanjut' }))
        fireEvent.click(dialog.getByRole('button', { name: 'Lanjut' }))
        // Untuk kelas terkendali pilihan mencatat tanggal retensi tidak ditawarkan.
        expect(dialog.queryByRole('checkbox', { name: /Catat tanggal berkas ditutup/ })).toBeNull()
        fireEvent.click(dialog.getByRole('checkbox', { name: /pengarsipan ini permanen/ }))
        fireEvent.click(dialog.getByRole('button', { name: 'Simpan ke Arsip Aktif' }))
        await waitFor(() => expect(mocks.svc.arsipkan).toHaveBeenCalledWith('rs-1', expect.objectContaining({ catatPemicuRetensi: false })))
        expect(await dialog.findByText('Lokasi simpan belum diisi. Pengguna yang berhak membuka berkas ini dapat melengkapinya dari Detail Arsip.')).toBeInTheDocument()
        expect(dialog.getByText('Tanggal Mulai Hitung Retensi untuk berkas dengan kelas ini dicatat di menu Tata Kelola Retensi oleh pemegang izin akses.')).toBeInTheDocument()
        expect(dialog.queryByText(/masuk daftar Lengkapi Lokasi/)).toBeNull()
    })

    it('Ubah Unit Pengolah hanya tampil dengan aksinya dan mengirim unit terpilih', async () => {
        const { unmount } = render(<AlurSuratActions detail={detail(['berkaskan'])} onChanged={vi.fn()} />)
        expect(screen.queryByRole('button', { name: 'Ubah Unit Pengolah' })).toBeNull()
        unmount()

        const onChanged = vi.fn()
        render(<AlurSuratActions detail={detail(['ubah_unit_pengolah'])} onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('button', { name: 'Ubah Unit Pengolah' }))
        const dialog = within(await screen.findByRole('dialog'))
        expect(await dialog.findByRole('radio', { name: 'Dit. BPPT' })).toBeChecked()
        expect(dialog.getByText('Unit pengolah menentukan retensi berkas.')).toBeInTheDocument()
        // Unit yang sudah menjadi pengolah tidak dapat "diubah" ke dirinya sendiri.
        expect(dialog.getByRole('button', { name: 'Simpan' })).toBeDisabled()
        fireEvent.click(dialog.getByRole('radio', { name: 'Dit. PTEP' }))
        // Pratinjau selisih akses: Dit. PTEP belum menjadi peserta rangkaian.
        expect(dialog.getByText(/Dit\. PTEP akan mendapat akses baca/)).toBeInTheDocument()
        fireEvent.click(dialog.getByRole('button', { name: 'Simpan' }))
        await waitFor(() => expect(mocks.svc.ubahUnitPengolah).toHaveBeenCalledWith('rs-1', 'dir_ptep'))
        await waitFor(() => expect(onChanged).toHaveBeenCalled())
    })

    it('Gabungkan mencari sumber lewat Lacak, menampilkan unit akses baru dengan nama, lalu menggabungkan', async () => {
        mocks.svc.lacak.mockResolvedValue({
            kelompok: [
                { kunci: 'rs-1', rangkaian: { id: 'rs-1', kode: 'RS-2026-000001', status: 'selesai', judul: 'Target sendiri' }, pratinjau: [] },
                { kunci: 'rs-3', rangkaian: { id: 'rs-3', kode: 'RS-2026-000003', status: 'diberkaskan', judul: 'Sudah diberkaskan' }, pratinjau: [] },
                { kunci: 'rs-2', rangkaian: { id: 'rs-2', kode: 'RS-2026-000002', status: 'aktif', judul: 'Permohonan data' }, pratinjau: [] },
            ],
        })
        mocks.svc.pratinjauGabung.mockResolvedValue({ unitBaruDiTarget: ['dir_x'], unitBaruDiSumber: ['sesditjen'] })
        const onChanged = vi.fn()
        render(<AlurSuratActions detail={detail(['gabung'])} onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('button', { name: 'Gabungkan Alur Surat' }))
        const dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Cari alur surat sumber'), { target: { value: 'Permohonan' } })
        const pilihan = await dialog.findByRole('button', { name: /RS-2026-000002/ })
        expect(dialog.queryByRole('button', { name: /RS-2026-000001/ })).toBeNull()
        expect(dialog.queryByRole('button', { name: /RS-2026-000003/ })).toBeNull()
        fireEvent.click(pilihan)
        await waitFor(() => expect(mocks.svc.pratinjauGabung).toHaveBeenCalledWith('rs-1', 'rs-2'))
        expect(await dialog.findByText(/dir_x, Sekretariat Ditjen/)).toBeInTheDocument()
        expect(dialog.getByRole('button', { name: 'Gabungkan' })).toBeDisabled()
        fireEvent.change(dialog.getByLabelText('Alasan'), { target: { value: 'Keduanya membahas permohonan yang sama' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Gabungkan' }))
        await waitFor(() => expect(mocks.svc.gabung).toHaveBeenCalledWith('rs-1', { sumberId: 'rs-2', alasan: 'Keduanya membahas permohonan yang sama' }))
        await waitFor(() => expect(onChanged).toHaveBeenCalled())
    })
})

describe('tombol aksi baris', () => {
    it('Tutup Disposisi dan Ajukan Akses memakai alasan/tujuan dengan batas minimal', async () => {
        render(<>
            <TutupDisposisiButton distribusi={{ id: 'd-1' }} onChanged={vi.fn()} />
            <AjukanAksesButton anggotaId="a-1" onChanged={vi.fn()} />
        </>)
        fireEvent.click(screen.getByRole('button', { name: 'Tutup Disposisi' }))
        let dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Alasan'), { target: { value: 'Target tidak dapat memproses' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Tutup Disposisi' }))
        await waitFor(() => expect(mocks.svc.tutupDisposisi).toHaveBeenCalledWith('d-1', 'Target tidak dapat memproses'))
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        fireEvent.click(screen.getByRole('button', { name: 'Ajukan Akses' }))
        dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Tujuan akses'), { target: { value: 'pendek' } })
        expect(dialog.getByRole('button', { name: 'Ajukan' })).toBeDisabled()
        fireEvent.change(dialog.getByLabelText('Tujuan akses'), { target: { value: 'Menyusun jawaban atas surat pengaduan' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Ajukan' }))
        await waitFor(() => expect(mocks.svc.ajukanAkses).toHaveBeenCalledWith('a-1', 'Menyusun jawaban atas surat pengaduan'))
    })

    it('isian alasan dikosongkan kembali saat dialog dibuka ulang', async () => {
        render(<TutupDisposisiButton distribusi={{ id: 'd-1' }} onChanged={vi.fn()} />)
        fireEvent.click(screen.getByRole('button', { name: 'Tutup Disposisi' }))
        let dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Alasan'), { target: { value: 'Alasan yang belum dikirim' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Batal' }))
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        fireEvent.click(screen.getByRole('button', { name: 'Tutup Disposisi' }))
        dialog = within(await screen.findByRole('dialog'))
        expect(dialog.getByLabelText('Alasan')).toHaveValue('')
    })

    it('Batalkan Relasi mengirim alasan untuk relasi yang dipilih', async () => {
        const onChanged = vi.fn()
        render(<BatalRelasiButton relasi={{ id: 'x1', jenisRelasi: 'tindak_lanjut' }} onChanged={onChanged} />)
        fireEvent.click(screen.getByRole('button', { name: /Batalkan Relasi/ }))
        const dialog = within(await screen.findByRole('dialog'))
        fireEvent.change(dialog.getByLabelText('Alasan'), { target: { value: 'Relasi dibuat keliru' } })
        fireEvent.click(dialog.getByRole('button', { name: 'Batalkan' }))
        await waitFor(() => expect(mocks.svc.batalRelasi).toHaveBeenCalledWith('x1', 'Relasi dibuat keliru'))
        expect(onChanged).toHaveBeenCalled()
    })
})

describe('TautkanDialog', () => {
    it('menautkan surat ini ke surat tujuan yang dipilih', async () => {
        const onBerhasil = vi.fn()
        const onOpenChange = vi.fn()
        render(<TautkanDialog open onOpenChange={onOpenChange} jenis="surat_masuk" surat={{ id: 'sm-1' }} onBerhasil={onBerhasil} />)
        const dialog = within(screen.getByRole('dialog'))
        expect(dialog.getByRole('button', { name: 'Tautkan' })).toBeDisabled()
        fireEvent.click(dialog.getByRole('button', { name: 'Pilih surat tujuan' }))
        fireEvent.click(dialog.getByRole('button', { name: 'Tautkan' }))
        await waitFor(() => expect(mocks.svc.tautkanKeSurat).toHaveBeenCalledWith({
            jenis: 'surat_masuk', suratId: 'sm-1', keJenis: 'surat_keluar', keSuratId: 'sk-9', jenisRelasi: 'tindak_lanjut',
        }))
        expect(onOpenChange).toHaveBeenCalledWith(false)
        expect(onBerhasil).toHaveBeenCalled()
    })
})
