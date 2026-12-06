import { parse } from 'csv-parse/sync';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../config/database.js';
import { arsip as arsipTable } from '../db/schema/arsip.js';
import { storageLocations } from '../db/schema/storage-locations.js';
import { suratMasukService } from './surat-masuk.service.js';
import { tanggalDiterimaImpor } from './tanggal-diterima.js';
import { suratKeluarService } from './surat-keluar.service.js';
import { arsipService } from './arsip.service.js';
import type { CriticalAuditContext } from './audit-log.service.js';
import { ValidationError } from '../utils/errors.js';
import { publicErrorResponse } from '../utils/public-error.js';
import { currentRequestId } from '../utils/request-context.js';
import { createLogger } from '../utils/logger.js';
import { DuplicateSuratImportError, sameImportIdentity, type SuratImportIdentityKey } from './surat-import-identity.js';
import { assertImportResumable, importPrefixHash, type ImportResume } from './import-resume.js';
import { normalizeSifatSurat, sifatSuratMasukSumber } from './sifat-surat.js';
import { assertImportedKelasSuratMasuk, assertSifatSuratMasukDapatDisimpan, type ImportAuditContext } from './import-plafon-kelas.js';
import { parseImportDate } from './import-tanggal.js';
import { catatanNomorUrutImpor, nomorUrutSumber } from './surat-nomor-urut.js';
import { sanitizeMultiBaris, sanitizeSatuBaris } from '../middlewares/sanitize.middleware.js';
import { SECURITY_CLASSES, normalizeSecurityClassification } from './access/visibility-spec.js';
import { isAllowedForClassification } from './record-access.service.js';
import { ForbiddenError } from '../utils/errors.js';
import { PESAN_KELAS_MELEBIHI_KEWENANGAN, PESAN_SIFAT_TIDAK_DIKENAL } from '../constants/pesan-akses.js';

const log = createLogger('MigrationService');

interface ImportOptions {
    dryRun?: boolean;
    /** Import records from resume.startRow and start none after resume.deadlineAt. */
    resume?: ImportResume;
}
interface ImportRowResult {
    /** CSV record number, including the header as record 1. */
    row: number;
    status: 'valid' | 'imported' | 'duplicate' | 'invalid';
    sourceDate: string;
    normalizedDate?: string;
    message?: string;
}
interface ImportResult {
    success: boolean;
    imported: number;
    skipped: number;
    duplicates: number;
    errors: string[];
    dryRun: boolean;
    valid: number;
    rows: ImportRowResult[];
    /** Resumable imports only: rows and counts cover records startRow..nextRow-1 (or to the end). */
    startRow?: number;
    /** The record to continue from, or null when the file is finished. */
    nextRow?: number | null;
    /** Send back with nextRow; proves the records before it are unchanged. */
    prefixHash?: string;
}
interface CsvRow { [key: string]: string | undefined }
interface ArsipImportKey {
    unitKerjaId: string;
    numbered: boolean;
    tahun: number;
    nomorBerkas: string;
    tanggalArsip: string;
    uraianBerkas: string;
    jenisArsip: string;
}

type PreparedImport = {
    identity: string;
    /** A string result is the record's note, such as a replaced source number. */
    create: () => Promise<unknown>;
} & (
    /** The canonical surat identity, looked up for the whole file in one query. */
    | { key: SuratImportIdentityKey }
    /** Arsip identity, looked up for the whole file in batch queries. */
    | { arsipKey: ArsipImportKey }
    /** Records without a canonical import identity are looked up one by one. */
    | { exists: () => PromiseLike<{ id: string }[]> }
);
type PreparedRecord = { diagnostic: ImportRowResult } & ({ item: PreparedImport } | { error: unknown });
const IMPORT_ROW_LIMIT = 1_000;
const MAX_RECORD_SIZE = 64 * 1024;

/** The column titles an import reads exactly; a row is read by these titles only. */
interface CsvColumns {
    /** Titles of the date column; the first one filled in a row is used. */
    date: string[];
    /** Every other column no row can be imported without, each as its accepted titles. */
    required: string[][];
}

