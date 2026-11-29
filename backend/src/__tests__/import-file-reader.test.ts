import { describe, expect, it } from 'vitest';
import { PayloadTooLargeError, ValidationError } from '../utils/errors.js';
import {
    IMPORT_FILE_LIMITS, assertImportFileType, decodeCsvText, listImportFileSheets, readImportFile, unpackXlsx,
} from '../services/import-file-reader.js';
import { REGISTER_HEADERS, XLSX_MIME, driveLink, registerWorkbook, repackage, singleSheetWorkbook, upload, zipArchive } from './helpers/import-file-fixtures.js';

const csv = (text: string | Buffer, name = 'register.csv', mime = 'text/csv') =>
    upload(Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8'), name, mime);

describe('XLSX import files', () => {
    it('lists the tabs in workbook order and marks hidden ones', async () => {
        expect(await listImportFileSheets(upload(await registerWorkbook()))).toEqual({
            format: 'xlsx',
            sheets: [{ name: '2026', hidden: false }, { name: '2025', hidden: false }, { name: 'Rekap', hidden: true }],
        });
    });

    it('reads the chosen tab as the rows a Google Sheets CSV export would give', async () => {
        const content = await readImportFile(upload(await registerWorkbook()), '2026');
        expect(content).toMatchObject({ format: 'xlsx', sheet: '2026' });
        expect(content.rows).toEqual([
            // A merged title keeps its text in the first cell only.
            ['REGISTER SURAT KELUAR 2026'],
            REGISTER_HEADERS,
            // Dates (with or without a time) become YYYY-MM-DD; empty cells inside a row stay empty.
            ['1', '87/SK-600/I/2026', '2026-01-05', '2026-01-05', 'Tim peneliti', 'Segera', 'Halaman Ke 3', '', driveLink('a')],
            // A bare Excel serial with a date format, and a hyperlink cell read as its text.
            ['2', '88/SK-600/I/2026', '2026-01-06', '', 'Undangan rapat', 'Biasa', 'Halaman Ke 1', 'file', 'Lihat berkas'],
            // A formula is read as its cached result. Formatted empty rows are not rows.
            ['3', '-', '2026-01-07', '', 'Nota dinas tanpa nomor', 'Penting', '', 'file', driveLink('c')],
        ]);
        // The link target is kept beside the text, by row and column.
        expect(content.links).toEqual([undefined, undefined, undefined, { 8: driveLink('b') }, undefined]);
    });

    it('needs a tab choice when the workbook has several, and never guesses an unknown one', async () => {
        const file = upload(await registerWorkbook());
        await expect(readImportFile(file)).rejects.toThrow('Pilih lembar kerja');
        await expect(readImportFile(file, '2024')).rejects.toThrow('Lembar kerja "2024" tidak ditemukan');
        expect((await readImportFile(file, 'Rekap')).rows).toEqual([['Jumlah', '3']]);
        const single = upload(await singleSheetWorkbook(sheet => sheet.addRow(['a'])));
        expect(await readImportFile(single)).toMatchObject({ sheet: 'Data', rows: [['a']] });
    });

    it('reads the text of links, rich text, booleans and errors, and the web address of links', async () => {
        const file = upload(await singleSheetWorkbook(sheet => {
            sheet.addRow([
                { formula: `HYPERLINK("${driveLink('h')}","buka")`, result: 'buka' },
                { richText: [{ text: 'Surat ' }, { font: { bold: true }, text: 'penting' }] },
                true,
                { error: '#N/A' },
                { formula: 'HYPERLINK("#Rekap!A1","lokal")', result: 'lokal' },
                { text: 'surel', hyperlink: 'mailto:tu@example.test' },
                // A computed target is never cut short at its first literal.
                { formula: 'HYPERLINK("https://drive.google.com/open?id="&A1,"Buka")', result: 'Buka' },
                { formula: 'HYPERLINK("https://x.example/a""b", "kutip")', result: 'kutip' },
            ]);
        }));
        const content = await readImportFile(file);
        expect(content.rows).toEqual([['buka', 'Surat penting', 'TRUE', '#N/A', 'lokal', 'surel', 'Buka', 'kutip']]);
        expect(content.links).toEqual([{ 0: driveLink('h'), 7: 'https://x.example/a"b' }]);
    });

    it('reads the target of a HYPERLINK formula shared down a column', async () => {
        const file = upload(await singleSheetWorkbook(sheet => {
            sheet.getCell('A1').value = { formula: `HYPERLINK("${driveLink('s')}","buka")`, result: 'buka', shareType: 'shared', ref: 'A1:A2' } as never;
            sheet.getCell('A2').value = { sharedFormula: 'A1', result: 'buka' } as never;
        }));
        expect((await readImportFile(file)).links).toEqual([{ 0: driveLink('s') }, { 0: driveLink('s') }]);
    });

    it('accepts 1,005 filled rows and rejects one more', async () => {
        const rows = (count: number) => singleSheetWorkbook(sheet => { for (let i = 1; i <= count; i++) sheet.addRow([i]); });
        expect((await readImportFile(upload(await rows(IMPORT_FILE_LIMITS.rows)))).rows).toHaveLength(1_005);
        await expect(readImportFile(upload(await rows(IMPORT_FILE_LIMITS.rows + 1)))).rejects.toThrow(PayloadTooLargeError);
    });

    it('rejects a value beyond 64 columns and a cell over 16 KiB, but not empty formatting', async () => {
        const wide = upload(await singleSheetWorkbook(sheet => { sheet.getCell(1, 65).value = 'catatan'; }));
        await expect(readImportFile(wide)).rejects.toThrow('64 kolom');
        const formatted = upload(await singleSheetWorkbook(sheet => { sheet.getCell(1, 1).value = 'a'; sheet.getCell(1, 200).numFmt = '@'; }));
        expect((await readImportFile(formatted)).rows).toEqual([['a']]);
        const long = upload(await singleSheetWorkbook(sheet => { sheet.getCell(1, 1).value = 'x'.repeat(16 * 1024 + 1); }));
        await expect(readImportFile(long)).rejects.toThrow('16 KiB');
    });

    it('skips data validations instead of expanding a whole-sheet range', async () => {
        const parts = unpackXlsx(await singleSheetWorkbook(sheet => sheet.addRow(['Nomor Surat'])));
        const sheetXml = parts.get('xl/worksheets/sheet1.xml')!.toString('utf8').replace('</sheetData>',
            '</sheetData><dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="A1:XFD1048576"><formula1>"a,b"</formula1></dataValidation></dataValidations>');
        const file = upload(repackage(parts, { 'xl/worksheets/sheet1.xml': sheetXml }));
        expect((await readImportFile(file)).rows).toEqual([['Nomor Surat']]);
    }, 10_000);

    it('skips column formats instead of creating every column they claim to reach', async () => {
        const parts = unpackXlsx(await singleSheetWorkbook(sheet => sheet.addRow(['Nomor Surat'])));
        const sheetXml = parts.get('xl/worksheets/sheet1.xml')!.toString('utf8').replace('<sheetData',
            '<cols><col min="1" max="50000000" width="12" customWidth="1"/></cols><sheetData');
        const file = upload(repackage(parts, { 'xl/worksheets/sheet1.xml': sheetXml }));
        expect((await readImportFile(file)).rows).toEqual([['Nomor Surat']]);
    }, 10_000);
});

describe('XLSX packages are checked before exceljs reads them', () => {
    const parts = async () => unpackXlsx(await singleSheetWorkbook(sheet => sheet.addRow(['a'])));

    it('rejects an encrypted workbook or an old .xls saved under .xlsx', async () => {
        const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(512)]);
        await expect(readImportFile(upload(ole))).rejects.toThrow('kata sandi');
    });

    it.each([
        ['a VBA project', { 'xl/vbaProject.bin': Buffer.from('macro') }],
        ['an Excel 4.0 macro sheet', { 'xl/macrosheets/sheet1.xml': '<xm:macrosheet/>' }],
    ])('rejects a workbook containing %s', async (_case, changes) => {
        await expect(readImportFile(upload(repackage(await parts(), changes)))).rejects.toThrow('makro');
    });

    it.each([
        ['application/vnd.ms-excel.sheet.macroEnabled.main+xml', 'makro'],
        ['application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml', 'templat'],
    ])('rejects the workbook content type %s', async (type, message) => {
        const original = (await parts()).get('[Content_Types].xml')!.toString('utf8');
        const types = original.replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', type);
        await expect(readImportFile(upload(repackage(await parts(), { '[Content_Types].xml': types })))).rejects.toThrow(message);
    });

    it('rejects a package without a workbook', async () => {
        await expect(readImportFile(upload(repackage(await parts(), { 'xl/workbook.xml': null })))).rejects.toThrow('bukan buku kerja XLSX');
    });

    it('rejects encrypted entries and unsupported compression', async () => {
        await expect(readImportFile(upload(zipArchive([{ name: '[Content_Types].xml', data: 'x', flags: 1 }])))).rejects.toThrow(ValidationError);
        const bzip = zipArchive([{ name: '[Content_Types].xml', data: 'x', store: true }]);
        bzip.writeUInt16LE(12, 8); bzip.writeUInt16LE(12, bzip.indexOf(Buffer.from('504b0102', 'hex')) + 10);
        await expect(readImportFile(upload(bzip))).rejects.toThrow(ValidationError);
    });

    it.each([
        ['./[Content_Types].xml'], ['/xl/workbook2.xml'], ['xl//styles2.xml'], ['xl/../xl/workbook.xml'], ['xl/workböök.xml'],
    ])('rejects the part name %j, which JSZip would rename', async name => {
        const archive = zipArchive([...await parts()].map(([part, data]) => ({ name: part, data })).concat({ name, data: '<x/>' }));
        await expect(readImportFile(upload(archive))).rejects.toThrow('bukan XLSX');
    });

    it('rejects a Unicode Path extra field, which JSZip would read as the name', async () => {
        const unicodePath = Buffer.concat([Buffer.from([0x75, 0x70, 9, 0, 1]), Buffer.alloc(4), Buffer.from('a.xml')]);
        const archive = zipArchive([...await parts()].map(([name, data]) => ({ name, data }))
            .concat({ name: 'docProps/custom.xml', data: '<x/>', extra: unicodePath }));
        await expect(readImportFile(upload(archive))).rejects.toThrow('bukan XLSX');
    });

    it('rejects a central directory that does not end at the end record', async () => {
        const archive = zipArchive([...await parts()].map(([name, data]) => ({ name, data })));
        const end = archive.length - 22;
        // Shifting the declared directory leaves a gap JSZip would "correct" by moving every offset.
        const shifted = Buffer.from(archive);
        shifted.writeUInt32LE(archive.readUInt32LE(end + 16) - 4, end + 16);
        await expect(readImportFile(upload(shifted))).rejects.toThrow('bukan XLSX');
        // An entry hidden after the declared count.
        const undercounted = Buffer.from(archive);
        undercounted.writeUInt16LE(archive.readUInt16LE(end + 8) - 1, end + 8);
        undercounted.writeUInt16LE(archive.readUInt16LE(end + 10) - 1, end + 10);
        await expect(readImportFile(upload(undercounted))).rejects.toThrow('bukan XLSX');
    });

    it('rejects a part that inflates beyond its declared size', async () => {
        const lying = zipArchive([...await parts()].map(([name, data]) => ({ name, data }))
            .concat({ name: 'xl/media/image1.png', data: Buffer.alloc(8 * 1024 * 1024), declaredSize: 1024 }));
        await expect(readImportFile(upload(lying))).rejects.toThrow(ValidationError);
    });

    it('rejects a package that unpacks beyond the limit or has too many parts or tabs', async () => {
        const big = repackage(await parts(), { 'xl/media/image1.png': Buffer.alloc(IMPORT_FILE_LIMITS.unpackedBytes + 1) });
        await expect(readImportFile(upload(big))).rejects.toThrow(PayloadTooLargeError);
        const many = Object.fromEntries(Array.from({ length: IMPORT_FILE_LIMITS.zipEntries }, (_v, i) => [`docProps/custom${i}.xml`, '<x/>']));
        await expect(readImportFile(upload(repackage(await parts(), many)))).rejects.toThrow(PayloadTooLargeError);
        const tabs = Object.fromEntries(Array.from({ length: IMPORT_FILE_LIMITS.sheets }, (_v, i) => [`xl/worksheets/sheet${i + 2}.xml`, '<worksheet/>']));
        await expect(readImportFile(upload(repackage(await parts(), tabs)))).rejects.toThrow('100 lembar');
    });

    // exceljs creates an object for every cell a merge or a defined name covers, and checks each merge
    // against every earlier one, while it reads the package: a few-KB file could exhaust the function.
    const SHEET = 'xl/worksheets/sheet1.xml';
    const withMerges = async (refs: string[]) => {
        const all = await parts();
        const xml = all.get(SHEET)!.toString('utf8').replace('</sheetData>',
            `</sheetData><mergeCells count="${refs.length}">${refs.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`);
        return upload(repackage(all, { [SHEET]: xml }));
    };
    const withDefinedNames = async (names: string) => {
        const all = await parts();
        const xml = all.get('xl/workbook.xml')!.toString('utf8').replace('</sheets>', `</sheets><definedNames>${names}</definedNames>`);
        return upload(repackage(all, { 'xl/workbook.xml': xml }));
    };

    it('reads a workbook whose merges and defined names stay within the limits', async () => {
        const merges = Array.from({ length: IMPORT_FILE_LIMITS.merges }, (_v, i) => `A${i + 2}:B${i + 2}`);
        expect((await readImportFile(await withMerges(merges))).rows).toEqual([['a']]);
        const filter = await withDefinedNames('<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Data!$A$1:$H$1005</definedName>'
            + '<definedName name="Daftar">\'Data\'!$A$2:$A$1000,Data!$C$1</definedName>');
        expect((await readImportFile(filter)).rows).toEqual([['a']]);
    }, 10_000);

    it.each([
        ['a merge over a large range', ['A1:CV10000']],
        ['a merge written with character references', ['A1:CV&#49;0000']],
        ['many small merges', Array.from({ length: IMPORT_FILE_LIMITS.merges + 1 }, (_v, i) => `A${i + 2}:B${i + 2}`)],
    ])('rejects %s before exceljs reads the package', async (_case, refs) => {
        await expect(readImportFile(await withMerges(refs))).rejects.toThrow('sel gabungan');
    }, 10_000);

    it.each([
        ['a large range', '<definedName name="Semua">Data!$A$1:$CV$10000</definedName>'],
        ['character references', '<definedName name="Semua">Data!&#36;A&#36;1:&#36;CV&#36;10000</definedName>'],
        ['ranges split across several names', Array.from({ length: 3 }, (_v, i) => `<definedName name="N${i}">Data!$A$1:$Z$2000</definedName>`).join('')],
    ])('rejects a defined name over %s before exceljs reads the package', async (_case, names) => {
        await expect(readImportFile(await withDefinedNames(names))).rejects.toThrow('nama rentang');
    }, 10_000);

    it.each([['A1:'], ['A1:XFD1048577'], ['R1C1']])('rejects the merge reference %j as a damaged file', async ref => {
        await expect(readImportFile(await withMerges([ref]))).rejects.toThrow('rusak');
    });

    it('rejects a file that is not a ZIP package or not readable as a workbook', async () => {
        await expect(readImportFile(upload(Buffer.from('Nomor Surat,Hal\n1,a')))).rejects.toThrow('bukan XLSX');
        const broken = repackage(await parts(), { 'xl/workbook.xml': '<workbook' });
        await expect(readImportFile(upload(broken))).rejects.toThrow(ValidationError);
    });
});

