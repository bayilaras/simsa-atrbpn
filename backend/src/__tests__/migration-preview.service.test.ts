import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const queue: any[] = [];
    const chain: any = {};
    for (const method of ['select', 'from', 'where']) chain[method] = vi.fn(() => chain);
    chain.limit = vi.fn(async () => queue.shift() || []);
    // The surat bulk lookup answers from the same queue as a per-row lookup would.
    const existing = vi.fn(async (keys: unknown[]) => keys.map(() => (queue.shift() || []).length > 0));
    return { chain, queue, existing, masuk: vi.fn(), keluar: vi.fn(), arsip: vi.fn() };
});
const identity = () => vi.importActual<typeof import('../services/surat-import-identity.js')>('../services/surat-import-identity.js');
vi.mock('../config/database', () => ({ db: mocks.chain }));
vi.mock('../services/surat-masuk.service.js', async () => {
    const { suratImportIdentityKey } = await identity();
    return { suratMasukService: { createImported: mocks.masuk,
        importIdentityKey: (data: any) => suratImportIdentityKey('masuk', data), existingImportIdentities: mocks.existing } };
});
vi.mock('../services/surat-keluar.service.js', async () => {
    const { suratImportIdentityKey } = await identity();
    return { suratKeluarService: { createImported: mocks.keluar,
        importIdentityKey: (data: any) => suratImportIdentityKey('keluar', data), existingImportIdentities: mocks.existing } };
});
vi.mock('../services/arsip.service.js', () => ({ arsipService: { create: mocks.arsip } }));
const { migrationService } = await import('../services/migration.service');
const { PESAN_SIFAT_TIDAK_DIKENAL } = await import('../constants/pesan-akses');
const actor = { userId: 'operator-a', userEmail: 'operator@example.test', ipAddress: '127.0.0.1', role: 'admin_unit' };
const types = [
    ['importSuratMasuk', 'masuk', 'Nomor Surat,Tanggal Surat,Perihal,Dari,Kepada', 'SM-1', 'tanggalSurat'],
    ['importSuratKeluar', 'keluar', 'Nomor Surat,Tanggal Surat,Perihal,Dari,Kepada', 'SK-1', 'tanggalSurat'],
    ['importArsip', 'arsip', 'Nomor Berkas,Tanggal,Uraian,Dari,Kepada', 'AR-1', 'tanggalArsip'],
] as const;
const csv = (header: string, number: string, date: string) => `${header}\n${number},${date},Arsip sumber,Unit A,Unit B`;