type CsvDelimiter = ',' | ';' | '\t';
const CSV_DELIMITERS: readonly CsvDelimiter[] = [',', ';', '\t'];
const DELIMITER_NAMES: Record<CsvDelimiter, string> = { ',': 'koma (,)', ';': 'titik koma (;)', '\t': 'tab' };

/**
 * The separator of the header line. Excel writes CSV with the list separator
 * of the regional settings, which is ";" in Indonesia. The separator used
 * most outside quotes in the header line wins and a tie keeps ","; commas in
 * the descriptions below never outvote it.
 */
function headerDelimiter(text: string): CsvDelimiter {
    const counts = new Map<string, number>(CSV_DELIMITERS.map(delimiter => [delimiter, 0]));
    let quoted = false;
    for (let i = 0; i < text.length && i < MAX_RECORD_SIZE; i++) {
        const char = text[i];
        if (char === '"') quoted = !quoted;
        else if (!quoted && (char === '\n' || char === '\r')) break;
        else if (!quoted && counts.has(char)) counts.set(char, counts.get(char)! + 1);
    }
    return CSV_DELIMITERS.reduce((best, delimiter) => counts.get(delimiter)! > counts.get(best)! ? delimiter : best);
}

/** "A atau B", "A, B, atau C". */
function alternatives(titles: string[]): string {
    return titles.length < 3 ? titles.join(' atau ') : `${titles.slice(0, -1).join(', ')}, atau ${titles.at(-1)}`;
}

function csvHeaders(headers: string[]): string[] {
    const seen = new Set<string>();
    for (const header of headers) {
        if (!header || ['__proto__', 'prototype', 'constructor'].includes(header) || seen.has(header)) {
            throw new ValidationError('Header CSV harus unik, tidak kosong, dan tidak memakai nama properti internal.');
        }
        seen.add(header);
    }
    return headers;
}

/** The calendar date of a row, read like the surat imports read it (see import-tanggal). */
function sourceDate(value: string): string {
    const date = parseImportDate(value);
    if (!date) throw new ValidationError('Tanggal wajib diisi.');
    return date;
}

