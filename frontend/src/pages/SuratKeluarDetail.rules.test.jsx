import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import SuratKeluarDetail from './SuratKeluarDetail'

const mocks = vi.hoisted(() => ({ getById: vi.fn(), toast: vi.fn(), canWrite: false, getBySurat: vi.fn(), getHistory: vi.fn(), getEligibleApprovers: vi.fn() }))
// Nama unit dimuat dari daftar unit kerja; halaman tidak pernah menampilkan kodenya.
vi.mock('@/hooks/use-nama-unit-kerja', () => ({ useNamaUnitKerja: (id) => (id === 'unit-a' ? 'Direktorat Uji A' : '') }))
vi.mock('@/components/tunjuk-silang/KartuTunjukSilang', () => ({ KartuTunjukSilang: ({ tipe, id }) => <div data-testid="kartu-tunjuk-silang">{`${tipe}:${id}`}</div> }))
vi.mock('@/components/surat/KoreksiBerkasSection', () => ({ default: () => null }))
vi.mock('@/services/surat-keluar.service', () => ({ default: { getById: mocks.getById } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ canWrite: () => mocks.canWrite, user: { id: 'user-a' } }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { files: false } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/components/ArchiveDialog', () => ({ ArchiveDialog: ({ suratData }) => <output aria-label="Surat sumber arsip">{JSON.stringify(suratData)}</output> }))
vi.mock('@/services/rangkaian.service', () => ({ default: { getBySurat: mocks.getBySurat } }))
vi.mock('@/services/approval.service', () => ({ default: { getHistory: mocks.getHistory, getEligibleApprovers: mocks.getEligibleApprovers } }))
beforeEach(() => { mocks.getBySurat.mockResolvedValue(null); mocks.getHistory.mockResolvedValue([]); mocks.getEligibleApprovers.mockResolvedValue([]) })
afterEach(() => { cleanup(); mocks.canWrite = false; vi.clearAllMocks() })

it('shows saved outgoing labels and retention and passes the complete pair to registration', async () => {
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: '001/2026', perihal: 'Surat keluar pengadaan tanah', unitKerjaId: 'unit-a',
        klasifikasiItemId: 82, klasifikasiSubstantifKode: 'BP.02.02', klasifikasiSubstantif: 'Bimbingan Teknis dan Supervisi',
        jraItemId: 97, jraKode: 'S.III.01', jraUraian: 'Berkas pengadaan tanah', jraRetensiAktif: 0, jraRetensiInaktif: '3 tahun', jraKeterangan: 'Permanen',
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('BP.02.02')).toBeInTheDocument()
    expect(screen.getByText('Bimbingan Teknis dan Supervisi')).toBeInTheDocument()
    const retention = within(screen.getByRole('region', { name: 'Jadwal Retensi Arsip' }))
    expect(retention.getByText('S.III.01')).toBeInTheDocument()
    expect(retention.getByText('0')).toBeInTheDocument()
    expect(retention.getByText('3 tahun')).toBeInTheDocument()
    expect(screen.getByLabelText('Surat sumber arsip')).toHaveTextContent('"klasifikasiItemId":82')
    expect(screen.getByLabelText('Surat sumber arsip')).toHaveTextContent('"jraItemId":97')
})

it('names the icon-only back button', async () => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '003/2026', perihal: 'Surat uji', unitKerjaId: 'unit-a' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('button', { name: 'Kembali ke halaman sebelumnya' })).toBeInTheDocument()
})

it('hides owner mutations and approval loading when read through a rangkaian', async () => {
    mocks.canWrite = true
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '002/2026', perihal: 'ND BPPT', unitKerjaId: 'dir_bppt', approvalStatus: 'draft', aksesMelalui: 'pengawas' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect((await screen.findAllByText('ND BPPT')).length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('button', { name: /^edit$/i })).toHaveLength(0)
    expect(mocks.getHistory).not.toHaveBeenCalled()
    expect(mocks.getBySurat).toHaveBeenCalledWith('surat_keluar', 'surat-id')
})

it('keeps the legacy reply link when the letter is not in a rangkaian', async () => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '003/2026', perihal: 'Balasan lama', unitKerjaId: 'unit-a', balasanUntuk: 'sm-9', aksesMelalui: 'owner' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('link', { name: /lihat surat masuk/i })).toHaveAttribute('href', '/surat/masuk/sm-9')
})