describe('CSV date fidelity and mutation-free preview', () => {
    beforeEach(() => {
        vi.clearAllMocks(); mocks.queue.length = 0;
        mocks.masuk.mockResolvedValue({ id: 'a' });
        mocks.keluar.mockResolvedValue({ id: 'b' });
        mocks.arsip.mockResolvedValue({ id: 'c' });
    });

    it.each(types)('%s rejects missing, rollover, and trailing-garbage dates without replacement', async (method, create, header, number) => {
        for (const date of ['', '31/02/2026', '29/02/2025', '2026-13-01', '28/08/2026garbage', '28/08/2026 99:00:00']) {
            const result = await migrationService[method](csv(header, number, date), 'unit-a', actor);
            expect(result).toMatchObject({ success: false, imported: 0, skipped: 1 });
            expect(result.rows).toEqual([expect.objectContaining({ row: 2, status: 'invalid', sourceDate: date })]);
            expect(result.errors[0]).toContain(date || 'Tanggal wajib diisi.');
            expect(result.errors[0]).toMatch(/^Baris 2: /);
        }
        expect(mocks[create]).not.toHaveBeenCalled();
        expect(mocks.chain.select).not.toHaveBeenCalled();
    });

    it.each(types)('%s previews leap-day normalization without writes, then revalidates on import', async (method, create, header, number, field) => {
        const source = csv(header, number, '29/02/2024 13:05:02');
        const preview = await migrationService[method](source, 'unit-a', actor, { dryRun: true });
        expect(preview).toMatchObject({ success: true, dryRun: true, imported: 0, valid: 1 });
        expect(preview.rows).toEqual([expect.objectContaining({ row: 2, status: 'valid', sourceDate: '29/02/2024 13:05:02', normalizedDate: '2024-02-29' })]);
        expect(mocks[create]).not.toHaveBeenCalled();
        // A concurrent import can turn a previously valid preview into a duplicate.
        mocks.queue.push([{ id: 'concurrent-record' }]);
        const imported = await migrationService[method](source, 'unit-a', actor);
        expect(imported).toMatchObject({ imported: 0, duplicates: 1 });
        expect(mocks[create]).not.toHaveBeenCalled();
        await migrationService[method](source, 'unit-a', actor);
        expect(mocks[create]).toHaveBeenCalledWith(expect.objectContaining({ [field]: '2024-02-29', tahun: 2024, unitKerjaId: 'unit-a' }), actor);
    });

    it('detects duplicates inside one preview and reports every record', async () => {
        const result = await migrationService.importSuratMasuk([
            'Nomor Surat,Tanggal Surat,Perihal,Dari',
            'SM-1,2026-09-11,Arsip sumber,Unit A',
            'SM-1,2026-09-11,Arsip sumber,Unit A',
            'SM-2,2026-09-11,,Unit A',
        ].join('\n'), 'unit-a', actor, { dryRun: true });
        expect(result).toMatchObject({ imported: 0, valid: 1, duplicates: 1, skipped: 1, success: false });
        expect(result.rows.map(row => [row.row, row.status])).toEqual([[2, 'valid'], [3, 'duplicate'], [4, 'invalid']]);
        expect(mocks.masuk).not.toHaveBeenCalled();
    });

    it('tells numbered incoming letters apart by their sender, inside the file and in the lookup', async () => {
        const result = await migrationService.importSuratMasuk([
            'Nomor Surat,Tanggal Surat,Perihal,Dari',
            'SM-1,2026-09-11,Permohonan A,Instansi A',
            'SM-1,2026-09-12,Permohonan B,Instansi B',
            'SM-1,2026-09-13,Permohonan A lagi,INSTANSI  A',
        ].join('\n'), 'unit-a', actor, { dryRun: true });
        expect(result.rows.map(row => row.status)).toEqual(['valid', 'valid', 'duplicate']);
        expect(mocks.existing.mock.calls[0][0].map((key: { pengirim?: string }) => key.pengirim)).toEqual(['instansi a', 'instansi b', 'instansi a']);
    });

    it.each([true, false])('counts a numbered row without a sender as a repeat of the earlier row of its number (dry run %s)', async dryRun => {
        const result = await migrationService.importSuratMasuk(['Nomor Surat,Tanggal Surat,Perihal,Dari',
            'SM-1,2026-09-11,Permohonan A,Instansi A', 'SM-1,2026-09-12,Tanpa pengirim,', 'SM-1,2026-09-13,Permohonan B,Instansi B',
        ].join('\n'), 'unit-a', actor, { dryRun });
        const ok = dryRun ? 'valid' : 'imported';
        expect(result.rows.map(row => row.status)).toEqual([ok, 'duplicate', ok]);
        expect(mocks.masuk).toHaveBeenCalledTimes(dryRun ? 0 : 2);
    });

    it.each(['', '-'])('imports an unnumbered outgoing letter (%s) through automatic numbering', async number => {
        const source = csv('Nomor Surat,Tanggal Surat,Perihal,Dari,Kepada', number, '2026-09-11');
        const result = await migrationService.importSuratKeluar(source, 'unit-a', actor);
        expect(result).toMatchObject({ success: true, imported: 1, skipped: 0 });
        expect(mocks.keluar).toHaveBeenCalledWith(expect.objectContaining({
            numberingMode: 'auto', nomorSurat: undefined, tanggalSurat: '2026-09-11',
            perihal: 'Arsip sumber', kepada: 'Unit B', unitKerjaId: 'unit-a',
        }), actor);
    });

    it('records the outgoing sifat from the CSV as a form key', async () => {
        const source = 'Nomor Surat,Tanggal Surat,Perihal,Kepada,Sifat Surat\nSK-9,2026-09-11,Arsip sumber,Unit B,Sangat Segera';
        await migrationService.importSuratKeluar(source, 'unit-a', actor);
        expect(mocks.keluar).toHaveBeenCalledWith(expect.objectContaining({ sifatSurat: 'sangat_segera' }), actor);
    });

    it('requests the No column as the letter number and reports one that was replaced', async () => {
        // createImported answers with the number it stored.
        mocks.masuk.mockResolvedValueOnce({ id: 'a', noUrut: 57 }).mockResolvedValueOnce({ id: 'b', noUrut: 58 });
        const masuk = await migrationService.importSuratMasuk([
            'No,Nomor Surat,Tanggal Surat,Perihal,Dari',
            '12,SM-12,2026-09-11,Register lama,Unit A',
            ',SM-13,2026-09-11,Register lama,Unit A',
        ].join('\n'), 'unit-a', actor);
        expect(mocks.masuk.mock.calls.map(([record]) => record.noUrut)).toEqual([12, undefined]);
        expect(masuk.rows.map(row => [row.status, row.message])).toEqual([
            ['imported', 'Nomor agenda sumber 12 sudah dipakai; diberi nomor 57.'],
            ['imported', undefined],
        ]);
        mocks.keluar.mockResolvedValueOnce({ id: 'c', noUrut: 5 });
        const keluar = await migrationService.importSuratKeluar('No,Nomor Surat,Tanggal Surat,Perihal,Kepada\n5,SK-5,2026-09-11,Register keluar,Unit B', 'unit-a', actor);
        expect(mocks.keluar).toHaveBeenCalledWith(expect.objectContaining({ noUrut: 5 }), actor);
        expect(keluar.rows[0]).toMatchObject({ status: 'imported' });
        expect(keluar.rows[0].message).toBeUndefined();
    });

    it('preserves partial-import and failed-critical-audit counts with row diagnostics', async () => {
        mocks.masuk.mockRejectedValueOnce(new Error('audit unavailable')).mockResolvedValueOnce({ id: 'good' });
        const result = await migrationService.importSuratMasuk([
            'Nomor Surat,Tanggal Surat,Perihal,Dari',
            'SM-1,2026-09-11,Arsip satu,Unit A',
            'SM-2,2026-09-11,Arsip dua,Unit A',
        ].join('\n'), 'unit-a', actor);
        expect(result).toMatchObject({ success: false, imported: 1, skipped: 1 });
        expect(result.rows.map(row => row.status)).toEqual(['invalid', 'imported']);
        expect(result.errors[0]).toContain('Terjadi kesalahan pada server');
        expect(JSON.stringify(result)).not.toContain('audit unavailable');
    });

    it.each(['__proto__', 'constructor', 'Perihal,Perihal'])('rejects unsafe or ambiguous CSV headers: %s', async header => {
        const result = await migrationService.importSuratMasuk(`Nomor Surat,Tanggal Surat,${header}\nSM-1,2026-09-11,Arsip`, 'unit-a', actor, { dryRun: true });
        expect(result.success).toBe(false);
        expect(result.errors[0]).toMatch(/Header CSV/);
        expect(mocks.chain.select).not.toHaveBeenCalled();
    });

    it('rejects a batch over 1,000 records before reading or writing database rows', async () => {
        const source = ['Nomor Surat,Tanggal Surat,Perihal,Dari', ...Array.from({ length: 1001 }, (_, index) => `SM-${index},2026-09-11,Arsip,Unit A`)].join('\n');
        const result = await migrationService.importSuratMasuk(source, 'unit-a', actor, { dryRun: true });
        expect(result).toMatchObject({ success: false, imported: 0, rows: [] });
        expect(result.errors[0]).toContain('1.000');
        expect(mocks.chain.select).not.toHaveBeenCalled();
    });

    it.each([['importSuratMasuk', 'masuk'], ['importSuratKeluar', 'keluar']] as const)(
        '%s checks the whole file against recorded letters in one lookup', async (method, create) => {
            const source = ['Nomor Surat,Tanggal Surat,Perihal,Dari,Kepada', 'S-1,2026-09-11,Satu,Unit A,Unit B',
                'S-2,2026-09-11,Dua,Unit A,Unit B', 'S-3,2026-09-11,Tiga,Unit A,Unit B'].join('\n');
            mocks.existing.mockResolvedValueOnce([false, true, false]);
            const result = await migrationService[method](source, 'unit-a', actor);
            expect(result).toMatchObject({ success: true, imported: 2, duplicates: 1 });
            expect(result.rows.map(row => row.status)).toEqual(['imported', 'duplicate', 'imported']);
            expect(mocks.existing).toHaveBeenCalledTimes(1);
            expect(mocks.existing.mock.calls[0][0]).toHaveLength(3);
            expect(mocks[create].mock.calls.map(([record]) => record.perihal)).toEqual(['Satu', 'Tiga']);
            expect(mocks.chain.select).not.toHaveBeenCalled();
        });

    describe('resumable import within a time budget', () => {
        let clock = 0;
        const records = (count: number) => ['Nomor Surat,Tanggal Surat,Perihal,Dari',
            ...Array.from({ length: count }, (_, i) => `SM-${i + 1},2026-09-11,Arsip ${i + 1},Unit A`)];
        const run = (lines: string[], resume: { startRow: number; prefixHash?: string }) => migrationService.importSuratMasuk(
            lines.join('\n'), 'unit-a', actor, { resume: { ...resume, deadlineAt: clock + 25_000 } });
        beforeEach(() => {
            clock = 5_000_000;
            vi.spyOn(Date, 'now').mockImplementation(() => clock);
            // Each canonical write takes ten seconds on this synthetic clock.
            mocks.masuk.mockImplementation(async () => { clock += 10_000; return { id: 'written' }; });
        });
        afterEach(() => { vi.mocked(Date.now).mockRestore(); });

        it('stops once the budget is spent, then continues from the returned record', async () => {
            const first = await run(records(5), { startRow: 0 });
            expect(first).toMatchObject({ success: true, imported: 3, startRow: 0, nextRow: 3 });
            expect(first.rows.map(row => row.row)).toEqual([2, 3, 4]);
            expect(first.prefixHash).toMatch(/^[a-f0-9]{64}$/);
            vi.clearAllMocks();
            const rest = await run(records(5), { startRow: first.nextRow!, prefixHash: first.prefixHash });
            expect(rest).toMatchObject({ success: true, imported: 2, startRow: 3, nextRow: null });
            expect(rest.rows.map(row => [row.row, row.status])).toEqual([[5, 'imported'], [6, 'imported']]);
            expect(mocks.masuk.mock.calls.map(([record]) => record.nomorSurat)).toEqual(['SM-4', 'SM-5']);
        });

        it('refuses to continue when an earlier record of the file changed', async () => {
            const first = await run(records(5), { startRow: 0 });
            const edited = records(5);
            edited[2] = 'SM-2,2026-09-11,Arsip diubah,Unit A';
            vi.clearAllMocks();
            await expect(run(edited, { startRow: first.nextRow!, prefixHash: first.prefixHash })).rejects.toMatchObject({ statusCode: 409 });
            expect(mocks.masuk).not.toHaveBeenCalled();
        });
    });

    it('accepts UTF-8 BOM, quoted delimiters, and embedded newlines on the patched parser', async () => {
        const result = await migrationService.importSuratMasuk('\ufeffNomor Surat,Tanggal Surat,Perihal,Dari\nSM-1,2026-09-11,"Arsip, tanah\nbaris kedua",Unit A', 'unit-a', actor);
        expect(result).toMatchObject({ success: true, imported: 1 });
        expect(mocks.masuk).toHaveBeenCalledWith(expect.objectContaining({ perihal: 'Arsip, tanah\nbaris kedua' }), actor);
    });
});

