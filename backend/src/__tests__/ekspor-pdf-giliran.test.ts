import { afterEach, describe, expect, it, vi } from 'vitest';
import { BARIS_PER_JEDA, jedaTiapBaris, tulisBarisPdf, ukurBarisPdf } from '../services/export-pdf-tabel';
import { pdfDariTabel, type TabelEkspor } from '../services/export-tabel';
import { loadPdfKit } from '../utils/lazy-libraries';

// A PDF export of up to 10,000 rows is built on the request path of a
// function instance that serves other requests at the same time.

const tabel = (jumlah: number): TabelEkspor => ({
    lembar: 'Uji', judul: 'DAFTAR UJI', keterangan: ['Unit Uji'], kolomLentur: 1, total: `Total: ${jumlah} baris`,
    kolom: [{ judul: 'No', lebarExcel: 6, lebarPdf: 30 }, { judul: 'Isi', lebarExcel: 40, lebarPdf: 200, rataKiri: true }],
    baris: Array.from({ length: jumlah }, (_v, i) => [i + 1, `Perihal surat nomor ${i + 1} tentang penataan arsip dinamis`]),
});

afterEach(() => { vi.restoreAllMocks(); });

describe('PDF ekspor memberi giliran ke permintaan lain', () => {
    it(`menyerahkan event loop setiap ${BARIS_PER_JEDA} baris saat baris ditulis`, async () => {
        // Another "request" counts its turns; every text write records how many it has had.
        let putaran = 0;
        let jalan = true;
        const putar = () => { if (!jalan) return; putaran++; setImmediate(putar); };
        setImmediate(putar);
        const PDFDocument = await loadPdfKit();
        const tulisAsli = PDFDocument.prototype.text;
        const saatTulis: number[] = [];
        vi.spyOn(PDFDocument.prototype, 'text').mockImplementation(function (this: PDFKit.PDFDocument, ...args: any[]) {
            saatTulis.push(putaran);
            return (tulisAsli as any).apply(this, args);
        } as any);

        const pdf = await pdfDariTabel(tabel(10 * BARIS_PER_JEDA));
        jalan = false;
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        // Written in one synchronous block, the first and last row would see the same count.
        expect(saatTulis.at(-1)! - saatTulis[0]).toBeGreaterThanOrEqual(9);
    });

    it('jeda hanya pada kelipatan batas, tidak pada baris pertama', async () => {
        const giliran = vi.spyOn(globalThis, 'setImmediate');
        await jedaTiapBaris(0);
        await jedaTiapBaris(1);
        await jedaTiapBaris(BARIS_PER_JEDA - 1);
        expect(giliran).not.toHaveBeenCalled();
        await jedaTiapBaris(BARIS_PER_JEDA);
        await jedaTiapBaris(3 * BARIS_PER_JEDA);
        expect(giliran).toHaveBeenCalledTimes(2);
    });
});

describe('tinggi sel diukur sekali per baris', () => {
    it('menulis baris dengan ukuran yang sudah dihitung, tanpa mengukur ulang', async () => {
        const PDFDocument = await loadPdfKit();
        const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
        doc.font('Helvetica').fontSize(7);
        const tata = { padX: 2, padY: 3, minimal: 15 };
        const sel = ['1', 'Perihal yang cukup panjang sehingga harus dibungkus menjadi beberapa baris di dalam kolomnya', '', 'Selesai'];
        const lebar = [30, 120, 60, 60];
        const ukur = vi.spyOn(doc, 'heightOfString');

        const ukuran = ukurBarisPdf(doc, sel, lebar, tata);
        expect(ukur).toHaveBeenCalledTimes(3);
        expect(ukuran.tinggiSel).toHaveLength(4);
        expect(ukuran.tinggiSel[2]).toBe(0);
        expect(ukuran.tinggi).toBeGreaterThan(tata.minimal);

        ukur.mockClear();
        tulisBarisPdf(doc, sel, lebar, 30, 60, tata, ukuran.tinggi, ukuran.tinggiSel);
        expect(ukur).not.toHaveBeenCalled();
        doc.end();
    });
});