async function runImport(
    csvContent: string,
    columns: CsvColumns,
    prepare: (row: CsvRow, date: string, year: number, position: number) => PreparedImport,
    options: ImportOptions,
    existingSurat?: (keys: SuratImportIdentityKey[]) => Promise<boolean[]>,
): Promise<ImportResult> {
    const result: ImportResult = { success: true, imported: 0, skipped: 0, duplicates: 0, errors: [], dryRun: options.dryRun === true, valid: 0, rows: [] };
    if (csvContent.includes('\0')) {
        result.errors.push('CSV tidak boleh memuat karakter biner/NUL.');
        result.success = false;
        return result;
    }
    const delimiter = headerDelimiter(csvContent);
    let headers: string[] = [];
    let records: CsvRow[];
    try {
        records = parse(csvContent, {
            columns: (titles: string[]) => (headers = csvHeaders(titles)), delimiter, bom: true, skip_empty_lines: true, trim: true,
            relax_column_count: true, max_record_size: MAX_RECORD_SIZE, to: IMPORT_ROW_LIMIT + 1,
        }) as CsvRow[];
        if (records.length > IMPORT_ROW_LIMIT) {
            throw new ValidationError('Maksimal 1.000 rekod per impor. Pecah CSV menjadi beberapa berkas dan pratinjau masing-masing.');
        }
    } catch (error) {
        const failure = publicErrorResponse(error, currentRequestId());
        log.warn({ event: 'csv_import_parse_rejected', publicCode: failure.code }, 'CSV import rejected');
        result.errors.push(error instanceof ValidationError ? failure.message
            : `CSV tidak dapat dibaca dengan pemisah ${DELIMITER_NAMES[delimiter]}. Periksa format dan panjang baris.`);
        result.success = false;
        return result;
    }
    // Without a required column every row would fail on its first missing
    // value; name the columns instead, with the separator the header was read with.
    const missing = [columns.date, ...columns.required].filter(titles => !titles.some(title => headers.includes(title)));
    if (missing.length) {
        log.warn({ event: 'csv_import_columns_missing', missing: missing.length }, 'CSV import rejected');
        result.errors.push(`Kolom wajib tidak ditemukan di baris judul: ${missing.map(alternatives).join('; ')}. `
            + `Pemisah kolom yang terbaca: ${DELIMITER_NAMES[delimiter]}. Periksa judul kolom pada baris pertama CSV.`);
        result.success = false;
        return result;
    }
    const { resume } = options;
    const start = resume?.startRow ?? 0;
    if (resume) assertImportResumable(records, resume);
    const prepared = records.slice(start).map((row, offset): PreparedRecord => {
        const index = start + offset;
        const sourceValue = columns.date.map(field => row[field]).find(value => value?.trim()) ?? '';
        const diagnostic: ImportRowResult = { row: index + 2, status: 'invalid', sourceDate: sourceValue };
        try {
            const date = sourceDate(sourceValue);
            diagnostic.normalizedDate = date;
            return { diagnostic, item: prepare(row, date, Number(date.slice(0, 4)), index + 1) };
        } catch (error) { return { diagnostic, error }; }
    });
    // One advisory lookup for every surat or arsip in the file; the canonical transaction repeats it under the unit lock.
    const keyed = prepared.flatMap(entry => 'item' in entry && 'key' in entry.item ? [{ entry, key: entry.item.key }] : []);
    const found = keyed.length && existingSurat ? await existingSurat(keyed.map(({ key }) => key)) : [];
    const recorded = new Set(keyed.flatMap(({ entry }, index) => found[index] ? [entry] : []));
    const arsipKeyed = prepared.flatMap(entry => 'item' in entry && 'arsipKey' in entry.item ? [{ entry, key: entry.item.arsipKey }] : []);
    if (arsipKeyed.length > 0) {
        const arsipFound = await existingArsipIdentities(arsipKeyed.map(({ key }) => key));
        arsipKeyed.forEach(({ entry }, index) => {
            if (arsipFound[index]) recorded.add(entry);
        });
    }
    const seen = new Set<string>();
    // Surat rows accepted so far, compared as the canonical create compares them (a missing sender included).
    const seenKeys: SuratImportIdentityKey[] = [];
    for (const [offset, entry] of prepared.entries()) {
        // Every part handles at least one record, so a continuation always advances.
        if (resume && offset > 0 && Date.now() >= resume.deadlineAt) { result.nextRow = start + offset; break; }
        const { diagnostic } = entry;
        result.rows.push(diagnostic);
        try {
            if ('error' in entry) throw entry.error;
            const { item } = entry;
            if (seen.has(item.identity) || ('key' in item && seenKeys.some(key => sameImportIdentity(key, item.key))) || recorded.has(entry) || ('exists' in item && (await item.exists()).length > 0)) {
                diagnostic.status = 'duplicate';
                diagnostic.message = 'Rekod dengan identitas yang sama sudah ada pada unit/tahun ini atau di berkas CSV.';
                result.duplicates++;
                continue;
            }
            result.valid++;
            let catatan: unknown;
            if (!result.dryRun) {
                // Actual import always repeats validation and duplicate checks.
                // Preview is advisory and never grants mutation authority.
                try {
                    catatan = await item.create();
                } catch (error) {
                    if (!(error instanceof DuplicateSuratImportError)) throw error;
                    // Another importer may commit after the advisory lookup.
                    // The canonical transaction checks again under the unit lock.
                    diagnostic.status = 'duplicate';
                    diagnostic.message = 'Rekod dengan identitas yang sama sudah ada pada unit/tahun ini atau di berkas CSV.';
                    result.duplicates++;
                    result.valid--;
                    seen.add(item.identity);
                    continue;
                }
                result.imported++;
            }
            seen.add(item.identity);
            if ('key' in item) seenKeys.push(item.key);
            diagnostic.status = result.dryRun ? 'valid' : 'imported';
            if (typeof catatan === 'string') diagnostic.message = catatan;
        } catch (error) {
            const failure = publicErrorResponse(error, currentRequestId());
            log.warn({ event: 'csv_import_row_rejected', row: diagnostic.row, publicCode: failure.code }, 'Import row rejected');
            const message = failure.message;
            diagnostic.message = message;
            result.errors.push('Baris ' + diagnostic.row + ': ' + message);
            result.skipped++;
        }
    }
    if (resume) {
        result.startRow = start;
        result.nextRow ??= null;
        if (result.nextRow !== null) result.prefixHash = importPrefixHash(records, result.nextRow);
    }
    result.success = result.errors.length === 0;
    return result;
}

