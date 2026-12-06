import { z } from 'zod';
import { jakartaDate } from '../../utils/jakarta-date.js';
import { hasUnsafeFileNameChars } from '../../utils/upload-security.js';

export const uuidSchema = z.string().uuid();

export const dateSchema = z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus berformat TTTT-BB-HH, misalnya 2026-01-31')
    .refine((value) => {
        const parsed = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(parsed.getTime())
            && parsed.toISOString().slice(0, 10) === value;
    }, 'Tanggal tidak valid')
    // Tahun 0001-0099 dibaca Date.UTC sebagai 19xx; surat dan arsip tidak ada yang sebelum 1900.
    .refine((value) => value >= '1900-01-01', 'Tanggal tidak boleh sebelum tahun 1900');

export const optionalNomorSuratSchema = z.preprocess(
    value => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string('Nomor surat tidak valid').trim().min(1, 'Nomor surat wajib diisi')
        .max(255, 'Nomor surat maksimal 255 karakter').optional(),
);

/**
 * No. Agenda / No. Urut typed on a create form (surat-nomor-urut.ts). Blank
 * means automatic numbering; the bound matches the import reader's.
 */
export const nomorUrutManualSchema = (label: string) => z.preprocess(
    value => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.coerce.number(`${label} harus berupa angka`).int(`${label} harus berupa bilangan bulat`)
        .min(1, `${label} harus antara 1 dan 999999`).max(999_999, `${label} harus antara 1 dan 999999`).optional(),
);

/**
 * The updatedAt an edit form loaded (optimistic concurrency). Optional, so a
 * browser still running the previous release saves as before.
 */
export const updatedAtDimuatSchema = z.preprocess(
    value => value === null || value === '' ? undefined : value,
    z.coerce.date('Versi data tidak dikenali. Muat ulang halaman, lalu ulangi perubahan Anda.').optional(),
);

const PESAN_LOKASI_BERKAS_TIDAK_VALID = 'Berkas unggahan tidak dapat dikenali. Unggah ulang berkas.';
const PESAN_LINK_DOKUMEN_TIDAK_VALID = 'Link dokumen harus berupa alamat lengkap, misalnya https://contoh.go.id/berkas';

/** Isian teks opsional dengan pesan batas panjang berbahasa Indonesia. */
export const teksMaks = (label: string, maks: number) =>
    z.string(`${label} tidak valid`).max(maks, `${label} maksimal ${maks} karakter`);

export type SuratBlobFolder = 'surat-masuk' | 'surat-keluar';

/** Accept only canonical private object locators created for the expected record type. */
export function privateObjectLocatorSchema(folder: SuratBlobFolder) {
    return z.string()
        .max(2048, PESAN_LOKASI_BERKAS_TIDAK_VALID)
        .superRefine((value, ctx) => {
            try {
                const url = new URL(value);
                const decodedPath = decodeURIComponent(url.pathname);
                const expectedPrefix = `/${folder}/`;
                const privateBlobSuffix = '.private.blob.vercel-storage.com';
                const pathSegments = decodedPath.split('/');

                if (
                    url.protocol !== 'https:' ||
                    !url.hostname.endsWith(privateBlobSuffix) ||
                    url.hostname.length <= privateBlobSuffix.length ||
                    url.port !== '' ||
                    !decodedPath.startsWith(expectedPrefix) ||
                    decodedPath.length <= expectedPrefix.length ||
                    decodedPath.includes('\\') ||
                    pathSegments.some((segment) => segment === '.' || segment === '..') ||
                    url.username ||
                    url.password ||
                    url.search ||
                    url.hash
                ) {
                    ctx.addIssue({
                        code: 'custom',
                        message: PESAN_LOKASI_BERKAS_TIDAK_VALID,
                    });
                }
            } catch {
                ctx.addIssue({
                    code: 'custom',
                    message: PESAN_LOKASI_BERKAS_TIDAK_VALID,
                });
            }
        });
}

export const paginationSchema = z.object({
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const alasanText = z.string('Alasan wajib diisi')
    .trim()
    .min(10, 'Alasan minimal 10 karakter')
    .max(2000, 'Alasan maksimal 2000 karakter');

export const alasanSchema = z.object({ alasan: alasanText }).strict();

/** Badan DELETE surat: alasan boleh kosong untuk klien lama; bila dikirim, aturannya sama dengan alasan lain. */
export const hapusSuratSchema = z.object({ alasan: alasanText.optional() });

export const batasWaktuSchema = dateSchema.refine(
    (value) => value >= jakartaDate(),
    'Batas waktu tidak boleh sebelum hari ini',
);

export const safeFileOriginalNameSchema = z.string('Nama berkas tidak valid')
    .trim()
    .min(1, 'Nama berkas tidak valid')
    .max(200, 'Nama berkas maksimal 200 karakter')
    .refine((val) => !hasUnsafeFileNameChars(val), 'Nama berkas memuat karakter yang tidak diizinkan');

function isSafeHttpDocumentUrl(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 2048 || /\s|[\u0000-\u001f\u007f]/.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:')
            && parsed.username === ''
            && parsed.password === ''
            && Boolean(parsed.hostname);
    } catch {
        return false;
    }
}

export const safeOptionalDocumentUrlSchema = z
    .string(PESAN_LINK_DOKUMEN_TIDAK_VALID)
    .max(2048, PESAN_LINK_DOKUMEN_TIDAK_VALID)
    .refine((val) => val === '' || isSafeHttpDocumentUrl(val), PESAN_LINK_DOKUMEN_TIDAK_VALID)
    .optional()
    .or(z.literal(''));
