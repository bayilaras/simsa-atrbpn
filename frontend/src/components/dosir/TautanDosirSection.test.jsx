import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { LABEL_STATUS_RANGKAIAN } from '@/lib/lacak-labels';
import { TautanDosirSection } from './TautanDosirSection';

const mocks = vi.hoisted(() => ({
    toast: vi.fn(),
    listRangkaian: vi.fn(), addRangkaian: vi.fn(), removeRangkaian: vi.fn(),
    listArsip: vi.fn(), addArsip: vi.fn(), removeArsip: vi.fn(),
    daftarAlur: vi.fn(), lacak: vi.fn(), arsipGetAll: vi.fn(),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/services/dosir.service', () => ({
    default: {
        listRangkaian: mocks.listRangkaian, addRangkaian: mocks.addRangkaian, removeRangkaian: mocks.removeRangkaian,
        listArsip: mocks.listArsip, addArsip: mocks.addArsip, removeArsip: mocks.removeArsip,
    },
}));
vi.mock('@/services/rangkaian.service', () => ({ rangkaianService: { list: mocks.daftarAlur, lacak: mocks.lacak } }));
vi.mock('@/services/arsip.service', () => ({ arsipService: { getAll: mocks.arsipGetAll } }));

const dosir = { id: 'd1', kode: 'QA-001', judul: 'Dosir sintetis', status: 'open', unitKerjaId: 'unit-a' };
const alurTerbuka = {
    masked: false, id: 'rs-1', kode: 'RS-2026-000001', judul: 'Permohonan data sintetis', status: 'diberkaskan', tahun: 2026,
    unitPengolahId: 'unit-a', unitPengolahNama: 'Unit Sintetis A', arsipId: 'a-9', nomorBerkas: 'BRK-009',
    addedAt: '2026-09-14T00:00:00.000Z', notes: 'Bahan perkara',
};
const alurTanpaArsip = {
    masked: false, id: 'rs-2', kode: 'RS-2026-000002', judul: 'Tindak lanjut laporan', status: 'aktif', tahun: 2026,
    unitPengolahId: null, unitPengolahNama: null, arsipId: null, nomorBerkas: null, addedAt: '2026-09-15T00:00:00.000Z', notes: null,
};
const tersamar = { masked: true, label: 'Dikecualikan', addedAt: '2026-09-16T00:00:00.000Z' };
const arsipTerbuka = {
    masked: false, id: 'a-1', nomorBerkas: 'BRK-001', uraianBerkas: 'Berkas sengketa sintetis', tahun: 2026, kodeKlasifikasi: 'PT.01',
    unitKerjaId: 'unit-a', storageLocationId: 'lok-1', lokasiSimpan: { id: 'lok-1', kode: 'BOX-01', nama: 'Boks 01' },
    rangkaianId: 'rs-1', addedAt: '2026-09-14T00:00:00.000Z', notes: 'Berkas utama',
};
const arsipTanpaLokasi = {
    masked: false, id: 'a-2', nomorBerkas: null, uraianBerkas: null, tahun: 2025, kodeKlasifikasi: null,
    unitKerjaId: 'unit-a', storageLocationId: null, lokasiSimpan: null, rangkaianId: null, addedAt: '2026-09-15T00:00:00.000Z', notes: null,
};
const galatServer = (pesan, status) => Object.assign(new Error(pesan), { status, data: { success: false, error: pesan } });

function renderBagian(props = {}) {
    return render(
        <MemoryRouter>
            <TautanDosirSection dosir={dosir} jenis="rangkaian" bolehUbah {...props} />
        </MemoryRouter>,
    );
}
const jawabKonfirmasi = async (jawaban) => {
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: jawaban }));
    return dialog;
};

beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.listRangkaian.mockResolvedValue([alurTerbuka, tersamar, alurTanpaArsip]);
    mocks.listArsip.mockResolvedValue([arsipTerbuka, tersamar, arsipTanpaLokasi]);
    mocks.removeRangkaian.mockResolvedValue({ success: true });
    mocks.removeArsip.mockResolvedValue({ success: true });
    mocks.addRangkaian.mockResolvedValue({ success: true, data: {} });
    mocks.addArsip.mockResolvedValue({ success: true, data: {} });
    mocks.daftarAlur.mockResolvedValue({ data: [], pagination: { total: 0 } });
    mocks.lacak.mockResolvedValue({ kelompok: [] });
    mocks.arsipGetAll.mockResolvedValue({ success: true, data: [], pagination: { total: 0 } });
    vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('window.confirm tidak boleh dipakai'); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('bagian Alur Surat', () => {
    it('memuat tautan dosir dan menautkan setiap baris ke halaman alur surat dan berkas arsipnya', async () => {
        renderBagian();
        expect(screen.getByRole('status')).toHaveTextContent('Memuat alur surat...');

        const judul = await screen.findByText('Permohonan data sintetis');
        const baris = judul.closest('li');
        expect(mocks.listRangkaian).toHaveBeenCalledWith('d1');
        // Label status mengikuti satu sumber yang sama dengan halaman alur surat.
        expect(baris).toHaveTextContent(`RS-2026-000001 • ${LABEL_STATUS_RANGKAIAN.diberkaskan} • Unit pengolah: Unit Sintetis A`);
        expect(baris).toHaveTextContent('Catatan: Bahan perkara');
        expect(within(baris).getByRole('link', { name: 'Buka alur surat' })).toHaveAttribute('href', '/surat/lacak?rangkaian=rs-1');
        expect(within(baris).getByRole('link', { name: 'BRK-009' })).toHaveAttribute('href', '/arsip/detail/a-9');

        const barisLain = screen.getByText('Tindak lanjut laporan').closest('li');
        expect(barisLain).toHaveTextContent(`RS-2026-000002 • ${LABEL_STATUS_RANGKAIAN.aktif}`);
        expect(barisLain).not.toHaveTextContent('Berkas arsip');
        expect(within(barisLain).getByRole('link', { name: 'Buka alur surat' })).toHaveAttribute('href', '/surat/lacak?rangkaian=rs-2');
    });

    it('baris yang tidak boleh dibaca tampil sebagai Dikecualikan tanpa tautan dan tanpa tombol lepas', async () => {
        renderBagian();
        const baris = (await screen.findByText('Dikecualikan')).closest('li');
        expect(baris).toHaveTextContent('Anda tidak memiliki hak baca atas alur surat ini.');
        expect(within(baris).queryByRole('link')).toBeNull();
        expect(within(baris).queryByRole('button')).toBeNull();
        expect(screen.getAllByRole('button', { name: 'Lepas alur surat dari dosir' })).toHaveLength(2);
    });

    it('melepas tautan setelah konfirmasi lalu memuat ulang daftar', async () => {
        renderBagian();
        const baris = (await screen.findByText('Permohonan data sintetis')).closest('li');
        fireEvent.click(within(baris).getByRole('button', { name: 'Lepas alur surat dari dosir' }));
        const dialog = await jawabKonfirmasi('Lepas');
        expect(dialog).toHaveTextContent('Lepas alur surat dari dosir?');
        expect(dialog).toHaveTextContent('RS-2026-000001');

        await waitFor(() => expect(mocks.removeRangkaian).toHaveBeenCalledWith('d1', 'rs-1'));
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({
            title: 'Alur surat dilepas dari dosir', description: 'RS-2026-000001 tidak lagi tercatat di dosir ini.',
        }));
        await waitFor(() => expect(mocks.listRangkaian).toHaveBeenCalledTimes(2));
    });

    it('tidak melepas bila konfirmasi dibatalkan, dan menampilkan pesan server bila gagal', async () => {
        renderBagian();
        const baris = (await screen.findByText('Permohonan data sintetis')).closest('li');
        fireEvent.click(within(baris).getByRole('button', { name: 'Lepas alur surat dari dosir' }));
        await jawabKonfirmasi('Batal');
        expect(mocks.removeRangkaian).not.toHaveBeenCalled();

        const pesan = 'Alur surat tidak ditemukan pada dosir ini.';
        mocks.removeRangkaian.mockRejectedValue(galatServer(pesan, 404));
        fireEvent.click(within(baris).getByRole('button', { name: 'Lepas alur surat dari dosir' }));
        await jawabKonfirmasi('Lepas');
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({
            title: 'Alur surat gagal dilepas dari dosir', description: pesan, variant: 'destructive',
        }));
    });

    it('menampilkan galat muat dengan tombol Coba lagi, dan keadaan kosong', async () => {
        mocks.listRangkaian.mockRejectedValueOnce(galatServer('Dosir tidak ditemukan atau sudah dihapus.', 404)).mockResolvedValueOnce([]);
        renderBagian();
        const galat = await screen.findByRole('alert');
        expect(galat).toHaveTextContent('Dosir tidak ditemukan atau sudah dihapus.');

        fireEvent.click(within(galat).getByRole('button', { name: 'Coba lagi' }));
        expect(await screen.findByText('Belum ada alur surat yang ditautkan ke dosir ini.')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('tanpa hak ubah: tidak ada tombol tautkan maupun lepas, tautan baca tetap ada', async () => {
        renderBagian({ bolehUbah: false });
        await screen.findByText('Permohonan data sintetis');
        expect(screen.queryByRole('button', { name: 'Tautkan Alur Surat' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Lepas alur surat dari dosir' })).toBeNull();
        expect(screen.getAllByRole('link', { name: 'Buka alur surat' })).toHaveLength(2);
    });
});

describe('bagian Berkas Arsip', () => {
    it('menampilkan nomor berkas, lokasi simpan, tautan ke berkas arsip dan ke alur surat asalnya', async () => {
        renderBagian({ jenis: 'arsip' });
        const baris = (await screen.findByText('Berkas sengketa sintetis')).closest('li');
        expect(mocks.listArsip).toHaveBeenCalledWith('d1');
        expect(mocks.listRangkaian).not.toHaveBeenCalled();
        expect(baris).toHaveTextContent('No. berkas: BRK-001 • Tahun 2026 • PT.01');
        expect(baris).toHaveTextContent('Lokasi simpan: BOX-01 – Boks 01');
        expect(within(baris).getByRole('link', { name: 'Buka berkas arsip' })).toHaveAttribute('href', '/arsip/detail/a-1');
        expect(within(baris).getByRole('link', { name: 'Lihat alur surat asal berkas ini' })).toHaveAttribute('href', '/surat/lacak?rangkaian=rs-1');

        const barisLain = screen.getByText('Tanpa uraian').closest('li');
        expect(barisLain).toHaveTextContent('No. berkas: - • Tahun 2025');
        expect(barisLain).not.toHaveTextContent('Lokasi simpan');
        expect(within(barisLain).queryByRole('link', { name: 'Lihat alur surat asal berkas ini' })).toBeNull();
        expect(screen.getByText('Anda tidak memiliki hak baca atas berkas arsip ini.')).toBeInTheDocument();
    });

    it('melepas berkas arsip lewat layanan arsip dosir', async () => {
        renderBagian({ jenis: 'arsip' });
        const baris = (await screen.findByText('Berkas sengketa sintetis')).closest('li');
        fireEvent.click(within(baris).getByRole('button', { name: 'Lepas berkas arsip dari dosir' }));
        const dialog = await jawabKonfirmasi('Lepas');
        expect(dialog).toHaveTextContent('Lepas berkas arsip dari dosir?');
        await waitFor(() => expect(mocks.removeArsip).toHaveBeenCalledWith('d1', 'a-1'));
        expect(mocks.removeRangkaian).not.toHaveBeenCalled();
    });
});

describe('dialog tautkan', () => {
    const alurPilihan = [
        { id: 'rs-1', kode: 'RS-2026-000001', judul: 'Permohonan data sintetis', status: 'diberkaskan', unitPengolah: { id: 'unit-a', nama: 'Unit Sintetis A' }, dapatDibuka: true },
        { id: 'rs-3', kode: 'RS-2026-000003', judul: 'Undangan rapat sintetis', status: 'aktif', unitPengolah: null, dapatDibuka: true },
        { id: 'rs-4', kode: 'RS-2026-000004', judul: 'Dikecualikan', status: 'aktif', unitPengolah: null, dapatDibuka: false },
    ];
    const bukaDialog = async (nama, judulDialog) => {
        fireEvent.click(await screen.findByRole('button', { name: nama }));
        return screen.findByRole('dialog', { name: judulDialog });
    };

    it('menawarkan alur surat yang dapat dibuka, menandai yang sudah tertaut, lalu menautkan pilihan dengan catatan', async () => {
        mocks.daftarAlur.mockResolvedValue({ data: alurPilihan, pagination: { total: 3 } });
        renderBagian();
        const dialog = await bukaDialog('Tautkan Alur Surat', 'Tautkan Alur Surat ke Dosir');
        await waitFor(() => expect(mocks.daftarAlur).toHaveBeenCalledWith({ page: 1, limit: 10 }));

        const sudah = await within(dialog).findByRole('button', { name: /Permohonan data sintetis/ });
        expect(sudah).toBeDisabled();
        expect(sudah).toHaveTextContent('Sudah di dosir');
        // Alur yang tidak dapat dibuka pengguna tidak ditawarkan.
        expect(within(dialog).queryByRole('button', { name: /RS-2026-000004/ })).toBeNull();
        const simpan = within(dialog).getByRole('button', { name: 'Tautkan ke Dosir' });
        expect(simpan).toBeDisabled();

        fireEvent.click(within(dialog).getByRole('button', { name: /Undangan rapat sintetis/ }));
        fireEvent.change(within(dialog).getByLabelText('Catatan (opsional)'), { target: { value: '  Bahan rapat  ' } });
        expect(simpan).toBeEnabled();
        fireEvent.click(simpan);

        await waitFor(() => expect(mocks.addRangkaian).toHaveBeenCalledWith('d1', 'rs-3', 'Bahan rapat'));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(mocks.toast).toHaveBeenCalledWith({
            title: 'Alur surat ditautkan ke dosir', description: 'RS-2026-000003 kini tercatat di dosir ini.',
        });
        await waitFor(() => expect(mocks.listRangkaian).toHaveBeenCalledTimes(2));
    });

    it('mencari alur surat lewat nomor atau perihal surat dan melewati alur yang sudah digabung', async () => {
        mocks.lacak.mockResolvedValue({
            kelompok: [
                { kunci: 'k1', rangkaian: { id: 'rs-3', kode: 'RS-2026-000003', judul: 'Undangan rapat sintetis', status: 'aktif' }, cocok: [{ nomorSurat: 'SM-003/2026' }] },
                { kunci: 'k2', rangkaian: { id: 'rs-3', kode: 'RS-2026-000003', judul: 'Undangan rapat sintetis', status: 'aktif' }, cocok: [] },
                { kunci: 'k3', rangkaian: { id: 'rs-5', kode: 'RS-2026-000005', judul: 'Alur lama', status: 'digabung' }, cocok: [] },
                { kunci: 'k4', rangkaian: null, cocok: [] },
            ],
        });
        renderBagian();
        const dialog = await bukaDialog('Tautkan Alur Surat', 'Tautkan Alur Surat ke Dosir');
        const cari = within(dialog).getByLabelText('Cari alur surat');

        fireEvent.change(cari, { target: { value: 'un' } });
        expect(await within(dialog).findByText('Ketik minimal 3 huruf untuk mencari.')).toBeInTheDocument();
        expect(mocks.lacak).not.toHaveBeenCalled();

        fireEvent.change(cari, { target: { value: 'undangan' } });
        await waitFor(() => expect(mocks.lacak).toHaveBeenCalledWith({ q: 'undangan', mode: 'lacak', limit: 10 }));
        const hasil = await within(dialog).findAllByRole('button', { name: /Undangan rapat sintetis/ });
        expect(hasil).toHaveLength(1);
        expect(hasil[0]).toHaveTextContent('Surat: SM-003/2026');
        expect(within(dialog).queryByText('Alur lama')).toBeNull();
    });

    it('mencari berkas arsip di unit kerja dosir dan menautkannya', async () => {
        mocks.arsipGetAll.mockImplementation(async ({ search }) => ({
            success: true,
            data: search ? [{ id: 'a-3', nomorBerkas: 'BRK-003', uraianBerkas: 'Berkas laporan sintetis', tahun: 2026, kodeKlasifikasi: 'PT.02' }] : [],
            pagination: { total: search ? 1 : 0 },
        }));
        renderBagian({ jenis: 'arsip' });
        const dialog = await bukaDialog('Tautkan Berkas Arsip', 'Tautkan Berkas Arsip ke Dosir');
        await waitFor(() => expect(mocks.arsipGetAll).toHaveBeenCalledWith({ unitKerjaId: 'unit-a', search: undefined, page: 1, limit: 10 }));
        expect(await within(dialog).findByText('Belum ada berkas arsip di unit kerja dosir ini.')).toBeInTheDocument();

        fireEvent.change(within(dialog).getByLabelText('Cari berkas arsip'), { target: { value: 'laporan' } });
        await waitFor(() => expect(mocks.arsipGetAll).toHaveBeenLastCalledWith({ unitKerjaId: 'unit-a', search: 'laporan', page: 1, limit: 10 }));
        const hasil = await within(dialog).findByRole('button', { name: /Berkas laporan sintetis/ });
        expect(hasil).toHaveTextContent('No. berkas: BRK-003 • 2026 • PT.02');
        fireEvent.click(hasil);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Tautkan ke Dosir' }));

        await waitFor(() => expect(mocks.addArsip).toHaveBeenCalledWith('d1', 'a-3', ''));
        await waitFor(() => expect(mocks.listArsip).toHaveBeenCalledTimes(2));
    });

    it('menampilkan penolakan server di dalam dialog dan memuat ulang daftar bila tautan sudah ada', async () => {
        mocks.daftarAlur.mockResolvedValue({ data: alurPilihan.slice(1, 2), pagination: { total: 1 } });
        mocks.addRangkaian.mockRejectedValue(galatServer('Alur surat ini sudah ada di dosir.', 409));
        renderBagian();
        const dialog = await bukaDialog('Tautkan Alur Surat', 'Tautkan Alur Surat ke Dosir');
        fireEvent.click(await within(dialog).findByRole('button', { name: /Undangan rapat sintetis/ }));
        fireEvent.click(within(dialog).getByRole('button', { name: 'Tautkan ke Dosir' }));

        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Alur surat ini sudah ada di dosir.');
        expect(screen.getByRole('dialog', { name: 'Tautkan Alur Surat ke Dosir' })).toBeInTheDocument();
        await waitFor(() => expect(mocks.listRangkaian).toHaveBeenCalledTimes(2));
        expect(mocks.toast).not.toHaveBeenCalled();
    });

    it('menampilkan galat pencarian dengan tombol Coba lagi', async () => {
        mocks.daftarAlur.mockRejectedValueOnce(galatServer('Layanan sedang sibuk.', 503))
            .mockResolvedValueOnce({ data: alurPilihan.slice(1, 2), pagination: { total: 1 } });
        renderBagian();
        const dialog = await bukaDialog('Tautkan Alur Surat', 'Tautkan Alur Surat ke Dosir');
        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Layanan sedang sibuk.');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Coba lagi' }));
        expect(await within(dialog).findByRole('button', { name: /Undangan rapat sintetis/ })).toBeInTheDocument();
    });
});