describe('archive CSV saved by Excel with other regional settings', () => {
    beforeEach(() => { vi.clearAllMocks(); mocks.queue.length = 0; mocks.arsip.mockResolvedValue({ id: 'c' }); });
    const created = () => mocks.arsip.mock.calls.map(([record]) => [record.nomorBerkas, record.tanggalArsip, record.uraianBerkas, record.jenisArsip]);

    it.each([['titik koma', ';'], ['tab', '\t'], ['koma', ',']])('reads the columns separated by %s, taken from the header line', async (_name, delimiter) => {
        const source = [['Nomor Berkas', 'Tanggal', 'Uraian', 'Jenis Arsip'].join(delimiter),
            // Commas in the description outnumber the separators of the data rows.
            ['AR-1', '03/11/2026', delimiter === ',' ? '"Warkah tanah, sertipikat, peta, dan surat ukur"' : 'Warkah tanah, sertipikat, peta, dan surat ukur', 'keluar'].join(delimiter),
            ['AR-2', '4 November 2026', 'Buku tanah', 'masuk'].join(delimiter)].join('\r\n');
        const result = await migrationService.importArsip(source, 'unit-a', actor);
        expect(result).toMatchObject({ success: true, imported: 2, skipped: 0, errors: [] });
        expect(created()).toEqual([
            ['AR-1', '2026-11-03', 'Warkah tanah, sertipikat, peta, dan surat ukur', 'keluar'],
            ['AR-2', '2026-11-04', 'Buku tanah', 'masuk']]);
    });

    it('names the missing columns and the separator instead of rejecting every row for its date', async () => {
        const result = await migrationService.importArsip('Nomor Berkas;Tgl;Keterangan\nAR-1;03/11/2026;Arsip lama', 'unit-a', actor, { dryRun: true });
        expect(result).toMatchObject({ success: false, valid: 0, skipped: 0, rows: [] });
        expect(result.errors).toEqual(['Kolom wajib tidak ditemukan di baris judul: Tanggal atau Tanggal Arsip; Uraian, Uraian Berkas, Deskripsi, atau Perihal. '
            + 'Pemisah kolom yang terbaca: titik koma (;). Periksa judul kolom pada baris pertama CSV.']);
        expect(mocks.chain.select).not.toHaveBeenCalled();
        expect(mocks.arsip).not.toHaveBeenCalled();
    });

    it('reads dates like the surat imports, day first, and rejects each unreadable date in its own row', async () => {
        const source = ['Nomor Berkas;Tanggal;Uraian', 'AR-1;03/11/26;Satu', 'AR-2;11/25/2026;Dua', 'AR-3;3-11-2026;Tiga', 'AR-4;-;Empat'].join('\n');
        const result = await migrationService.importArsip(source, 'unit-a', actor, { dryRun: true });
        expect(result).toMatchObject({ success: false, valid: 2, skipped: 2 });
        expect(result.rows.map(row => [row.row, row.status, row.normalizedDate])).toEqual([
            [2, 'valid', '2026-11-03'], [3, 'invalid', undefined], [4, 'valid', '2026-11-03'], [5, 'invalid', undefined]]);
        expect(result.errors).toEqual([
            'Baris 3: Tanggal "11/25/2026" tampaknya ditulis dengan bulan lebih dulu, sehingga tidak dipakai. '
                + 'Tulis dengan urutan hari, bulan, tahun, misalnya 03/11/2026, 3-11-2026, 3.11.2026, atau 3 November 2026; penulisan 2026-11-03 juga diterima.',
            'Baris 5: Tanggal wajib diisi.']);
        expect(mocks.arsip).not.toHaveBeenCalled();
    });
});

