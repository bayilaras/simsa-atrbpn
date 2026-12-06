import { type NewSuratKeluar } from '../db/schema/surat-keluar';
import { createLogger } from '../utils/logger';
import { suratMasukService, type ImportedSuratMasuk } from './surat-masuk.service.js';
import { tanggalDiterimaImpor } from './tanggal-diterima.js';
import { suratKeluarService } from './surat-keluar.service.js';
import { catatanNomorUrutImpor, nomorUrutSumber, type JenisNomorUrut } from './surat-nomor-urut.js';
import type { CriticalAuditContext } from './audit-log.service.js';
import { assertImportedKelasSuratMasuk, assertSifatSuratMasukDapatDisimpan, type ImportAuditContext } from './import-plafon-kelas.js';
import { AppError, PayloadTooLargeError, ValidationError } from '../utils/errors.js';
import { jakartaYearMonth } from '../utils/jakarta-date.js';
import { publicErrorResponse } from '../utils/public-error.js';
import { currentRequestId } from '../utils/request-context.js';
import { GOOGLE_SHEETS_LIMITS, GoogleSheetsAccessError, GoogleSheetsSource, assertSheetName, assertSpreadsheetId, parseBoundedSheetCsv, parseSheetTabs, type GoogleSheetsRequestOptions, type SheetTab } from './google-sheets-source.js';

import { isWebAddress, resolveSheetMapping, type GoogleSheetsImportType, type SheetColumnMapping } from './google-sheets-import-mapping.js';
import { DuplicateSuratImportError, sameImportIdentity, type SuratImportIdentityKey, type SuratImportMatch } from './surat-import-identity.js';
import { assertImportResumable, importPrefixHash, type ImportResume } from './import-resume.js';
import { normalizeSifatSurat, sifatSuratMasukSumber } from './sifat-surat.js';
import { importDateProblem, parseImportDate } from './import-tanggal.js';
import {
    SYNC_REASONS, syncImportedLetter, syncSourceText, type ImportCounterpart, type ImportDuplicateKind, type ImportFieldChange,
    type ImportSync, type ImportSyncTarget,
} from './import-sync.js';
import { updateSuratKeluarSchema, updateSuratMasukSchema } from '../validators/schemas.js';

const log = createLogger('GoogleDriveImportService');

/**
 * Public Google Sheets Import Service
 * Imports data from public Google Spreadsheets into SIMSA.
 * Uses the public CSV export URL (no API key required).
 */

/** updated and locked only with sinkron: a recorded letter was updated, or differs but stays as it is. */
export type ImportRowStatus = 'imported' | 'updated' | 'duplicate' | 'locked' | 'invalid' | 'empty';

/** What happened to one data row, as the source shows it. */
export interface ImportRowOutcome {
    /** Data row number from 1: non-empty rows below the header, as in errors and progress notices. */
    row: number;
    /** The source's own sequence column ("No"), when mapped. */
    no: string;
    nomorSurat: string;
    /** The date cell as written in the source. */
    tanggal: string;
    /** Shortened to REPORTED_PERIHAL_LENGTH characters. */
    perihal: string;
    status: ImportRowStatus;
    /** Duplicates only: an earlier source row, a letter recorded in SIMSA, or a deleted one. */
    duplicate?: ImportDuplicateKind;
    reason?: string;
    /** Sinkron: the fields updated, or that would be updated where the letter stays locked. */
    changes?: ImportFieldChange[];
}

export interface ImportResult {
    success: boolean;
    totalRows: number;
    importedRows: number;
    skippedRows: number;
    /** Recorded letters left as they are, including (with sinkron) those that could not be updated. */
    duplicateRows: number;
    /** Sinkron: recorded letters updated from the source. */
    updatedRows: number;
    /** At most 20; `rows` has the outcome of every row. */
    errors: string[];
    /** Every data row this request handled, in source order (startRow..nextRow-1 for a part). */
    rows?: ImportRowOutcome[];
    /** Resumable imports only: counts above cover data rows startRow..nextRow-1 (or to the end). */
    startRow?: number;
    /** The data row to continue from, or null when the sheet is finished. */
    nextRow?: number | null;
    /** Send back with nextRow; proves the rows before it are unchanged. */
    prefixHash?: string;
}

export interface ImportPreview {
    headers: string[]; rows: string[][]; totalRows: number;
    importType: GoogleSheetsImportType;
    /** 1-based among the non-empty rows; 0 when the source is empty. */
    headerRow: number;
    mapping: SheetColumnMapping[];
    /** Rows of the whole source the import will reject for their date, read as the import reads it (kept for older clients). */
    dateIssues: ImportDateIssues;
    /** With an importer (see ImportPreviewCheck): every row the import will reject, for any reason its own checks find. */
    rowIssues?: ImportRowIssues;
    /** With an importer: rows the import will skip as duplicates. */
    duplicates?: ImportPreviewDuplicates;
    /** With a destination unit: rows that will become a new letter although their number and year are recorded there under another sender. */
    otherSenderRows?: number;
}

export interface ImportDateIssues {
    total: number;
    /** The first PREVIEW_DATE_ISSUES of them; `row` counts data rows from 1, as the import report does. */
    rows: Array<{ row: number; value: string; reason: string }>;
}