it('hides dead-end links (Lihat di Arsip and the legacy balasan fallback) for cross-unit readers', async () => {
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: '004/2026', perihal: 'ND Lintas Unit', unitKerjaId: 'dir_bppt',
        aksesMelalui: 'pengawas', isArchived: true, arsipId: 'arsip-1', balasanUntuk: 'sm-9',
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('ND Lintas Unit')).toBeInTheDocument()
    // Tunggu panel Alur Surat selesai memuat (getBySurat -> null) supaya
    // fallback balasan lama sudah sempat dirender bila gerbangnya hilang.
    await waitFor(() => expect(screen.queryByText('Memuat alur surat…')).toBeNull())
    expect(mocks.getBySurat).toHaveBeenCalledWith('surat_keluar', 'surat-id')
    expect(screen.queryByRole('link', { name: /lihat di arsip/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /lihat surat masuk/i })).toBeNull()
})

it('links the owner to the archive detail page when the response carries arsipId', async () => {
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: '005/2026', perihal: 'Surat diarsipkan', unitKerjaId: 'unit-a',
        aksesMelalui: 'owner', isArchived: true, arsipId: 'arsip-1',
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('link', { name: /lihat di arsip/i })).toHaveAttribute('href', '/arsip/detail/arsip-1')
})

it('shows a multi-line perihal with its line breaks', async () => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '007/2026', perihal: 'Undangan\nRapat Koordinasi', unitKerjaId: 'unit-a', aksesMelalui: 'owner' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    const label = await screen.findByText('Perihal', { selector: 'p' })
    expect(within(label.parentElement).getByText(/Rapat Koordinasi/)).toHaveClass('whitespace-pre-line')
})

it('shows multi-line approval notes in the history with their line breaks', async () => {
    mocks.canWrite = true
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '008/2026', perihal: 'Riwayat catatan', unitKerjaId: 'unit-a', aksesMelalui: 'owner', approvalStatus: 'rejected' })
    mocks.getHistory.mockResolvedValue([{ action: 'rejected', createdAt: '2026-11-10T03:00:00.000Z', userName: 'Penyetuju', notes: 'Perbaiki lampiran\nTambahkan paraf' }])
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    const catatan = await screen.findAllByText(/Tambahkan paraf/)
    catatan.forEach((elemen) => expect(elemen).toHaveClass('whitespace-pre-line'))
})

// Jejak navigasi global (components/breadcrumbs) sudah tampil di tata letak; halaman ini tidak mengulangnya.
it('tidak menampilkan jejak navigasi kedua di halaman detail', async () => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '006/2026', perihal: 'Remah roti', unitKerjaId: 'unit-a', aksesMelalui: 'owner' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Detail Surat Keluar' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Surat' })).toBeNull()
})

// F2: T19-3/T19-4 -- bolehEdit/bolehArsip digerbang oleh aksiDiizinkan dari
// server (bila berupa array) DAN status persetujuan, bukan oleh isAdmin saja.
it.each([
    { approvalStatus: 'draft', aksi: ['edit', 'arsipkan'], edit: true, arsip: false },
    { approvalStatus: 'rejected', aksi: ['edit', 'arsipkan'], edit: true, arsip: false },
    { approvalStatus: 'approved', aksi: ['edit', 'arsipkan'], edit: false, arsip: true },
    { approvalStatus: 'draft', aksi: [], edit: false, arsip: false },
    { approvalStatus: 'approved', aksi: [], edit: false, arsip: false },
])('bolehEdit/bolehArsip x approvalStatus=$approvalStatus dengan aksiDiizinkan=$aksi', async ({ approvalStatus, aksi, edit, arsip }) => {
    mocks.canWrite = true
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: 'SK-G/2026', perihal: 'Uji gating aksi', unitKerjaId: 'unit-a',
        aksesMelalui: 'owner', approvalStatus, aksiDiizinkan: aksi, isArchived: false,
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    await screen.findByText('Uji gating aksi')
    if (edit) expect(screen.getAllByRole('button', { name: /^edit$/i }).length).toBeGreaterThan(0)
    else expect(screen.queryAllByRole('button', { name: /^edit$/i })).toHaveLength(0)
    if (arsip) expect(screen.getAllByRole('button', { name: /^arsipkan$/i }).length).toBeGreaterThan(0)
    else expect(screen.queryAllByRole('button', { name: /^arsipkan$/i })).toHaveLength(0)
})

// F2: T19-4 -- blok aksi mobile juga harus merender TindakLanjutMenu, dan
// gerbang tampil harus melebar untuk peserta non-admin yang diberi satu aksi
// server (mis. buat_nd_penjelas), bukan hanya untuk isAdmin.
it('menampilkan TindakLanjutMenu di blok aksi desktop dan mobile untuk peserta non-admin dengan satu aksi server', async () => {
    mocks.canWrite = false
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: 'SK-M/2026', perihal: 'ND lintas unit', unitKerjaId: 'dir_bppt',
        aksesMelalui: 'peserta', approvalStatus: 'draft', aksiDiizinkan: ['buat_nd_penjelas'],
        naskahDinas: 'Keputusan', isArchived: false,
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    await screen.findByText('ND lintas unit')
    expect(screen.getAllByRole('button', { name: /Tindak Lanjut/ })).toHaveLength(2)
    expect(screen.queryAllByRole('button', { name: /^edit$/i })).toHaveLength(0)
    expect(screen.queryAllByRole('button', { name: /^arsipkan$/i })).toHaveLength(0)
})