const SURAT_COLUMNS: CsvColumns = { date: ['Tanggal Surat'], required: [['Perihal']] };
const URAIAN_TITLES = ['Uraian', 'Uraian Berkas', 'Deskripsi', 'Perihal'];
const ARSIP_COLUMNS: CsvColumns = { date: ['Tanggal', 'Tanggal Arsip'], required: [URAIAN_TITLES] };

const FC_TITLES = ['No. Filing Cabinet', 'Filing Cabinet', 'No. FC', 'FC'];
const LACI_TITLES = ['No. Laci', 'Laci'];
const FOLDER_TITLES = ['No. Folder', 'Folder'];
const LOKASI_SIMPAN_TITLES = ['Kode Lokasi Simpan', 'Lokasi Simpan', 'Kode Lokasi'];
const BATAS_LOKASI_FISIK = 50;

/** Nilai kolom pertama yang terisi di antara judul-judul yang diterima, disanitasi satu baris. */
function isiKolom(row: CsvRow, titles: string[]): string {
    return titles.map(title => sanitizeSatuBaris(row[title]?.trim() || '')).find(Boolean) || '';
}

/** masuk, keluar, atau lainnya (dokumen bukan surat); kosong dibaca masuk seperti sebelumnya. */
function jenisArsipImpor(nilai: string): 'masuk' | 'keluar' | 'lainnya' {
    const jenis = nilai.trim().toLowerCase();
    if (!jenis) return 'masuk';
    if (jenis === 'masuk' || jenis === 'keluar' || jenis === 'lainnya') return jenis;
    throw new ValidationError('Jenis Arsip harus masuk, keluar, atau lainnya.');
}

/** No. Filing Cabinet, Laci, dan Folder dari CSV; kolom kosong tidak disimpan. */
function lokasiFisikImpor(row: CsvRow): { lokasiFc?: string; lokasiLaci?: string; lokasiFolder?: string } {
    const hasil: { lokasiFc?: string; lokasiLaci?: string; lokasiFolder?: string } = {};
    for (const [field, titles, label] of [
        ['lokasiFc', FC_TITLES, 'No. Filing Cabinet'],
        ['lokasiLaci', LACI_TITLES, 'No. Laci'],
        ['lokasiFolder', FOLDER_TITLES, 'No. Folder'],
    ] as const) {
        const nilai = isiKolom(row, [...titles]);
        if (!nilai) continue;
        if (nilai.length > BATAS_LOKASI_FISIK) throw new ValidationError(`${label} maksimal ${BATAS_LOKASI_FISIK} karakter.`);
        hasil[field] = nilai;
    }
    return hasil;
}

/** Status surat masuk sama dengan isian formulir; kosong berarti belum dibalas, nilai lain menolak baris. */
function statusSuratMasukImpor(nilai: string | undefined): 'belum_dibalas' | 'sudah_dibalas' {
    const teks = (nilai || '').trim();
    if (!teks) return 'belum_dibalas';
    const status = teks.toLowerCase().replace(/[\s_]+/g, '_');
    if (status === 'belum_dibalas' || status === 'sudah_dibalas') return status;
    throw new ValidationError(`Status "${teks}" tidak dikenal. Isi belum_dibalas atau sudah_dibalas, atau kosongkan.`);
}

/** Jumlah berkas arsip: bilangan bulat 1-10000 seperti formulir arsip; kosong berarti 1, nilai lain menolak baris. */
function jumlahArsipImpor(nilai: string | undefined): number {
    const teks = (nilai || '').trim();
    if (!teks) return 1;
    const jumlah = /^\d+$/.test(teks) ? Number(teks) : NaN;
    if (!Number.isInteger(jumlah) || jumlah < 1 || jumlah > 10_000) {
        throw new ValidationError(`Jumlah "${teks}" harus bilangan bulat 1 sampai 10000.`);
    }
    return jumlah;
}

function normalKodeLokasi(kode: string): string {
    return kode.trim().toLowerCase();
}