describe('CSV import files', () => {
    it('reads a comma-separated UTF-8 file with a byte order mark', async () => {
        const content = await readImportFile(csv('﻿Nomor Surat,Hal\n"1/A","Rapat, koordinasi"\n'));
        expect(content).toEqual({ format: 'csv', sheets: [], sheet: null, rows: [['Nomor Surat', 'Hal'], ['1/A', 'Rapat, koordinasi']], links: [] });
    });

    it('reads the semicolon list separator Excel uses in Indonesian regional settings', async () => {
        const text = [
            'REGISTER SURAT KELUAR 2026;;;;;;;;',
            REGISTER_HEADERS.join(';'),
            `1;87/SK-600/I/2026;05/01/2026;05/01/2026 15:12;Tim peneliti, tahap 1;Segera;Halaman Ke 3;;${driveLink('a')}`,
        ].join('\r\n');
        expect((await readImportFile(csv(text))).rows).toEqual([
            ['REGISTER SURAT KELUAR 2026', '', '', '', '', '', '', '', ''],
            REGISTER_HEADERS,
            ['1', '87/SK-600/I/2026', '05/01/2026', '05/01/2026 15:12', 'Tim peneliti, tahap 1', 'Segera', 'Halaman Ke 3', '', driveLink('a')],
        ]);
    });

    it('reads a tab-separated file', async () => {
        expect((await readImportFile(csv('Nomor Surat\tHal\n1/A\tRapat, koordinasi'))).rows).toEqual([['Nomor Surat', 'Hal'], ['1/A', 'Rapat, koordinasi']]);
    });

    it('reads a Windows-1252 file saved as plain "CSV (Comma delimited)"', async () => {
        const bytes = Buffer.concat([Buffer.from('Nomor Surat;Hal\n1/A;Rapat '), Buffer.from([0x96]), Buffer.from(' tahap 2')]);
        expect((await readImportFile(csv(bytes))).rows[1]).toEqual(['1/A', 'Rapat – tahap 2']);
    });

    it('decodes the text of any CSV upload without its byte order mark, also when the bytes are not UTF-8', () => {
        expect(decodeCsvText(Buffer.from('﻿Uraian;Tanggal', 'utf8'))).toBe('Uraian;Tanggal');
        const windows = Buffer.concat([Buffer.from('efbbbf', 'hex'), Buffer.from('Arsip '), Buffer.from([0x96]), Buffer.from(' lama')]);
        expect(decodeCsvText(windows)).toBe('Arsip – lama');
    });

    it('rejects binary content and a workbook saved with a .csv name', async () => {
        await expect(readImportFile(csv(Buffer.from('N\u0000o\u0000', 'latin1')))).rejects.toThrow('CSV UTF-8');
        await expect(readImportFile(csv(await registerWorkbook()))).rejects.toThrow('.xlsx');
    });

    it('ignores the empty cells and records Excel pads a CSV with up to the formatted range', async () => {
        const padding = ','.repeat(79);
        const text = ['Nomor Surat,Hal' + padding.slice(1), '1/A,Rapat' + padding.slice(1), ...Array(1_500).fill(padding)].join('\r\n');
        expect((await readImportFile(csv(text))).rows).toEqual([
            ['Nomor Surat', 'Hal', ...Array(62).fill('')],
            ['1/A', 'Rapat', ...Array(62).fill('')],
        ]);
    });

    it('applies the row limit of the Google Sheets import', async () => {
        const rows = ['Nomor Surat,Hal', ...Array.from({ length: IMPORT_FILE_LIMITS.rows }, (_v, i) => `${i},a`)].join('\n');
        await expect(readImportFile(csv(rows))).rejects.toThrow(PayloadTooLargeError);
    });
});