describe('class ceiling of a CSV surat masuk row', () => {
    const rejected = 'Klasifikasi keamanan melebihi kewenangan pengguna. Kelas Rahasia dan Sangat Rahasia hanya dapat ditetapkan oleh Super Admin.';
    const source = ['Nomor Surat,Tanggal Surat,Perihal,Dari,Sifat Surat', 'SM-1,2026-09-11,Biasa,Unit A,Biasa',
        'SM-2,2026-09-11,Rahasia,Unit A,Rahasia', 'SM-3,2026-09-11,Sangat rahasia,Unit A,Sangat Rahasia',
        'SM-4,2026-09-11,Terbatas,Unit A,Terbatas', 'SM-5,2026-09-11,Tanpa sifat,Unit A,'].join('\n');
    beforeEach(() => { vi.clearAllMocks(); mocks.queue.length = 0; mocks.masuk.mockResolvedValue({ id: 'a' }); });

    it.each([true, false])('rejects rows above an Admin Unit Kerja ceiling (dry run %s) and keeps the others', async dryRun => {
        const result = await migrationService.importSuratMasuk(source, 'unit-a', actor, { dryRun });
        const ok = dryRun ? 'valid' : 'imported';
        expect(result).toMatchObject({ success: false, skipped: 2, valid: 3, imported: dryRun ? 0 : 3, duplicates: 0 });
        expect(result.rows.map(row => [row.row, row.status, row.message])).toEqual([
            [2, ok, undefined], [3, 'invalid', rejected], [4, 'invalid', rejected], [5, ok, undefined], [6, ok, undefined]]);
        expect(result.errors).toEqual([`Baris 3: ${rejected}`, `Baris 4: ${rejected}`]);
        // Rejected rows are never looked up or written.
        expect(mocks.existing.mock.calls.flat(2).map((key: any) => key.nomorSurat)).toEqual(['SM-1', 'SM-4', 'SM-5']);
        expect(mocks.masuk.mock.calls.map(([record]) => record.sifatSurat)).toEqual(dryRun ? [] : ['Biasa', 'Terbatas', 'Biasa']);
    });

    it('imports every row for a super admin', async () => {
        const result = await migrationService.importSuratMasuk(source, 'unit-a', { ...actor, role: 'super_admin' });
        expect(result).toMatchObject({ success: true, imported: 5, skipped: 0 });
        expect(mocks.masuk.mock.calls.map(([record]) => record.sifatSurat)).toEqual(['Biasa', 'Rahasia', 'Sangat Rahasia', 'Terbatas', 'Biasa']);
    });
});

