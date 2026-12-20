import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { BarisSuratMasuk } from '../SuratMasukListComponents';

const surat = {
    id: 'a1',
    nomorSurat: '001/UJI/XII/2026',
    tanggalSurat: '2026-12-01',
    perihal: 'Undangan rapat koordinasi',
    dari: 'Bagian Umum',
    sifatSurat: 'biasa',
    isArchived: false,
};

function tampilkan(status) {
    render(
        <MemoryRouter>
            <table>
                <tbody>
                    <BarisSuratMasuk row={{ ...surat, status }} nomor={1} isAdmin={false} tampilkanKolomUnit={false} onAksi={() => {}} />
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
});