export interface ImportRowIssues {
    total: number;
    /** The first PREVIEW_ROW_ISSUES of them; `row` counts data rows from 1, as the import report does. */
    rows: Array<{ row: number; reason: string }>;
}

/** `recorded` and `deleted` are counted only when the preview named the destination unit. */
export interface ImportPreviewDuplicates { source: number; recorded?: number; deleted?: number }

/** Whose import the preview judges, and the unit it writes into (optional: without it no letter is looked up). */
export interface ImportPreviewCheck { importer: ImportAuditContext; unitKerjaId?: string }

/** A tab by gid, or by name for older clients. */
export type SheetSelector = string | { gid: string };

/** Canonical creation plus the identity it checks, and the sinkron update; implemented by the surat services. */
interface ImportTarget<T> {
    importIdentityKey(record: T): SuratImportIdentityKey;
    createImported(record: T, auditContext: CriticalAuditContext, options: GoogleSheetsRequestOptions): Promise<unknown>;
    /** Advisory: the recorded letters each identity matches; createImported and update() stay the authority. */
    importMatches(keys: SuratImportIdentityKey[]): Promise<SuratImportMatch[][]>;
    sync: ImportSyncTarget;
    /** Whose sequence the source No column fills: No. Agenda (masuk) or No. Urut (keluar). */
    nomorUrut: JenisNomorUrut;
}
/** A source row: its No. Urut is kept when free, otherwise the next number is given. */
type ImportedSuratKeluar = Omit<NewSuratKeluar, 'noUrut'> & { noUrut?: number | null; numberingMode: 'manual' };
// Imported rows are written only by the canonical surat services.
const incoming: ImportTarget<ImportedSuratMasuk> = {
    nomorUrut: 'masuk',
    importIdentityKey: record => suratMasukService.importIdentityKey(record),
    createImported: (record, auditContext, options) => suratMasukService.createImported(record, auditContext, options),
    importMatches: keys => suratMasukService.importMatches(keys),
    sync: {
        entityType: 'surat_masuk', updateSchema: updateSuratMasukSchema,
        update: (id, patch, unitKerjaId, auditContext, auditDetails) =>
            suratMasukService.update(id, patch, unitKerjaId, undefined, auditContext, undefined, auditDetails),
    },
};
const outgoing: ImportTarget<ImportedSuratKeluar> = {
    nomorUrut: 'keluar',
    importIdentityKey: record => suratKeluarService.importIdentityKey(record),
    createImported: (record, auditContext, options) => suratKeluarService.createImported(record, auditContext, options),
    importMatches: keys => suratKeluarService.importMatches(keys),
    sync: {
        entityType: 'surat_keluar', updateSchema: updateSuratKeluarSchema,
        update: (id, patch, unitKerjaId, auditContext, auditDetails) =>
            suratKeluarService.update(id, patch, unitKerjaId, undefined, auditContext, undefined, auditDetails),
    },
};
type PreparedRecord<T> = { record: T; key: SuratImportIdentityKey };
/** null: an empty row; error: a row rejected before any write. */
type PreparedRow<T> = PreparedRecord<T> | { error: unknown } | null;
/** How a row of one import type becomes a record, and which records the importer may write; the import and its preview share it. */
interface RowAdmission<T> {
    target: ImportTarget<T>;
    build: (row: string[], index: number) => T | null;
    /** Throws for a row this importer may not write. */
    admit?: (record: T) => void;
    /** Throws for a row that may not be stored as a new letter; a matched (sinkron) row is not checked. */
    admitInsert?: (record: T) => void;
}
type RowSummary = Pick<ImportRowOutcome, 'no' | 'nomorSurat' | 'tanggal' | 'perihal'>;
/** What a source row would set on its recorded letter, and the counterpart it names. */
type ImportSyncSource = { values: Record<string, string>; counterpart: ImportCounterpart };

const REPORTED_PERIHAL_LENGTH = 200;
const ALREADY_RECORDED = 'Sudah tercatat di SIMSA pada unit ini.';
const OTHER_SENDER = 'Nomor dan tahun sama dengan surat yang sudah tercatat, tetapi pengirimnya berbeda; dicatat sebagai surat baru. Periksa penulisan pengirim bila surat itu sama.';
const EMPTY_ROW = 'Nomor surat dan perihal kosong.';
const EMPTY_DATE = 'Tanggal surat kosong.';
const PREVIEW_DATE_ISSUES = 10;
const PREVIEW_ROW_ISSUES = 20;
const IDENTITY_LABELS: Record<string, string> = {
    nomor: 'Nomor surat dan tahun',
    counterpart: 'Tanggal, perihal, dan pengirim/tujuan',
    link: 'Tanggal, perihal, dan tautan dokumen',
};
function sameAsEarlierRow(key: SuratImportIdentityKey, row: number): string {
    const label = key.by === 'nomor' && key.pengirim ? 'Nomor surat, tahun, dan pengirim' : IDENTITY_LABELS[key.by];
    return `${label ?? 'Identitas impor'} sama dengan baris data ke-${row} pada sumber ini.`;
}

