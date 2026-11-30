import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import DosirDetail from './DosirDetail';

// Tanggal surat di tab Surat Masuk/Keluar memakai nama bulan Indonesia.

const mocks = vi.hoisted(() => ({ getById: vi.fn(), getTimeline: vi.fn() }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'unit-a' }, canWrite: () => true }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/services/dosir.service', () => ({
    default: { getById: mocks.getById, getTimeline: mocks.getTimeline, removeSurat: vi.fn(), addSurat: vi.fn(), update: vi.fn() },
}));
vi.mock('@/services/surat-masuk.service', () => ({ suratMasukService: { getAll: vi.fn() } }));
vi.mock('@/services/surat-keluar.service', () => ({ suratKeluarService: { getAll: vi.fn() } }));

const dosir = {
    id: 'd1', kode: 'QA-001', judul: 'Dosir sintetis', status: 'open', unitKerjaId: 'unit-a',
    createdAt: '2026-09-14T00:00:00.000Z', updatedAt: '2026-09-14T00:00:00.000Z',
    suratMasuk: [{ id: 'sm-1', nomorSurat: 'SM-001/2026', perihal: 'Undangan', dari: 'Kanwil Sintetis', createdAt: '2026-05-10T12:00:00.000Z' }],
    suratKeluar: [{ id: 'sk-1', nomorSurat: 'SK-001/2026', perihal: 'Jawaban', kepada: 'Kanwil Sintetis', createdAt: '2026-08-12T12:00:00.000Z' }],
};

beforeEach(() => {
    mocks.getById.mockReset().mockResolvedValue(dosir);
    mocks.getTimeline.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

const bukaTab = async (nama) => fireEvent.mouseDown(await screen.findByRole('tab', { name: new RegExp(`^${nama}`) }), { button: 0, ctrlKey: false });

function renderPage() {
    return render(
        <MemoryRouter initialEntries={['/dosir/d1']}>
            <Routes><Route path="/dosir/:id" element={<DosirDetail />} /></Routes>
        </MemoryRouter>,
    );
}

it('menulis bulan surat masuk dan surat keluar dalam bahasa Indonesia', async () => {
    renderPage();

    await bukaTab('Surat Masuk');
    expect(await screen.findByText('10 Mei 2026')).toBeInTheDocument();
    expect(screen.queryByText('10 May 2026')).toBeNull();

    await bukaTab('Surat Keluar');
    expect(await screen.findByText('12 Agt 2026')).toBeInTheDocument();
    expect(screen.queryByText('12 Aug 2026')).toBeNull();
});
