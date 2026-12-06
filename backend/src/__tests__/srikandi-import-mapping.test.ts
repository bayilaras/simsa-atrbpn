import { describe, expect, it } from 'vitest';
import { resolveSheetMapping } from '../services/google-sheets-import-mapping.js';

describe('Pemetaan header ekspor SRIKANDI pada impor CSV/XLSX', () => {
    it('mengenali header register naskah masuk ekspor SRIKANDI secara otomatis', () => {
        const rows = [
            [
                'No. Agenda',
                'Nomor Naskah',
                'Tanggal Naskah',
                'Tanggal Registrasi',
                'Jenis Naskah Dinas',
                'Sifat Naskah',
                'Instansi Pengirim',
                'Tujuan Naskah',
                'Hal Naskah',
            ],
            [
                '12',
                'B/012/SRIKANDI/XII/2026',
                '01/12/2026',
                '02/12/2026',
                'Surat Dinas',
                'Biasa',
                'Kementerian ATR/BPN',
                'Direktur Jenderal PTPP',
                'Undangan Rapat Koordinasi',
            ],
        ];

        const resolved = resolveSheetMapping(rows, 'surat-masuk');
        expect(resolved.headerRowIndex).toBe(0);
        expect(resolved.columnMap).toEqual({
            noUrut: 0,
            nomorSurat: 1,
            tanggalSurat: 2,
            tanggalDiterima: 3,
            jenisSurat: 4,
            sifatSurat: 5,
            dari: 6,
            kepada: 7,
            perihal: 8,
        });
    });

    it('mengenali header register naskah keluar ekspor SRIKANDI secara otomatis', () => {
        const rows = [
            [
                'Nomor Naskah Dinas',
                'Tanggal Naskah Dinas',
                'Jenis Naskah Dinas',
                'Sifat Naskah Dinas',
                'Unit Tujuan',
                'Perihal Naskah',
                'Kode Klasifikasi Arsip',
            ],
            [
                'ND-045/DJ-PTPP/XII/2026',
                '03/12/2026',
                'Nota Dinas',
                'Biasa',
                'Sekretaris Direktorat Jenderal',
                'Laporan Evaluasi Triwulan',
                'OT.01',
            ],
        ];

        const resolved = resolveSheetMapping(rows, 'surat-keluar');
        expect(resolved.headerRowIndex).toBe(0);
        expect(resolved.columnMap).toEqual({
            nomorSurat: 0,
            tanggalSurat: 1,
            naskahDinas: 2,
            sifatSurat: 3,
            kepada: 4,
            perihal: 5,
            klasifikasiKode: 6,
        });
    });
});