describe('sifat that names no class in a CSV surat masuk row', () => {
    const source = ['Nomor Surat,Tanggal Surat,Perihal,Dari,Sifat Surat', 'SM-1,2026-09-11,Satu,Unit A,Konfidensial',
        'SM-2,2026-09-11,Dua,Unit A,-', 'SM-3,2026-09-11,Tiga,Unit A,Amat Segera/Kilat'].join('\n');
    beforeEach(() => { vi.clearAllMocks(); mocks.queue.length = 0; mocks.masuk.mockResolvedValue({ id: 'a' }); });

    it.each([true, false])('rejects the row for a super admin too (dry run %s), and reads "-" as Biasa', async dryRun => {
        const result = await migrationService.importSuratMasuk(source, 'unit-a', { ...actor, role: 'super_admin' }, { dryRun });
        const ok = dryRun ? 'valid' : 'imported';
        expect(result).toMatchObject({ success: false, skipped: 1, valid: 2, imported: dryRun ? 0 : 2 });
        expect(result.rows.map(row => [row.row, row.status, row.message])).toEqual([
            [2, 'invalid', PESAN_SIFAT_TIDAK_DIKENAL], [3, ok, undefined], [4, ok, undefined]]);
        expect(mocks.existing.mock.calls.flat(2).map((key: any) => key.nomorSurat)).toEqual(['SM-2', 'SM-3']);
        expect(mocks.masuk.mock.calls.map(([record]) => record.sifatSurat)).toEqual(dryRun ? [] : ['Biasa', 'Amat Segera/Kilat']);
    });
});