async function existingArsipIdentities(keys: ArsipImportKey[]): Promise<boolean[]> {
    if (keys.length === 0) return [];
    const unitKerjaId = keys[0].unitKerjaId;
    const numberedKeys = keys.filter((k) => k.numbered);
    const unnumberedKeys = keys.filter((k) => !k.numbered);

    const [numberedRows, unnumberedRows] = await Promise.all([
        numberedKeys.length > 0
            ? db.select({
                tahun: arsipTable.tahun,
                nomorBerkas: arsipTable.nomorBerkas,
            })
                .from(arsipTable)
                .where(and(
                    eq(arsipTable.unitKerjaId, unitKerjaId),
                    inArray(arsipTable.tahun, [...new Set(numberedKeys.map((k) => k.tahun))]),
                    inArray(arsipTable.nomorBerkas, [...new Set(numberedKeys.map((k) => k.nomorBerkas))]),
                ))
                .limit(IMPORT_ROW_LIMIT)
            : Promise.resolve([]),
        unnumberedKeys.length > 0
            ? db.select({
                tanggalArsip: arsipTable.tanggalArsip,
                uraianBerkas: arsipTable.uraianBerkas,
                jenisArsip: arsipTable.jenisArsip,
            })
                .from(arsipTable)
                .where(and(
                    eq(arsipTable.unitKerjaId, unitKerjaId),
                    inArray(arsipTable.tanggalArsip, [...new Set(unnumberedKeys.map((k) => k.tanggalArsip))]),
                    inArray(arsipTable.uraianBerkas, [...new Set(unnumberedKeys.map((k) => k.uraianBerkas))]),
                ))
                .limit(IMPORT_ROW_LIMIT)
            : Promise.resolve([]),
    ]);

    const safeNumbered = Array.isArray(numberedRows) ? numberedRows : [];
    const safeUnnumbered = Array.isArray(unnumberedRows) ? unnumberedRows : [];
    const singleNumberedFallback = numberedKeys.length === 1
        && safeNumbered.some((row: any) => row && row.tahun === undefined && row.nomorBerkas === undefined && Boolean(row.id));
    const singleUnnumberedFallback = unnumberedKeys.length === 1
        && safeUnnumbered.some((row: any) => row && row.tanggalArsip === undefined && row.uraianBerkas === undefined && Boolean(row.id));
    const existingNumbered = new Set(
        safeNumbered.map((row) => JSON.stringify([row.tahun, row.nomorBerkas ?? ''])),
    );
    const existingUnnumbered = new Set(
        safeUnnumbered.map((row) => JSON.stringify([row.tanggalArsip ?? '', row.uraianBerkas ?? '', row.jenisArsip ?? ''])),
    );

    return keys.map((k) =>
        k.numbered
            ? singleNumberedFallback || existingNumbered.has(JSON.stringify([k.tahun, k.nomorBerkas]))
            : singleUnnumberedFallback || existingUnnumbered.has(JSON.stringify([k.tanggalArsip, k.uraianBerkas, k.jenisArsip])),
    );
}

/** true bila baris judul CSV memuat salah satu judul (dibaca dengan pemisah yang sama dengan impor). */
function csvMemuatKolom(csvContent: string, titles: string[]): boolean {
    try {
        const [judul = []] = parse(csvContent, {
            delimiter: headerDelimiter(csvContent), bom: true, trim: true, to: 1, relax_column_count: true, max_record_size: MAX_RECORD_SIZE,
        }) as string[][];
        return judul.some(title => titles.includes(title));
    } catch {
        // runImport melaporkan CSV yang tidak terbaca.
        return false;
    }
}

async function lokasiSimpanPerKode(unitKerjaId: string): Promise<Map<string, string>> {
    const rows = await db.select({ id: storageLocations.id, code: storageLocations.code })
        .from(storageLocations).where(eq(storageLocations.unitKerjaId, unitKerjaId));
    return new Map(rows.map(row => [normalKodeLokasi(row.code), row.id]));
}

