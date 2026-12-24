import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DosirDetail from './DosirDetail';

const mocks = vi.hoisted(() => ({
    canWrite: vi.fn(), toast: vi.fn(), getById: vi.fn(), getTimeline: vi.fn(), listRangkaian: vi.fn(), listArsip: vi.fn(),
}));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'unit-a' }, canWrite: mocks.canWrite }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/services/dosir.service', () => ({
    default: {
        getById: mocks.getById, getTimeline: mocks.getTimeline, removeSurat: vi.fn(), addSurat: vi.fn(), update: vi.fn(),
        listRangkaian: mocks.listRangkaian, addRangkaian: vi.fn(), removeRangkaian: vi.fn(),
        listArsip: mocks.listArsip, addArsip: vi.fn(), removeArsip: vi.fn(),
    },
}));
vi.mock('@/services/surat-masuk.service', () => ({ suratMasukService: { getAll: vi.fn() } }));
vi.mock('@/services/surat-keluar.service', () => ({ suratKeluarService: { getAll: vi.fn() } }));
vi.mock('@/services/rangkaian.service', () => ({ rangkaianService: { list: vi.fn(), lacak: vi.fn() } }));
vi.mock('@/services/arsip.service', () => ({ arsipService: { getAll: vi.fn() } }));

const dosir = {
    id: 'd1', kode: 'QA-001', judul: 'Dosir sintetis', status: 'open', unitKerjaId: 'unit-a',
    createdAt: '2026-09-14T00:00:00.000Z', updatedAt: '2026-09-14T00:00:00.000Z', suratMasuk: [], suratKeluar: [],
};

function renderPage() {
    return render(
        <MemoryRouter initialEntries={['/dosir/d1']}>
            <Routes><Route path="/dosir/:id" element={<DosirDetail />} /></Routes>
        </MemoryRouter>,
    );
}
const bukaTab = async (nama) => fireEvent.mouseDown(await screen.findByRole('tab', { name: nama }), { button: 0, ctrlKey: false });

beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.canWrite.mockReturnValue(true);
    mocks.getById.mockResolvedValue(dosir);
    mocks.getTimeline.mockResolvedValue([]);
    mocks.listRangkaian.mockResolvedValue([{
        masked: false, id: 'rs-1', kode: 'RS-2026-000001', judul: 'Permohonan data sintetis', status: 'aktif', tahun: 2026,
        unitPengolahId: null, unitPengolahNama: null, arsipId: null, nomorBerkas: null, addedAt: '2026-09-14T00:00:00.000Z', notes: null,
    }]);
    mocks.listArsip.mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('memuat tautan alur surat dan berkas arsip hanya saat tabnya dibuka', async () => {
    renderPage();
    expect(await screen.findByRole('tab', { name: 'Kronologi' })).toBeInTheDocument();
    expect(mocks.listRangkaian).not.toHaveBeenCalled();
    expect(mocks.listArsip).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button', { name: 'Tambah Surat' }).length).toBeGreaterThan(0);

    await bukaTab('Alur Surat');
    expect(await screen.findByText('Permohonan data sintetis')).toBeInTheDocument();
    expect(mocks.listRangkaian).toHaveBeenCalledWith('d1');
    expect(mocks.listArsip).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Buka alur surat' })).toHaveAttribute('href', '/surat/lacak?rangkaian=rs-1');
    expect(screen.getByRole('button', { name: 'Tautkan Alur Surat' })).toBeInTheDocument();
    // Tombol tambah surat tidak berlaku di tab tautan.
    expect(screen.queryByRole('button', { name: 'Tambah Surat' })).toBeNull();

    await bukaTab('Berkas Arsip');
    expect(await screen.findByText('Belum ada berkas arsip yang ditautkan ke dosir ini.')).toBeInTheDocument();
    expect(mocks.listArsip).toHaveBeenCalledWith('d1');
    expect(screen.getByRole('button', { name: 'Tautkan Berkas Arsip' })).toBeInTheDocument();
});

it('dosir yang sudah ditutup: tautan tetap terbaca tanpa tombol tautkan atau lepas', async () => {
    mocks.getById.mockResolvedValue({ ...dosir, status: 'closed' });
    renderPage();
    await bukaTab('Alur Surat');
    expect(await screen.findByText('Permohonan data sintetis')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tautkan Alur Surat' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lepas alur surat dari dosir' })).toBeNull();
});

it('tanpa hak tulis di unit dosir: tidak ada tombol tautkan', async () => {
    mocks.canWrite.mockReturnValue(false);
    renderPage();
    await bukaTab('Berkas Arsip');
    await waitFor(() => expect(mocks.listArsip).toHaveBeenCalledWith('d1'));
    expect(screen.queryByRole('button', { name: 'Tautkan Berkas Arsip' })).toBeNull();
});