// Task 25: item "Tautkan ke Alur Surat" di menu Tindak Lanjut membuka TautkanDialog
// untuk surat keluar ini (sebelumnya onTautkan tidak diteruskan sehingga item tersembunyi).
it('Tautkan ke Alur Surat membuka dialog tautan untuk surat keluar', async () => {
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: 'SK-T/2026', perihal: 'ND untuk ditautkan', unitKerjaId: 'dir_bppt',
        aksesMelalui: 'owner', approvalStatus: 'approved', aksiDiizinkan: ['tautkan'], isArchived: false,
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    await screen.findByText('ND untuk ditautkan')
    const [tombolMenu] = screen.getAllByRole('button', { name: /Tindak Lanjut/ })
    fireEvent.keyDown(tombolMenu, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Tautkan ke Alur Surat' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Tautkan ke Alur Surat' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Tautkan' })).toBeDisabled()
})

it.each([['sangat_segera', 'Sangat Segera'], ['Kilat', 'Kilat'], [null, 'Belum tercatat']])('shows the outgoing sifat %j as %j', async (sifatSurat, shown) => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '005/2026', perihal: 'Undangan rapat', unitKerjaId: 'unit-a', sifatSurat })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect((await screen.findByText('Sifat Surat')).parentElement).toHaveTextContent(shown)
})

it('menyertakan kartu Tunjuk Silang untuk surat keluar ini', async () => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '001/2026', perihal: 'Surat keluar', unitKerjaId: 'unit-a' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByTestId('kartu-tunjuk-silang')).toHaveTextContent('surat_keluar:surat-id')
})

it('offers submission on behalf of a creator who no longer serves, with a one-line explanation', async () => {
    mocks.canWrite = true
    mocks.getEligibleApprovers.mockResolvedValue([{ id: 'approver-1', name: 'Penyetuju', role: 'admin_unit' }])
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: '007/2026', perihal: 'Draft pembuat lama', unitKerjaId: 'unit-a', approvalStatus: 'draft',
        createdBy: 'user-lama', aksesMelalui: 'owner', aksiDiizinkan: [], pengajuanAtasNama: { namaPembuat: 'Admin Lama' },
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect(await screen.findByText('Pembuat surat (Admin Lama) sudah tidak aktif atau tidak lagi bertugas di unit ini. Anda mengajukan atas nama pembuat.')).toBeInTheDocument()
    await waitFor(() => expect(mocks.getEligibleApprovers).toHaveBeenCalledWith('surat-id'))
    // Tombol yang sama tampil di kepala halaman dan sebagai tindakan berikutnya pada kartu tahap.
    await waitFor(() => {
        const tombol = screen.getAllByRole('button', { name: 'Ajukan Persetujuan' })
        expect(tombol.length).toBeGreaterThan(0)
        for (const item of tombol) expect(item).toBeEnabled()
    })
})

it('does not offer submission to another administrator while the creator still serves', async () => {
    mocks.canWrite = true
    mocks.getById.mockResolvedValue({
        id: 'surat-id', nomorSurat: '008/2026', perihal: 'Draft pembuat aktif', unitKerjaId: 'unit-a', approvalStatus: 'draft',
        createdBy: 'user-lain', aksesMelalui: 'owner', aksiDiizinkan: ['edit'], pengajuanAtasNama: null,
    })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    expect((await screen.findAllByText('Draft pembuat aktif')).length).toBeGreaterThan(0)
    await waitFor(() => expect(mocks.getHistory).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Ajukan Persetujuan' })).toBeNull()
    expect(screen.queryByText(/mengajukan atas nama pembuat/)).toBeNull()
    expect(mocks.getEligibleApprovers).not.toHaveBeenCalled()
})

it('menampilkan nama unit kerja pemilik, bukan kode unitnya', async () => {
    mocks.getById.mockResolvedValue({ id: 'surat-id', nomorSurat: '009/2026', perihal: 'Surat unit A', unitKerjaId: 'unit-a', aksesMelalui: 'owner' })
    render(<MemoryRouter initialEntries={['/surat/keluar/surat-id']}><Routes><Route path="/surat/keluar/:id" element={<SuratKeluarDetail />} /></Routes></MemoryRouter>)
    // Informasi Surat dan Metadata sama-sama menyebut unit kerja.
    expect(await screen.findAllByText('Direktorat Uji A')).toHaveLength(2)
    expect(screen.queryByText('unit-a')).toBeNull()
})