export const migrationService = {
    async importSuratMasuk(csvContent: string, unitKerjaId: string, auditContext: ImportAuditContext, options: ImportOptions = {}): Promise<ImportResult> {
        return runImport(csvContent, SURAT_COLUMNS, (row, date, year) => {
            const sifatSurat = sifatSuratMasukSumber(row['Sifat Surat']);
            // A class above the importer's ceiling, or a sifat that names no
            // class, makes the row invalid, in a dry run too. This path has no
            // sinkron, so every row it accepts is a new letter.
            assertImportedKelasSuratMasuk(auditContext, sifatSurat);
            assertSifatSuratMasukDapatDisimpan(sifatSurat);
            const nomorSurat = sanitizeSatuBaris(row['Nomor Surat'] || '');
            const perihal = sanitizeMultiBaris(row['Perihal'] || '');
            const dari = sanitizeSatuBaris(row['Dari'] || '');
            if (!perihal) throw new ValidationError('Perihal wajib diisi.');
            const numbered = Boolean(nomorSurat && nomorSurat !== '-');
            if (!numbered && !dari) throw new ValidationError('Nomor surat kosong memerlukan tanggal, perihal, dan pengirim untuk identitas impor yang stabil.');
            const status = statusSuratMasukImpor(row['Status']);
            // Kolom opsional: nilai yang tidak terbaca atau tidak masuk akal tidak disimpan dan dicatat.
            const { tanggal: tanggalDiterima, catatan: catatanDiterima } = tanggalDiterimaImpor(date, row['Tanggal Diterima']);
            const record = {
                // No. Agenda dari kolom No dipakai bila belum terpakai; tanpa nomor, penomoran otomatis.
                unitKerjaId, noUrut: nomorUrutSumber(row['No']) ?? undefined, tahun: year,
                jenisSurat: sanitizeSatuBaris(row['Jenis Surat'] || 'Surat Dinas') || 'Surat Dinas', sifatSurat,
                nomorSurat, tanggalSurat: date, tanggalDiterima, perihal, dari, kepada: sanitizeSatuBaris(row['Kepada'] || ''),
                status, disposisi: row['Disposisi'] ? [sanitizeSatuBaris(row['Disposisi'])].filter(Boolean) : [],
                createdBy: auditContext.userId,
            };
            // Rows of one file are told apart as the canonical create tells them
            // apart: a numbered letter by its number, year, and sender.
            const key = suratMasukService.importIdentityKey(record);
            return {
                identity: JSON.stringify(key),
                key,
                create: async () => [catatanNomorUrutImpor('masuk', row['No'],
                    (await suratMasukService.createImported(record, auditContext))?.noUrut), catatanDiterima].filter(Boolean).join(' ') || undefined,
            };
        }, options, keys => suratMasukService.existingImportIdentities(keys));
    },

    async importSuratKeluar(csvContent: string, unitKerjaId: string, auditContext: CriticalAuditContext, options: ImportOptions = {}): Promise<ImportResult> {
        return runImport(csvContent, SURAT_COLUMNS, (row, date, year) => {
            const nomorSurat = sanitizeSatuBaris(row['Nomor Surat'] || '');
            const perihal = sanitizeMultiBaris(row['Perihal'] || '');
            const kepada = sanitizeSatuBaris(row['Kepada'] || row['Tujuan'] || '');
            if (!perihal) throw new ValidationError('Perihal wajib diisi.');
            const numbered = Boolean(nomorSurat && nomorSurat !== '-');
            if (!numbered && !kepada) throw new ValidationError('Nomor surat kosong memerlukan tanggal, perihal, dan tujuan untuk identitas impor yang stabil.');
            const record = {
                // No. Urut dari kolom No dipakai bila belum terpakai; tanpa nomor, penomoran otomatis.
                unitKerjaId, noUrut: nomorUrutSumber(row['No']) ?? undefined, tahun: year,
                naskahDinas: sanitizeSatuBaris(row['Naskah Dinas'] || row['Jenis Surat'] || 'Surat Dinas') || 'Surat Dinas',
                sifatSurat: normalizeSifatSurat(row['Sifat Surat']),
                numberingMode: numbered ? 'manual' as const : 'auto' as const, nomorSurat: numbered ? nomorSurat : undefined,
                tanggalSurat: date, perihal, kepada, createdBy: auditContext.userId,
            };
            return {
                identity: JSON.stringify(numbered ? [unitKerjaId, year, nomorSurat] : [unitKerjaId, date, perihal, kepada]),
                key: suratKeluarService.importIdentityKey(record),
                create: async () => catatanNomorUrutImpor('keluar', row['No'],
                    (await suratKeluarService.createImported(record, auditContext))?.noUrut),
            };
        }, options, keys => suratKeluarService.existingImportIdentities(keys));
    },

    async importArsip(csvContent: string, unitKerjaId: string, auditContext: CriticalAuditContext & { role?: string | null }, options: ImportOptions = {}): Promise<ImportResult> {
        // Kode Lokasi Simpan dicocokkan dengan kode lokasi unit ini (huruf besar/kecil diabaikan);
        // daftar lokasi dimuat sekali sebelum baris dibaca.
        const kodeLokasi = csvMemuatKolom(csvContent, LOKASI_SIMPAN_TITLES)
            ? await lokasiSimpanPerKode(unitKerjaId)
            : new Map<string, string>();
        const kelasDikenal = new Set<string>(SECURITY_CLASSES);
        return runImport(csvContent, ARSIP_COLUMNS, (row, date, year) => {
            const uraian = URAIAN_TITLES.map(title => sanitizeMultiBaris(row[title] || '')).find(Boolean) || '';
            if (!uraian) throw new ValidationError('Uraian berkas wajib diisi.');
            const jenisArsip = jenisArsipImpor(row['Jenis Arsip'] || row['Jenis'] || '');
            const nomorBerkas = sanitizeSatuBaris(row['Nomor Berkas'] || row['No'] || '');
            const numbered = Boolean(nomorBerkas && nomorBerkas !== '-');
            const legacyCode = sanitizeSatuBaris(row['Kode Klasifikasi'] || row['Kode'] || '');
            const keteranganSumber = sanitizeMultiBaris(row['Keterangan'] || '');
            const legacyNotes = [keteranganSumber, legacyCode ? 'Kode klasifikasi sumber (belum diverifikasi): ' + legacyCode : ''].filter(Boolean).join('\n');
            const rawKelas = sanitizeSatuBaris(row['Klasifikasi Keamanan'] || row['Tingkat Keamanan'] || '');
            const klasifikasiKeamanan = rawKelas ? normalizeSecurityClassification(rawKelas) : 'biasa';
            if (rawKelas && !kelasDikenal.has(klasifikasiKeamanan)) {
                throw new ValidationError(PESAN_SIFAT_TIDAK_DIKENAL);
            }
            if (auditContext.role && !isAllowedForClassification({ role: auditContext.role }, klasifikasiKeamanan)) {
                throw new ForbiddenError(PESAN_KELAS_MELEBIHI_KEWENANGAN);
            }
            const lokasi = lokasiFisikImpor(row);
            const kode = isiKolom(row, LOKASI_SIMPAN_TITLES);
            const storageLocationId = kode ? kodeLokasi.get(normalKodeLokasi(kode)) : undefined;
            const jumlah = jumlahArsipImpor(row['Jumlah']);
            if (kode && !storageLocationId) {
                throw new ValidationError(`Kode Lokasi Simpan "${kode}" tidak ditemukan di unit ini. Buat lokasinya di menu Lokasi Simpan atau perbaiki kodenya.`);
            }
            return {
                identity: JSON.stringify(numbered ? [unitKerjaId, year, nomorBerkas] : [unitKerjaId, date, uraian, jenisArsip]),
                arsipKey: {
                    unitKerjaId,
                    numbered,
                    tahun: year,
                    nomorBerkas,
                    tanggalArsip: date,
                    uraianBerkas: uraian,
                    jenisArsip,
                },
                // Legacy display codes remain notes; rule assignment still needs reconciliation.
                create: () => arsipService.create({
                    unitKerjaId, jenisArsip, tahun: year, nomorBerkas, uraianBerkas: uraian,
                    tingkatPerkembangan: sanitizeSatuBaris(row['Tingkat Perkembangan'] || ''), tanggalArsip: date,
                    kurunWaktu: sanitizeSatuBaris(row['Kurun'] || row['Kurun Waktu'] || ''), jumlah,
                    klasifikasiKeamanan,
                    keterangan: legacyNotes, createdBy: auditContext.userId,
                    ...lokasi,
                    ...(storageLocationId ? { storageLocationId } : {}),
                }, auditContext),
            };
        }, options);
    },
};