describe('import file type', () => {
    it.each([
        ['register.csv', 'text/csv', 'csv'], ['REGISTER.CSV', 'application/vnd.ms-excel', 'csv'], ['register.csv', 'text/plain', 'csv'],
        ['register.xlsx', XLSX_MIME, 'xlsx'], ['register.xlsx', 'application/octet-stream', 'xlsx'], ['register.xlsx', 'application/x-zip-compressed', 'xlsx'],
    ])('accepts %s sent as %s', (name, mime, format) => {
        expect(assertImportFileType(name, mime)).toBe(format);
    });

    it.each([
        ['register.xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12'], ['register.xls', 'application/vnd.ms-excel'],
        ['register.ods', 'application/vnd.oasis.opendocument.spreadsheet'], ['register.xlsx', 'text/csv'],
        ['register.csv', XLSX_MIME], ['register.xlsx.exe', 'application/octet-stream'],
    ])('rejects %s sent as %s', (name, mime) => {
        expect(() => assertImportFileType(name, mime)).toThrow(ValidationError);
    });

    it('rejects an empty or oversized file before reading it', async () => {
        await expect(readImportFile(csv(Buffer.alloc(0)))).rejects.toThrow('kosong');
        await expect(readImportFile(csv(Buffer.alloc(IMPORT_FILE_LIMITS.bytes + 1, 0x61)))).rejects.toThrow(PayloadTooLargeError);
    });
});
