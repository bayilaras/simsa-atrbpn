import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { BarisSuratMasuk, SuratMasukStatsSection } from '../SuratMasukListComponents';
import { StatusSidebar } from '../StatusSidebar';
import { tanggalHariIniJakarta } from '@/lib/format-tanggal';

const surat = {
    id: 'a1',
    nomorSurat: '001/UJI/XII/2026',
    tanggalSurat: '2026-12-01',
    perihal: 'Undangan rapat koordinasi',
    dari: 'Bagian Umum',
    sifatSurat: 'biasa',
    isArchived: false,
};

/** Tanggal `YYYY-MM-DD` sekian hari sebelum hari ini (WIB). */
function hariLalu(jumlah) {
    const [tahun, bulan, hari] = tanggalHariIniJakarta().split('-').map(Number);
    return new Date(Date.UTC(tahun, bulan - 1, hari - jumlah)).toISOString().slice(0, 10);
}

function tampilkan(status, sedangDiproses, tambahan = {}) {
    render(
        <MemoryRouter>
            <table>
                <tbody>
                    <BarisSuratMasuk row={{ ...surat, status, sedangDiproses, ...tambahan }} nomor={1} isAdmin={false} tampilkanKolomUnit={false} onAksi={() => {}} />
                </tbody>
            </table>
        </MemoryRouter>,
    );
    return screen.getByRole('row');
}

describe('BarisSuratMasuk: warna status tindak lanjut', () => {
    it('surat yang belum ditindaklanjuti bertanda merah', () => {
        const baris = tampilkan('belum_dibalas');

        expect(baris).toHaveAttribute('data-tindak-lanjut', 'belum');
        expect(screen.getByText('Belum Diproses')).toHaveAttribute('data-variant', 'danger');
    });

    it('surat yang sudah ditindaklanjuti bertanda hijau', () => {
        const baris = tampilkan('sudah_dibalas');

        expect(baris).toHaveAttribute('data-tindak-lanjut', 'sudah');
        expect(screen.getByText('Sudah Dibalas')).toHaveAttribute('data-variant', 'success');
    });

    it('status kosong (surat lama) dianggap belum ditindaklanjuti', () => {
        const baris = tampilkan(null);

        expect(baris).toHaveAttribute('data-tindak-lanjut', 'belum');
        expect(screen.getByText('Belum Diproses')).toHaveAttribute('data-variant', 'danger');
    });

    it('surat yang sudah didisposisikan atau ditindaklanjuti tetapi belum selesai bertanda kuning', () => {
        const baris = tampilkan('belum_dibalas', true);

        expect(baris).toHaveAttribute('data-tindak-lanjut', 'proses');
        expect(screen.getByText('Sedang Diproses')).toHaveAttribute('data-variant', 'warning');
    });

    it('surat yang sudah dibalas tetap hijau walau penanda proses ikut terkirim', () => {
        const baris = tampilkan('sudah_dibalas', true);

        expect(baris).toHaveAttribute('data-tindak-lanjut', 'sudah');
        expect(screen.queryByText('Sedang Diproses')).not.toBeInTheDocument();
    });

    it('penanda proses yang bukan true (jawaban server lama) dibaca sebagai belum', () => {
        expect(tampilkan('belum_dibalas', 'true')).toHaveAttribute('data-tindak-lanjut', 'belum');
    });
});

describe('umur surat di daftar dan detail', () => {
    it('surat yang belum selesai menampilkan sudah berapa hari menunggu sejak diterima', () => {
        const baris = tampilkan('belum_dibalas', false, { tanggalSurat: hariLalu(30), tanggalDiterima: hariLalu(12) });

        expect(baris.querySelector('[data-umur-surat]')).toHaveTextContent('Sudah 12 hari');
    });

    it('tanpa tanggal diterima dihitung dari tanggal surat; surat hari ini ditandai baru', () => {
        const baris = tampilkan('belum_dibalas', true, { tanggalSurat: hariLalu(0), tanggalDiterima: null });

        expect(baris.querySelector('[data-umur-surat]')).toHaveTextContent('Baru hari ini');
    });

    it('surat yang sudah dibalas tidak diberi umur', () => {
        const baris = tampilkan('sudah_dibalas', false, { tanggalSurat: hariLalu(40) });

        expect(baris.querySelector('[data-umur-surat]')).toBeNull();
    });

    it('kotak status di halaman detail memuat umur yang sama', () => {
        const { container } = render(
            <MemoryRouter>
                <StatusSidebar surat={{ ...surat, unitKerjaId: '', aksesMelalui: 'peserta', aksiDiizinkan: [], status: 'belum_dibalas', tanggalSurat: hariLalu(9), tanggalDiterima: hariLalu(7) }} isAdmin={false} />
            </MemoryRouter>,
        );

        expect(container.querySelector('[data-umur-surat]')).toHaveTextContent('Sudah 7 hari');
    });
});

describe('kartu Perlu Tindakan', () => {
    const stats = { total: 12, belumDibalas: 7, sudahDibalas: 5, diarsipkan: 3 };

    it('memecah surat yang belum selesai menjadi belum diproses dan sedang diproses', () => {
        render(<SuratMasukStatsSection stats={{ ...stats, sedangDiproses: 2 }} statsLoading={false} onRetryStats={() => {}} />);

        const rincian = screen.getByText(/belum diproses/);
        expect(rincian).toHaveTextContent('5 belum diproses · 2 sedang diproses');
    });

    it('tanpa hitungan dari server (jawaban lama) rincian tidak ditampilkan', () => {
        render(<SuratMasukStatsSection stats={stats} statsLoading={false} onRetryStats={() => {}} />);

        expect(screen.getByText('7')).toBeInTheDocument();
        expect(screen.queryByText(/sedang diproses/)).not.toBeInTheDocument();
    });
});

describe('kotak status di halaman detail', () => {
    const detail = { ...surat, unitKerjaId: '', aksesMelalui: 'peserta', aksiDiizinkan: [] };
    const kotak = (tambahan) => {
        const { container } = render(
            <MemoryRouter>
                <StatusSidebar surat={{ ...detail, ...tambahan }} isAdmin={false} />
            </MemoryRouter>,
        );
        return container.querySelector('[data-tindak-lanjut]');
    };

    it.each([
        ['belum', { status: 'belum_dibalas' }, 'Belum Dibalas'],
        ['proses', { status: 'belum_dibalas', sedangDiproses: true }, 'Sedang Diproses'],
        ['sudah', { status: 'sudah_dibalas', sedangDiproses: true }, 'Sudah Dibalas'],
    ])('keadaan %s', (keadaan, tambahan, label) => {
        const elemen = kotak(tambahan);

        expect(elemen).toHaveAttribute('data-tindak-lanjut', keadaan);
        expect(elemen).toHaveTextContent(label);
    });
});
