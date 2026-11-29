import { afterEach, describe, expect, it, vi } from 'vitest';

// A pdfkit stream error must reject the print promise instead of leaving the
// request waiting for an 'end' event that never comes.
vi.mock('../config/database', () => ({ db: {} }));
vi.mock('../services/penyusutan.service', () => ({
    penyusutanService: {
        findById: vi.fn(async () => ({ nomorBA: 'BA-1', unitKerjaId: 'dir_uji', tanggalUsul: '2026-11-01', items: [] })),
    },
}));

afterEach(() => { vi.restoreAllMocks(); });

const batasWaktu = (ms: number) => new Promise((_resolve, reject) => setTimeout(() => reject(new Error('hang')), ms));

describe('print template pdfkit errors', () => {
    it.each([
        'generateDaftarUsulMusnah',
        'generateDaftarUsulPindah',
        'generateDaftarUsulSerah',
        'generateBeritaAcaraPemusnahan',
        'generateSuratPermohonanPenyerahan',
    ] as const)('%s rejects when the document emits an error', async method => {
        const PDFDocument: any = await (await import('../utils/lazy-libraries')).loadPdfKit();
        vi.spyOn(PDFDocument.prototype, 'end').mockImplementation(function (this: any) {
            setImmediate(() => this.emit('error', new Error('pdfkit gagal')));
            return this;
        });
        const { printTemplateService } = await import('../services/print-template.service');
        const hasil = (printTemplateService as any)[method]('50000000-0000-4000-8000-000000000001');
        await expect(Promise.race([hasil, batasWaktu(2_000)])).rejects.toThrow('pdfkit gagal');
    });
});