export class GoogleDriveImportService {
    /**
     * Extract spreadsheet ID from various Google Sheets URL formats
     */
    extractSpreadsheetId(value: string): string | null {
        if (typeof value !== 'string' || value.length > 2048) return null;
        try {
            const url = new URL(value);
            if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' || url.port || url.username || url.password) return null;
            return /^\/spreadsheets\/d\/([a-zA-Z0-9_-]{1,200})(?:\/|$)/.exec(url.pathname)?.[1] || null;
        } catch { return null; }
    }
    /**
     * Fetch a spreadsheet sheet as CSV using public export URL
     */
    async fetchSheetAsCSV(spreadsheetId: string, sheetName?: string, gid?: string, options: GoogleSheetsRequestOptions = {}): Promise<string> {
        assertSpreadsheetId(spreadsheetId);
        assertSheetName(sheetName);
        if (gid !== undefined && !/^\d{1,20}$/.test(gid)) throw new ValidationError('GID sheet tidak valid.');
        const url = new URL(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq`);
        url.searchParams.set('tqx', 'out:csv');
        if (gid) url.searchParams.set('gid', gid);
        else if (sheetName) url.searchParams.set('sheet', sheetName);
        const source = new GoogleSheetsSource(options);
        try {
            const text = await source.text(url.toString());
            if (/^\s*(?:<!doctype html|<html)/i.test(text)) throw new GoogleSheetsAccessError();
            return text;
        }
        finally { source.close(); }
    }
    /**
     * List the spreadsheet's tabs (name + gid) from its public editor page.
     * An empty list means none were detected; the caller then relies on the gid in the link.
     */
    async listSheets(spreadsheetId: string, options: GoogleSheetsRequestOptions = {}): Promise<SheetTab[]> {
        assertSpreadsheetId(spreadsheetId);
        const source = new GoogleSheetsSource(options);
        try {
            return parseSheetTabs(await source.text(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`, GOOGLE_SHEETS_LIMITS.htmlBytes));
        } catch (error) {
            // A very large editor page only hides the tab list; the linked gid still works.
            if (error instanceof PayloadTooLargeError) return [];
            throw error;
        } finally { source.close(); }
    }

    private fetchSelectedSheet(spreadsheetId: string, sheet: SheetSelector, options: GoogleSheetsRequestOptions): Promise<string> {
        return typeof sheet === 'string'
            ? this.fetchSheetAsCSV(spreadsheetId, sheet, undefined, options)
            : this.fetchSheetAsCSV(spreadsheetId, undefined, sheet.gid, options);
    }
    /**
     * Parse CSV text into array of arrays
     * Handles quoted fields with commas and newlines
     */
    parseCSV(csvText: string): string[][] {
        return parseBoundedSheetCsv(csvText);
    }

    private assertDataRows(rows: string[][]): void {
        if (rows.length > GOOGLE_SHEETS_LIMITS.dataRows) throw new PayloadTooLargeError('Maksimal 1.000 baris data per impor. Pecah spreadsheet sebelum mencoba lagi.');
    }

    /** The public message of a rejected row; internal errors stay generic. Logged like the error list, 20 rows at most. */
    private rowFailure(error: unknown, row: number, logged: boolean): { message: string; code: string } {
        const failure = publicErrorResponse(error, currentRequestId());
        if (logged) log.warn({ event: 'google_sheets_row_rejected', row, publicCode: failure.code }, 'Import row rejected');
        return { message: failure.message, code: failure.code };
    }
    private assertPreviewRows(maxRows: number): void {
        if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > GOOGLE_SHEETS_LIMITS.previewRows) throw new ValidationError('maxRows harus bilangan bulat antara 1 dan 100.');
    }

    /**
     * Preview first N rows from a spreadsheet
     */
    async previewData(spreadsheetId: string, sheet: SheetSelector, maxRows: number = 10,
        options: GoogleSheetsRequestOptions = {}, importType: GoogleSheetsImportType = 'surat-masuk', check?: ImportPreviewCheck): Promise<ImportPreview> {
        this.assertPreviewRows(maxRows);
        const csvText = await this.fetchSelectedSheet(spreadsheetId, sheet, options);
        return this.previewRows(this.parseCSV(csvText), maxRows, importType, check);
    }

    /**
     * The column mapping and first N data rows of already-parsed rows from
     * any source, exactly as importRows will map them. With a check, every
     * row is also judged as importRows would judge it for that importer (see
     * rowChecks), without writing.
     */
    async previewRows(allRows: string[][], maxRows: number = 10, importType: GoogleSheetsImportType = 'surat-masuk',
        check?: ImportPreviewCheck): Promise<ImportPreview> {
        this.assertPreviewRows(maxRows);
        if (allRows.length === 0) return { headers: [], rows: [], totalRows: 0, importType, headerRow: 0, mapping: [], dateIssues: { total: 0, rows: [] } };
        const { headers, headerRowIndex, mapping, columnMap } = resolveSheetMapping(allRows, importType);
        const dataRows = allRows.slice(headerRowIndex + 1);
        this.assertDataRows(dataRows);
        // Without a destination unit the records are built for none; they are only compared with each other.
        const checks = check && await this.admission(importType, columnMap, check.unitKerjaId ?? '', check.importer,
            admission => this.rowChecks(dataRows, admission, check.unitKerjaId !== undefined));
        return { headers, rows: dataRows.slice(0, maxRows), totalRows: dataRows.length,
            importType, headerRow: headerRowIndex + 1, mapping, dateIssues: this.dateIssues(dataRows, columnMap),
            ...(checks ? { rowIssues: checks.issues, duplicates: checks.duplicates } : {}),
            ...(checks?.otherSenderRows === undefined ? {} : { otherSenderRows: checks.otherSenderRows }) };
    }

    /**
     * What importRows would do with every data row, judged by its own checks
     * without writing: the rows it would reject and why (a date it cannot read
     * or that is missing, values the import identity needs, a class above the
     * importer's ceiling, a sifat that names no class), and the rows it would
     * skip as duplicates. With `lookup`, the one advisory lookup the import makes
     * also finds the letters already recorded in the unit. A write can still
     * fail for a reason only the write sees; the import report shows that row.
     * Empty rows are skipped by the import and left out here, as in dateIssues.
     */
    private async rowChecks<T>(dataRows: string[][], admission: RowAdmission<T>, lookup: boolean):
        Promise<{ issues: ImportRowIssues; duplicates: ImportPreviewDuplicates; otherSenderRows?: number }> {
        const { prepared, firstRowOf } = this.prepareRows(dataRows, admission);
        const keyed = prepared.flatMap(item => item && 'key' in item ? [item] : []);
        const matches = lookup && keyed.length ? await admission.target.importMatches(keyed.map(item => item.key)) : [];
        const matchOf = new Map(keyed.map((item, index) => [item, matches[index] ?? []]));
        const issues: ImportRowIssues = { total: 0, rows: [] };
        const duplicates: Required<ImportPreviewDuplicates> = { source: 0, recorded: 0, deleted: 0 };
        const reject = (index: number, error: unknown) => {
            issues.total++;
            if (issues.rows.length < PREVIEW_ROW_ISSUES) issues.rows.push({ row: index + 1, reason: this.rowFailure(error, index + 1, false).message });
        };
        const otherSender = lookup ? await this.otherSenderRows(admission.target, keyed, matchOf) : new Set();
        let otherSenderRows = 0;
        // The identities rows of this source would create, which the canonical create would then find.
        const created: SuratImportIdentityKey[] = [];
        prepared.forEach((item, index) => {
            if (!item) return;
            if ('error' in item) { reject(index, item.error); return; }
            const letters = matchOf.get(item) ?? [];
            if (letters.length) {
                const first = firstRowOf.get(JSON.stringify(item.key));
                duplicates[first !== undefined && first < index ? 'source' : letters.every(letter => letter.isDeleted) ? 'deleted' : 'recorded']++;
                return;
            }
            try { admission.admitInsert?.(item.record); } catch (error) { reject(index, error); return; }
            if (created.some(key => sameImportIdentity(key, item.key))) { duplicates.source++; return; }
            created.push(item.key);
            if (otherSender.has(item)) otherSenderRows++;
        });
        return lookup ? { issues, duplicates, otherSenderRows } : { issues, duplicates: { source: duplicates.source } };
    }

    /** The rows whose date the import will not accept; rows it skips as empty are left out. */
    private dateIssues(dataRows: string[][], colMap: Record<string, number>): ImportDateIssues {
        const issues: ImportDateIssues = { total: 0, rows: [] };
        dataRows.forEach((row, index) => {
            if (!this.getField(row, colMap, 'nomorSurat') && !this.getField(row, colMap, 'perihal')) return;
            const value = this.getField(row, colMap, 'tanggalSurat');
            const reason = importDateProblem(value) ?? (parseImportDate(value) ? null : EMPTY_DATE);
            if (!reason) return;
            issues.total++;
            if (issues.rows.length < PREVIEW_DATE_ISSUES) issues.rows.push({ row: index + 1, value, reason });
        });
        return issues;
    }

    /**
     * Import Surat Masuk from Google Spreadsheet
     * Expected columns (exact normalized header aliases; never inferred by position):
     * ID, No, Jenis Surat, Sifat Surat, Nomor Surat, Tanggal Surat,
     * Perihal, Dari, Kepada, Status, Disposisi, Timestamp, Status Arsip
     */
    async importSuratMasuk(
        spreadsheetId: string,
        sheet: SheetSelector,
        unitKerjaId: string,
        auditContext: ImportAuditContext,
        options: GoogleSheetsRequestOptions = {},
        resume?: ImportResume,
        sync?: ImportSync,
    ): Promise<ImportResult> {
        const csvText = await this.fetchSelectedSheet(spreadsheetId, sheet, options);
        return this.importRows('surat-masuk', this.parseCSV(csvText), unitKerjaId, auditContext, options, resume, sync);
    }

    /**
     * Import Surat Keluar from Google Spreadsheet
     */
    async importSuratKeluar(
        spreadsheetId: string,
        sheet: SheetSelector,
        unitKerjaId: string,
        auditContext: ImportAuditContext,
        options: GoogleSheetsRequestOptions = {},
        resume?: ImportResume,
        sync?: ImportSync,
    ): Promise<ImportResult> {
        const csvText = await this.fetchSelectedSheet(spreadsheetId, sheet, options);
        return this.importRows('surat-keluar', this.parseCSV(csvText), unitKerjaId, auditContext, options, resume, sync);
    }

    /**
     * Import already-parsed rows from any source (Google Sheets, a CSV or XLSX
     * file): detect the header row, map columns by their titles, then run the
     * bounded row loop below, optionally as one time-budgeted part. The
     * importer's role caps the security class of a surat masuk row.
     */
    async importRows(
        type: GoogleSheetsImportType,
        allRows: string[][],
        unitKerjaId: string,
        auditContext: ImportAuditContext,
        options: GoogleSheetsRequestOptions = {},
        resume?: ImportResume,
        sync?: ImportSync,
    ): Promise<ImportResult> {
        if (allRows.length < 2) {
            return { success: false, totalRows: 0, importedRows: 0, skippedRows: 0, duplicateRows: 0, updatedRows: 0, errors: ['No data found'] };
        }

        const { headerRowIndex, columnMap: colMap } = resolveSheetMapping(allRows, type);
        const dataRows = allRows.slice(headerRowIndex + 1);
        this.assertDataRows(dataRows);
        const field = (row: string[], name: string) => this.getField(row, colMap, name);
        const summary = (row: string[]): RowSummary => {
            const perihal = field(row, 'perihal');
            return { no: field(row, 'noUrut'), nomorSurat: field(row, 'nomorSurat'), tanggal: field(row, 'tanggalSurat'),
                perihal: perihal.length > REPORTED_PERIHAL_LENGTH ? `${perihal.slice(0, REPORTED_PERIHAL_LENGTH - 1)}…` : perihal };
        };
        // An unusable received date never rejects a row: it is left out with a note.
        const diterimaSumber = (row: string[]) => {
            let tanggalSurat: string | null = null;
            try { tanggalSurat = parseImportDate(field(row, 'tanggalSurat')); } catch { /* the row is rejected for its letter date */ }
            return tanggalDiterimaImpor(tanggalSurat, field(row, 'tanggalDiterima'));
        };
        // Sinkron: the values a row sets, read like the record built from it and
        // stored the way the edit form stores text. An empty cell or an unmapped
        // column sets nothing, so it never clears a value.
        const syncSource = (row: string[], names: string[], counterpart: Omit<ImportCounterpart, 'value'>): ImportSyncSource => {
            const values: Record<string, string> = {
                perihal: field(row, 'perihal'),
                tanggalSurat: parseImportDate(field(row, 'tanggalSurat')) ?? '',
                tanggalDiterima: diterimaSumber(row).tanggal ?? '',
                sifatSurat: normalizeSifatSurat(field(row, 'sifatSurat')) ?? '',
                linkDokumen: isWebAddress(field(row, 'linkDokumen')) ? field(row, 'linkDokumen') : '',
                naskahDinas: field(row, 'naskahDinas'),
                jenisSurat: field(row, 'jenisSurat'),
            };
            return {
                values: Object.fromEntries(names.map(name => [name, syncSourceText(values[name])]).filter(([, value]) => value)),
                counterpart: { ...counterpart, value: field(row, counterpart.field) },
            };
        };
        const write = { unitKerjaId, auditContext, options, resume, sync };
        const rowSync = type === 'surat-masuk'
            ? (row: string[]) => syncSource(row, ['perihal', 'tanggalSurat', 'tanggalDiterima', 'jenisSurat'], { field: 'dari', label: 'Pengirim' })
            : (row: string[]) => syncSource(row, ['perihal', 'tanggalSurat', 'sifatSurat', 'linkDokumen', 'naskahDinas'], { field: 'kepada', label: 'Tujuan' });

        return this.admission(type, colMap, unitKerjaId, auditContext,
            admission => this.importRecords(dataRows, admission, write, {
                summary, syncSource: rowSync,
                ...(type === 'surat-masuk' ? { rowNote: (row: string[]) => diterimaSumber(row).catatan } : {}),
            }));
    }

    /** How rows of this type are read and admitted, for the import and its preview alike. */
    private admission<R>(type: GoogleSheetsImportType, colMap: Record<string, number>, unitKerjaId: string,
        auditContext: ImportAuditContext, use: <T>(admission: RowAdmission<T>) => R): R {
        return type === 'surat-masuk'
            ? use<ImportedSuratMasuk>({
                target: incoming, build: row => this.incomingRecord(row, colMap, unitKerjaId, auditContext),
                admit: record => assertImportedKelasSuratMasuk(auditContext, record.sifatSurat),
                // Sinkron never writes the sifat, so only a row that would be stored must name a class.
                admitInsert: record => assertSifatSuratMasukDapatDisimpan(record.sifatSurat) })
            : use<ImportedSuratKeluar>({
                target: outgoing, build: row => this.outgoingRecord(row, colMap, unitKerjaId, auditContext) });
    }

    private incomingRecord(row: string[], colMap: Record<string, number>, unitKerjaId: string,
        auditContext: CriticalAuditContext): ImportedSuratMasuk | null {
        const nomorSurat = this.getField(row, colMap, 'nomorSurat');
        const perihal = this.getField(row, colMap, 'perihal');
        // Only skip if BOTH nomor surat and perihal are empty (truly empty row)
        if (!nomorSurat && !perihal) return null;

        // The source No. Agenda; a missing or unusable one leaves numbering automatic.
        const noUrut = nomorUrutSumber(this.getField(row, colMap, 'noUrut')) ?? undefined;
        const tanggalStr = this.getField(row, colMap, 'tanggalSurat');
        // An unreadable date rejects the row here; it is never guessed or left out.
        const parsedDate = parseImportDate(tanggalStr);
        // Optional: an unusable value is left out, and the import report notes it.
        const { tanggal: tanggalDiterima } = tanggalDiterimaImpor(parsedDate, this.getField(row, colMap, 'tanggalDiterima'));
        const dari = this.getField(row, colMap, 'dari');
        const effectiveTahun = parsedDate ? Number(parsedDate.slice(0, 4)) : jakartaYearMonth().year;

        const disposisiRaw = this.getField(row, colMap, 'disposisi');
        const disposisiArr = disposisiRaw
            ? disposisiRaw.split(/[,;]/).map(d => syncSourceText(d).slice(0, 100)).filter(Boolean).slice(0, 10)
            : [];
        const jenisSurat = this.getField(row, colMap, 'jenisSurat') || 'Surat Dinas';
        const kepada = this.getField(row, colMap, 'kepada') || '';
        if (nomorSurat.length > 255) throw new ValidationError('Nomor surat maksimal 255 karakter.');
        if (perihal.length > 2000) throw new ValidationError('Perihal maksimal 2000 karakter.');
        if (dari.length > 255) throw new ValidationError('Pengirim maksimal 255 karakter.');
        if (kepada.length > 255) throw new ValidationError('Penerima maksimal 255 karakter.');
        if (jenisSurat.length > 100) throw new ValidationError('Jenis surat maksimal 100 karakter.');

        const newSurat: ImportedSuratMasuk = {
            unitKerjaId,
            noUrut,
            tahun: effectiveTahun,
            jenisSurat,
            sifatSurat: sifatSuratMasukSumber(this.getField(row, colMap, 'sifatSurat')),
            nomorSurat: nomorSurat || '-',
            tanggalSurat: parsedDate,
            tanggalDiterima,
            perihal: perihal || '',
            dari,
            kepada,
            status: 'belum_dibalas',
            disposisi: disposisiArr.length > 0 ? disposisiArr : null,
            createdBy: auditContext.userId,
        };
        return newSurat;
    }

    private outgoingRecord(row: string[], colMap: Record<string, number>, unitKerjaId: string,
        auditContext: CriticalAuditContext): ImportedSuratKeluar | null {
        const nomorSurat = this.getField(row, colMap, 'nomorSurat');
        const perihal = this.getField(row, colMap, 'perihal');
        // Only skip if BOTH nomor surat and perihal are empty
        if (!nomorSurat && !perihal) return null;

        // The source No. Urut; a missing or unusable one leaves numbering automatic.
        const noUrut = nomorUrutSumber(this.getField(row, colMap, 'noUrut')) ?? undefined;
        const tanggalStr = this.getField(row, colMap, 'tanggalSurat');
        // An unreadable date rejects the row here; it is never guessed or left out.
        const parsedDate = parseImportDate(tanggalStr);
        const kepada = this.getField(row, colMap, 'kepada');
        const effectiveTahun = parsedDate ? Number(parsedDate.slice(0, 4)) : jakartaYearMonth().year;

        // Registers write the type in any letter case ("Fasilitatif", "SUBSTANTIF").
        const klasifikasiJenis = this.getField(row, colMap, 'klasifikasiJenis').toLowerCase();
        const klasifikasiKode = this.getField(row, colMap, 'klasifikasiKode');
        const klasifikasiArsip = this.getField(row, colMap, 'klasifikasiArsip');
        const link = this.getField(row, colMap, 'linkDokumen');
        const naskahDinas = this.getField(row, colMap, 'naskahDinas') || 'Surat Dinas';
        if (nomorSurat.length > 255) throw new ValidationError('Nomor surat maksimal 255 karakter.');
        if (perihal.length > 2000) throw new ValidationError('Perihal maksimal 2000 karakter.');
        if (kepada.length > 2000) throw new ValidationError('Kepada maksimal 2000 karakter.');
        if (naskahDinas.length > 100) throw new ValidationError('Jenis naskah maksimal 100 karakter.');
        if (klasifikasiKode.length > 50) throw new ValidationError('Kode klasifikasi maksimal 50 karakter.');
        if (klasifikasiArsip.length > 2000) throw new ValidationError('Klasifikasi arsip maksimal 2000 karakter.');

        const newSurat: ImportedSuratKeluar = {
            unitKerjaId,
            noUrut,
            tahun: effectiveTahun,
            naskahDinas,
            sifatSurat: normalizeSifatSurat(this.getField(row, colMap, 'sifatSurat')),
            numberingMode: 'manual',
            nomorSurat: nomorSurat || '-',
            tanggalSurat: parsedDate,
            perihal: perihal || '',
            kepada,
            linkDokumen: isWebAddress(link) ? link : null,
            klasifikasiFasilitatif: klasifikasiJenis === 'fasilitatif' ? klasifikasiArsip : null,
            klasifikasiFasilitatifKode: klasifikasiJenis === 'fasilitatif' ? klasifikasiKode : null,
            klasifikasiSubstantif: klasifikasiJenis === 'substantif' ? klasifikasiArsip : null,
            klasifikasiSubstantifKode: klasifikasiJenis === 'substantif' ? klasifikasiKode : null,
            createdBy: auditContext.userId,
        };
        return newSurat;
    }

    /**
     * The rows that will become a new letter although a letter with their
     * number and year is recorded in the unit under another sender: after a
     * sender was corrected in the source, that is the same letter twice. One
     * more lookup, only for numbered rows that name a sender and matched
     * nothing; like the first, it never sees a row the importer may not write.
     */
    private async otherSenderRows<T>(target: ImportTarget<T>, items: PreparedRecord<T>[],
        matchOf: Map<PreparedRecord<T>, SuratImportMatch[]>): Promise<Set<PreparedRecord<T>>> {
        const candidates = items.filter(item => item.key.by === 'nomor' && item.key.pengirim && !matchOf.get(item)?.length);
        if (!candidates.length) return new Set();
        const found = await target.importMatches(candidates.map(({ key }) => {
            const { pengirim: _pengirim, ...numbered } = key as Extract<SuratImportIdentityKey, { by: 'nomor' }>;
            return numbered;
        }));
        return new Set(candidates.filter((_item, index) => found[index]?.some(letter => !letter.isDeleted)));
    }

    /**
     * Every data row as the import reads and admits it, before any lookup or
     * write: null for an empty row, an error for a row rejected before any
     * write, otherwise the record and its import identity. firstRowOf gives
     * the first row of each identity, earlier parts included, so a row
     * repeating an identity can name the row it repeats. A row the importer
     * may not write is invalid like an unreadable one: it is never looked up,
     * synced, or counted as an earlier row, and it writes nothing.
     */
    private prepareRows<T>(dataRows: string[][], { target, build, admit }: RowAdmission<T>) {
        const built = dataRows.map((row, i): { record: T | null } | { error: unknown } => {
            try { return { record: build(row, i) }; } catch (error) { return { error }; }
        });
        const prepared = built.map((item): PreparedRow<T> => {
            if ('error' in item) return item;
            if (!item.record) return null;
            try {
                admit?.(item.record);
                return { record: item.record, key: target.importIdentityKey(item.record) };
            } catch (error) { return { error }; }
        });
        const firstRowOf = new Map<string, number>();
        prepared.forEach((item, index) => {
            const identity = item && 'key' in item ? JSON.stringify(item.key) : undefined;
            if (identity !== undefined && !firstRowOf.has(identity)) firstRowOf.set(identity, index);
        });
        return { built, prepared, firstRowOf };
    }

    /**
     * Import prepared rows in sheet order. One advisory lookup finds rows that
     * are already recorded; every other row goes through canonical creation,
     * which owns numbering, the authoritative duplicate check, audit
     * persistence, and the gated SRIKANDI outbox in one transaction. A failed
     * audit or producer therefore rolls that row back instead of creating an
     * unaudited import.
     *
     * With `resume`, the import starts at resume.startRow and starts no new
     * row after resume.deadlineAt; the result says where to continue.
     *
     * With `sync`, the lookup also returns the recorded letters, and the
     * first source row of an identity updates its letter (see import-sync).
     * A later row repeating that identity never does, so a register that
     * repeats a number cannot flip a letter back and forth.
     */
    private async importRecords<T>(
        dataRows: string[][],
        admission: RowAdmission<T>,
        { unitKerjaId, auditContext, options, resume, sync }: {
            unitKerjaId: string; auditContext: CriticalAuditContext; options: GoogleSheetsRequestOptions;
            resume: ImportResume | undefined; sync: ImportSync | undefined;
        },
        { summary, syncSource, rowNote }: {
            summary: (row: string[]) => RowSummary;
            syncSource: (row: string[]) => ImportSyncSource;
            /** A note on an imported row, such as a source value left out. */
            rowNote?: (row: string[]) => string | undefined;
        },
    ): Promise<ImportResult> {
        const { target, admitInsert } = admission;
        const { built, prepared, firstRowOf } = this.prepareRows(dataRows, admission);
        // Every row as this import reads it. The resume digest covers exactly
        // these values, so a column the import never reads (a formula, a source
        // ID or status note) cannot block resuming.
        const readRows = built.map(item => 'error' in item ? { unreadable: true } : item.record);
        const start = resume?.startRow ?? 0;
        if (resume) assertImportResumable(readRows, resume);
        const recorded = prepared.slice(start).flatMap(item => item && 'key' in item ? [item] : []);
        // One lookup for the whole part: the letters each identity matches,
        // deleted ones included, so a duplicate can say which kind it is.
        const matches = recorded.length ? await target.importMatches(recorded.map(item => item.key)) : [];
        const matchOf = new Map(recorded.map((item, index) => [item, matches[index] ?? []]));
        const alreadyRecorded = new Set(recorded.filter((_item, index) => matches[index]?.length));

        const errors: string[] = [];
        const rows: ImportRowOutcome[] = [];
        const report = (i: number, status: ImportRowStatus, detail: Pick<ImportRowOutcome, 'reason' | 'duplicate' | 'changes'> = {}) =>
            rows.push({ row: i + 1, ...summary(dataRows[i]), status,
                ...(detail.duplicate ? { duplicate: detail.duplicate } : {}),
                ...(detail.reason ? { reason: detail.reason } : {}),
                ...(detail.changes ? { changes: detail.changes } : {}) });
        const earlierRow = (item: PreparedRecord<T>, i: number) => {
            const first = firstRowOf.get(JSON.stringify(item.key));
            return first !== undefined && first < i ? first : undefined;
        };
        const duplicateOf = (item: PreparedRecord<T>, i: number): { duplicate: ImportDuplicateKind; reason: string } => {
            const first = earlierRow(item, i);
            if (first !== undefined) return { duplicate: 'source', reason: sameAsEarlierRow(item.key, first + 1) };
            const letters = matchOf.get(item) ?? [];
            if (letters.length && letters.every(letter => letter.isDeleted)) return { duplicate: 'deleted', reason: SYNC_REASONS.deleted };
            // Nothing was recorded before this import, so the letter the canonical create found came from an
            // earlier row: one the database reads as the same letter, such as a row without a sender.
            const same = letters.length ? -1 : prepared.findIndex((other, index) => index < i && other !== null && 'key' in other && sameImportIdentity(other.key, item.key));
            if (same >= 0) return { duplicate: 'source', reason: sameAsEarlierRow(item.key, same + 1) };
            return { duplicate: 'recorded', reason: ALREADY_RECORDED };
        };
        const otherSender = await this.otherSenderRows(target, recorded, matchOf);
        let importedRows = 0;
        let skippedRows = 0;
        let duplicateRows = 0;
        let updatedRows = 0;
        let nextRow: number | null = null;
        // Sinkron: a numbered and an unnumbered row can match the same letter;
        // only the first one in this part applies to it.
        const syncedLetterRow = new Map<string, number>();

        for (let i = start; i < dataRows.length; i++) {
            if (options.signal?.aborted) throw new AppError('Permintaan impor dibatalkan; baris yang sudah selesai tetap tercatat.', 499);
            // Every part handles at least one row, so a continuation always advances.
            if (resume && i > start && Date.now() >= resume.deadlineAt) { nextRow = i; break; }
            const item = prepared[i];
            if (!item) { skippedRows++; report(i, 'empty', { reason: EMPTY_ROW }); continue; }
            if (alreadyRecorded.has(item as PreparedRecord<T>)) {
                const record = item as PreparedRecord<T>;
                if (!sync || earlierRow(record, i) !== undefined) {
                    duplicateRows++; report(i, 'duplicate', duplicateOf(record, i)); continue;
                }
                const letters = matchOf.get(record)!;
                const sameLetter = letters.length === 1 ? syncedLetterRow.get(letters[0].id) : undefined;
                if (sameLetter !== undefined) {
                    duplicateRows++;
                    report(i, 'duplicate', { duplicate: 'source', reason: `Surat yang sama sudah dicocokkan dengan baris data ke-${sameLetter + 1} pada sumber ini.` });
                    continue;
                }
                if (letters.length === 1) syncedLetterRow.set(letters[0].id, i);
                const source = syncSource(dataRows[i]);
                const outcome = await syncImportedLetter(target.sync, letters, source.values, sync, unitKerjaId, auditContext, source.counterpart);
                if (outcome.status === 'updated') updatedRows++; else duplicateRows++;
                const { status, ...detail } = outcome;
                report(i, status, detail);
                continue;
            }
            try {
                if ('error' in item) throw item.error;
                if (options.signal?.aborted) throw new AppError('Permintaan impor dibatalkan.', 499);
                admitInsert?.(item.record);
                const created = await target.createImported(item.record, auditContext, options) as { noUrut?: unknown } | null;
                importedRows++;
                // A source number already used, or not a number, was replaced by the next one.
                const nomor = catatanNomorUrutImpor(target.nomorUrut, summary(dataRows[i]).no, created?.noUrut);
                const alasan = [otherSender.has(item) ? OTHER_SENDER : null, nomor, rowNote?.(dataRows[i])].filter(Boolean).join(' ');
                report(i, 'imported', alasan ? { reason: alasan } : {});
            } catch (error) {
                if (error instanceof DuplicateSuratImportError) {
                    duplicateRows++; report(i, 'duplicate', duplicateOf(item as PreparedRecord<T>, i)); continue;
                }
                const failure = this.rowFailure(error, i + 1, errors.length < 20);
                if (errors.length < 20) errors.push(`Row ${i + 1}: ${failure.message} (${failure.code})`);
                skippedRows++;
                report(i, 'invalid', { reason: failure.message });
            }
        }

        return {
            success: errors.length === 0,
            totalRows: dataRows.length,
            importedRows,
            skippedRows,
            duplicateRows,
            updatedRows,
            errors: errors.slice(0, 20), // Limit error list
            rows,
            ...(resume ? { startRow: start, nextRow, ...(nextRow === null ? {} : { prefixHash: importPrefixHash(readRows, nextRow) }) } : {}),
        };
    }

    /**
     * Get field value from row using column map
     */
    private getField(row: string[], colMap: Record<string, number>, fieldName: string): string {
        const idx = colMap[fieldName];
        if (idx === undefined || idx >= row.length) return '';
        return syncSourceText(row[idx] || '');
    }
}

export const googleDriveImportService = new GoogleDriveImportService();
