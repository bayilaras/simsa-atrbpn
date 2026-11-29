import { z } from 'zod';

/**
 * Query parameters of list endpoints whose handlers read req.query directly.
 * Validated here, so a value the handler would turn into NaN, a negative
 * OFFSET or a whole-table page answers 400 before it reaches a query. The
 * handlers keep their own defaults; other keys pass through unchanged.
 */

// A single decimal string: repeated parameters (arrays), signs, decimals and
// exponents are refused rather than coerced.
export const queryInteger = (min: number, max: number) => z.string().regex(/^\d{1,9}$/)
    .transform(Number).pipe(z.number().int().min(min).max(max));

/** The largest page any list endpoint returns; the frontend asks for at most 100. */
export const BATAS_BARIS_HALAMAN = 100;

export const daftarQuerySchema = z.object({
    page: queryInteger(1, 1_000_000).optional(),
    limit: queryInteger(1, BATAS_BARIS_HALAMAN).optional(),
    offset: queryInteger(0, 100_000_000).optional(),
    // Reminder windows: up to ten years ahead.
    daysAhead: queryInteger(1, 3_650).optional(),
}).passthrough();

/** Optional year filter; an empty value means no filter, anything else must be 2000-2100. */
export const tahunQuery = z.union([z.literal('').transform(() => undefined), queryInteger(2000, 2100)]).optional();

/** Endpoints that read only `tahun` from the query string. */
export const tahunQuerySchema = z.object({ tahun: tahunQuery }).passthrough();

const uuid = z.string().uuid();
const teksCari = z.string().max(200);

export const lokasiSimpanQuerySchema = daftarQuerySchema.extend({
    level: z.enum(['gedung', 'ruang', 'rak', 'box']).optional(),
    parentId: z.union([z.literal('null'), uuid]).optional(),
    search: teksCari.optional(),
});

export const auditLogQuerySchema = daftarQuerySchema.extend({
    entityId: uuid.optional(),
    userId: uuid.optional(),
    search: teksCari.optional(),
});

export const pencarianQuerySchema = z.object({
    // Each word adds predicates to eight queries; longer text is not a search.
    q: z.string().max(200).optional(),
    modules: z.string().max(100).optional(),
    tahun: queryInteger(2000, 2100).optional(),
    page: queryInteger(1, 1_000).optional(),
    limit: queryInteger(1, BATAS_BARIS_HALAMAN).optional(),
}).passthrough();

export const disposalReportBodySchema = z.object({
    unitKerjaId: z.string().trim().min(1).max(50).optional(),
    archiveIds: z.array(uuid).max(500).optional(),
}).strict();