describe('Status of a CSV surat masuk row', () => {
    beforeEach(() => { vi.clearAllMocks(); mocks.queue.length = 0; mocks.masuk.mockResolvedValue({ id: 'a' }); });

    it('accepts only the form statuses and rejects any other value in its own row', async () => {
        const source = ['Nomor Surat,Tanggal Surat,Perihal,Dari,Status', 'SM-1,2026-09-11,Satu,Unit A,sudah_dibalas',
            'SM-2,2026-09-11,Dua,Unit A,', 'SM-3,2026-09-11,Tiga,Unit A,Sudah Dibalas', 'SM-4,2026-09-11,Empat,Unit A,selesai'].join('\n');
        const result = await migrationService.importSuratMasuk(source, 'unit-a', actor);
        expect(result.rows.map(row => [row.row, row.status])).toEqual([
            [2, 'imported'], [3, 'imported'], [4, 'imported'], [5, 'invalid']]);
        expect(result.errors).toEqual(['Baris 5: Status "selesai" tidak dikenal. Isi belum_dibalas atau sudah_dibalas, atau kosongkan.']);
        expect(mocks.masuk.mock.calls.map(([record]) => record.status)).toEqual(['sudah_dibalas', 'belum_dibalas', 'sudah_dibalas']);
    });
});

describe('Jumlah of a CSV archive row', () => {
    beforeEach(() => { vi.clearAllMocks(); mocks.queue.length = 0; mocks.arsip.mockResolvedValue({ id: 'c' }); });

    it('accepts only a whole number from 1 to 10000, empty meaning 1', async () => {
        const source = ['Nomor Berkas;Tanggal;Uraian;Jumlah', 'AR-1;03/11/2026;Satu;12', 'AR-2;03/11/2026;Dua;',
            'AR-3;03/11/2026;Tiga;10000', 'AR-4;03/11/2026;Empat;-3', 'AR-5;03/11/2026;Lima;12abc',
            'AR-6;03/11/2026;Enam;0', 'AR-7;03/11/2026;Tujuh;10001'].join('\n');
        const result = await migrationService.importArsip(source, 'unit-a', actor);
        expect(result.rows.map(row => [row.row, row.status])).toEqual([
            [2, 'imported'], [3, 'imported'], [4, 'imported'], [5, 'invalid'], [6, 'invalid'], [7, 'invalid'], [8, 'invalid']]);
        expect(result.errors[0]).toBe('Baris 5: Jumlah "-3" harus bilangan bulat 1 sampai 10000.');
        expect(mocks.arsip.mock.calls.map(([record]) => record.jumlah)).toEqual([12, 1, 10000]);
    });
});
