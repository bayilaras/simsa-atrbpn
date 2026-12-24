import { z } from 'zod';
import { pesanCabangUnion } from '../pesan-zod.js';
import { jakartaDate } from '../../utils/jakarta-date.js';
import { parseJsonObjectString } from '../../utils/json-objek-teks.js';
import { PESAN_DITERIMA_SEBELUM_TANGGAL_SURAT, PESAN_DITERIMA_SETELAH_HARI_INI } from '../../services/tanggal-diterima.js';
import { KATEGORI_PERLU_DILENGKAPI } from '../../services/perlu-dilengkapi.constants.js';
import { ACUAN_TANGGAL_SURAT_MASUK, URUTAN_DAFTAR_SURAT, URUTAN_DAFTAR_SURAT_MASUK } from '../../services/urutan-daftar-surat.constants.js';
import { LETTER_FORM_TEXT_MAX_CHARS } from '../../services/letter-text-fields.js';
import {
    alasanText,
    batasWaktuSchema,
    dateSchema,
    nomorUrutManualSchema,
    optionalNomorSuratSchema,
    paginationSchema,
    privateObjectLocatorSchema,
    safeFileOriginalNameSchema,
    safeOptionalDocumentUrlSchema,
    teksMaks,
    updatedAtDimuatSchema,
    uuidSchema,
} from './common.schemas.js';

export const nextSuratNumberQuerySchema = z.object({
    unitKerjaId: z.string().trim().min(1).max(50).optional(),
    tahun: z.coerce.number().int().min(2000).max(2100).optional(),
    tanggalSurat: dateSchema.optional(),
    naskahDinas: z.string().trim().max(100).optional(),
    // No. Agenda / No. Urut typed on the form; the preview number uses it.
    noUrut: z.coerce.number().int().min(1).max(999_999).optional(),
}).strict();

// ==================== Rangkaian & Disposisi ====================

export const disposisiTargetSchema = z.object({
    unitKerjaId: z.string('Unit tujuan disposisi tidak valid').trim()
        .min(1, 'Unit tujuan disposisi wajib diisi').max(50, 'Unit tujuan disposisi tidak valid'),
    batasWaktu: batasWaktuSchema.nullish(),
    penanggungJawab: z.boolean('Penanda penanggung jawab disposisi tidak valid').optional().default(false),
}).strict();

export const disposisiTargetsSchema = z.array(disposisiTargetSchema)
    .min(1, 'Pilih minimal satu unit tujuan')
    .max(10, 'Unit tujuan disposisi maksimal 10')
    .superRefine((targets, ctx) => {
        const ids = targets.map((target) => target.unitKerjaId);
        if (new Set(ids).size !== ids.length) {
            ctx.addIssue({ code: 'custom', message: 'Unit tujuan disposisi tidak boleh ganda' });
        }
        if (targets.filter((target) => target.penanggungJawab).length > 1) {
            ctx.addIssue({ code: 'custom', message: 'Penanggung jawab (Unit Pengolah) hanya boleh satu' });
        }
    });

export const disposisiRoutingSchema = z.object({
    targets: disposisiTargetsSchema,
    // Registrasi multipart di-parse multer SETELAH sanitizer global, sehingga
    // MULTILINE_FIELDS tidak pernah melihatnya; normalisasi baris baru di sini [T5-3].
    instruksi: z.string('Instruksi disposisi tidak valid').max(2000, 'Instruksi disposisi maksimal 2000 karakter')
        .transform((value) => value.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim())
        .nullish(),
    labelTambahan: z.array(
        z.string('Label disposisi tidak valid').trim()
            .min(1, 'Label disposisi tidak boleh kosong').max(100, 'Label disposisi maksimal 100 karakter'),
        'Label disposisi tidak valid',
    ).max(10, 'Label disposisi maksimal 10').optional(),
}).strict();
export type DisposisiRoutingInput = z.infer<typeof disposisiRoutingSchema>;

const legacyDisposisiLabels = z.union([
    z.string().trim().max(100, 'Label disposisi maksimal 100 karakter'),
    z.array(z.string().trim().max(100, 'Label disposisi maksimal 100 karakter')).max(20, 'Label disposisi maksimal 20'),
])
    .transform((value) => {
        if (Array.isArray(value)) return value;
        if (!value) return undefined;
        return [value];
    });

export const tindakLanjutInputSchema = z.object({
    jenis: z.enum(['surat_masuk', 'surat_keluar']),
    suratId: uuidSchema,
    jenisRelasi: z.enum(['balasan', 'tindak_lanjut', 'menjelaskan', 'merujuk']),
    distribusiId: uuidSchema.optional(),
}).strict();
export type TindakLanjutInput = z.infer<typeof tindakLanjutInputSchema>;

/** Tanggal surat sampai di kantor: opsional, paling lambat hari ini (WIB); string kosong mengosongkan. */
const tanggalDiterimaSchema = z.preprocess(
    (nilai) => (nilai === '' ? null : nilai),
    dateSchema.refine((nilai) => nilai <= jakartaDate(), PESAN_DITERIMA_SETELAH_HARI_INI).nullable(),
).optional();

/** Surat tidak diterima sebelum bertanggal; diperiksa bila kedua tanggal dikirim. */
function cekTanggalDiterima(data: { tanggalSurat?: string; tanggalDiterima?: string | null }, ctx: z.RefinementCtx) {
    if (data.tanggalSurat && data.tanggalDiterima && data.tanggalDiterima < data.tanggalSurat) {
        ctx.addIssue({ code: 'custom', path: ['tanggalDiterima'], message: PESAN_DITERIMA_SEBELUM_TANGGAL_SURAT });
    }
}

// ==================== Surat Masuk ====================

const suratMasukFieldsSchema = z.object({
    unitKerjaId: z.string('Unit kerja wajib diisi').min(1, 'Unit kerja wajib diisi').max(50, 'Unit kerja tidak valid'),
    noUrut: nomorUrutManualSchema('No. Agenda'),
    tahun: z.coerce.number('Tahun harus berupa angka').int('Tahun harus berupa bilangan bulat')
        .min(2000, 'Tahun harus antara 2000 dan 2100').max(2100, 'Tahun harus antara 2000 dan 2100').optional(),
    jenisSurat: teksMaks('Jenis surat', 100).optional(),
    sifatSurat: teksMaks('Sifat surat', 50).optional(),
    nomorSurat: optionalNomorSuratSchema,
    tanggalSurat: z.string('Tanggal surat wajib diisi').pipe(dateSchema),
    tanggalDiterima: tanggalDiterimaSchema,
    perihal: z.string('Perihal wajib diisi').min(1, 'Perihal wajib diisi').max(2000, 'Perihal maksimal 2000 karakter'),
    dari: z.string('Pengirim wajib diisi').min(1, 'Pengirim wajib diisi').max(255, 'Pengirim maksimal 255 karakter'),
    kepada: teksMaks('Penerima', 255).optional(),
    status: z.literal('belum_dibalas', 'Status surat tidak valid').optional().default('belum_dibalas'),
    disposisi: z.preprocess(parseJsonObjectString, z.union(
        [disposisiRoutingSchema, legacyDisposisiLabels],
        { error: (isu) => pesanCabangUnion(isu) ?? 'Disposisi tidak valid. Periksa unit tujuan dan batas waktunya.' },
    )).optional(),
    referensi: z.preprocess(parseJsonObjectString, z.object({
        jenis: z.literal('surat_keluar', 'Surat rujukan tidak valid'),
        id: z.string('Surat rujukan tidak valid').uuid('Surat rujukan tidak valid'),
    }, 'Surat rujukan tidak valid').strict()).optional(),
    keterangan: teksMaks('Keterangan', 2000).optional(),
    linkDokumen: safeOptionalDocumentUrlSchema,
    filePath: privateObjectLocatorSchema('surat-masuk').optional(),
    fileOriginalName: safeFileOriginalNameSchema.optional(),
    klasifikasiKode: teksMaks('Kode klasifikasi', 50).optional(),
    klasifikasiUraian: teksMaks('Uraian klasifikasi', 1000).optional(),
    klasifikasiItemId: z.coerce.number('Klasifikasi arsip tidak valid').int('Klasifikasi arsip tidak valid')
        .positive('Klasifikasi arsip tidak valid').nullable().optional(),
    jraItemId: z.coerce.number('Pilihan JRA tidak valid').int('Pilihan JRA tidak valid')
        .positive('Pilihan JRA tidak valid').nullable().optional(),
});

export const createSuratMasukSchema = suratMasukFieldsSchema.superRefine(cekTanggalDiterima);

export const updateSuratMasukSchema = suratMasukFieldsSchema.partial()
    .omit({ unitKerjaId: true, status: true, disposisi: true, referensi: true, noUrut: true, tahun: true })
    .extend({
        disposisi: z.union([
            z.string().trim().max(100, 'Label disposisi maksimal 100 karakter'),
            z.array(z.string().trim().max(100, 'Label disposisi maksimal 100 karakter')).max(20, 'Label disposisi maksimal 20'),
        ], 'Disposisi tidak valid')
            .pipe(legacyDisposisiLabels).optional(),
        alasan: alasanText.optional(),
        expectedUpdatedAt: updatedAtDimuatSchema,
    })
    .superRefine(cekTanggalDiterima);

export const querySuratMasukSchema = paginationSchema.extend({
    unitKerjaId: z.string().optional(),
    tahun: z.coerce.number().int().min(2000).max(2100).optional(),
    tanggalDari: dateSchema.optional(),
    tanggalSampai: dateSchema.optional(),
    jenisSurat: z.string().max(100).optional(),
    sifatSurat: z.enum([
        'biasa', 'segera', 'sangat_segera', 'terbatas', 'rahasia', 'sangat_rahasia', 'undangan', 'penting',
    ]).optional(),
    // belum_diproses dan sedang_diproses memecah belum_dibalas menurut ada-tidaknya disposisi atau tindak lanjut.
    status: z.enum(['pending', 'diproses', 'selesai', 'arsip', 'belum_dibalas', 'sudah_dibalas', 'belum_diproses', 'sedang_diproses']).optional(),
    disposisi: z.string().max(100).optional(),
    disposisiUnitId: z.string().trim().min(1).max(50).optional(),
    search: z.string().max(255).optional(),
    urutan: z.enum(URUTAN_DAFTAR_SURAT_MASUK).optional(),
    acuanTanggal: z.enum(ACUAN_TANGGAL_SURAT_MASUK).optional(),
});

/** Daftar Surat Terhapus (Super Admin). */
export const querySuratTerhapusSchema = paginationSchema.extend({
    unitKerjaId: z.string().trim().min(1).max(50).optional(),
    search: z.string().max(255).optional(),
});

// ==================== Surat Keluar ====================

const suratKeluarBaseSchema = z.object({
    unitKerjaId: z.string().min(1, 'Unit kerja wajib diisi').max(50),
    tahun: z.coerce.number().int().min(2000).max(2100).optional(),
    naskahDinas: z.string().max(100).optional(),
    sifatSurat: z.string().max(50).optional(),
    numberingMode: z.enum(['auto', 'manual']).optional(),
    nomorSurat: optionalNomorSuratSchema,
    tanggalSurat: dateSchema,
    perihal: z.string().min(1, 'Perihal wajib diisi').max(2000),
    kepada: z.string().min(1, 'Kepada wajib diisi').max(2000),
    linkDokumen: safeOptionalDocumentUrlSchema,
    balasanUntuk: uuidSchema.optional().nullable(),
    asalNaskah: z.enum(['inisiatif', 'tindak_lanjut']).optional(),
    tindakLanjut: z.preprocess(parseJsonObjectString, tindakLanjutInputSchema).optional(),
    klasifikasiFasilitatifKode: z.string().max(50).optional(),
    klasifikasiFasilitatif: z.string().max(2000).optional(),
    klasifikasiSubstantifKode: z.string().max(50).optional(),
    klasifikasiSubstantif: z.string().max(2000).optional(),
    klasifikasiItemId: z.coerce.number().int().positive().nullable().optional(),
    jraItemId: z.coerce.number().int().positive().nullable().optional(),
    klasifikasiKeamanan: z.enum(['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']).optional(),
    filePath: privateObjectLocatorSchema('surat-keluar').optional(),
    fileOriginalName: safeFileOriginalNameSchema.optional(),
});

export const createSuratKeluarSchema = suratKeluarBaseSchema
    .extend({
        klasifikasiKeamanan: z.enum(['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']).default('biasa'),
        noUrut: nomorUrutManualSchema('No. Urut'),
    })
    .superRefine((value, ctx) => {
        const effectiveNumberingMode = value.numberingMode
            ?? (value.nomorSurat ? 'manual' : 'auto');
        if (effectiveNumberingMode === 'auto' && value.nomorSurat) {
            ctx.addIssue({
                code: 'custom',
                path: ['nomorSurat'],
                message: 'Nomor preview tidak boleh dikirim pada mode penomoran otomatis',
            });
        }
        if (effectiveNumberingMode === 'manual' && !value.nomorSurat) {
            ctx.addIssue({
                code: 'custom',
                path: ['nomorSurat'],
                message: 'Nomor surat wajib diisi pada mode manual',
            });
        }
        const punyaInduk = Boolean(value.tindakLanjut || value.balasanUntuk);
        if (value.asalNaskah === 'inisiatif' && punyaInduk) {
            ctx.addIssue({ code: 'custom', path: ['asalNaskah'], message: 'Surat inisiatif tidak boleh memiliki surat induk' });
        }
        if (value.asalNaskah === 'tindak_lanjut' && !punyaInduk) {
            ctx.addIssue({ code: 'custom', path: ['tindakLanjut'], message: 'Tindak lanjut memerlukan surat induk' });
        }
        if (value.tindakLanjut && value.balasanUntuk && value.tindakLanjut.suratId !== value.balasanUntuk) {
            ctx.addIssue({ code: 'custom', path: ['balasanUntuk'], message: 'Surat yang dibalas harus sama dengan surat induk tindak lanjut' });
        }
    })
    .transform(({ balasanUntuk, ...value }) => {
        const tindakLanjut = value.tindakLanjut
            ?? (balasanUntuk ? { jenis: 'surat_masuk' as const, suratId: balasanUntuk, jenisRelasi: 'balasan' as const } : undefined);
        return { ...value, tindakLanjut, asalNaskah: tindakLanjut ? 'tindak_lanjut' as const : value.asalNaskah };
    });

export const updateSuratKeluarSchema = suratKeluarBaseSchema
    .omit({ unitKerjaId: true, numberingMode: true, asalNaskah: true, tindakLanjut: true, balasanUntuk: true, tahun: true })
    .partial()
    .extend({
        alasan: alasanText.optional(),
        expectedUpdatedAt: updatedAtDimuatSchema,
    });

export const querySuratKeluarSchema = paginationSchema.extend({
    unitKerjaId: z.string().optional(),
    tahun: z.coerce.number().int().min(2000).max(2100).optional(),
    tanggalDari: dateSchema.optional(),
    tanggalSampai: dateSchema.optional(),
    naskahDinas: z.string().max(100).optional(),
    klasifikasiFasilitatif: z.string().max(255).optional(),
    klasifikasiSubstantif: z.string().max(255).optional(),
    status: z.enum(['draft', 'dikirim', 'arsip']).optional(),
    persetujuan: z.enum(['menunggu_saya', 'draft_saya']).optional(),
    search: z.string().max(255).optional(),
    urutan: z.enum(URUTAN_DAFTAR_SURAT).optional(),
});

export type CreateSuratMasuk = z.infer<typeof createSuratMasukSchema>;
export type UpdateSuratMasuk = z.infer<typeof updateSuratMasukSchema>;
export type QuerySuratMasuk = z.infer<typeof querySuratMasukSchema>;

export type CreateSuratKeluar = z.infer<typeof createSuratKeluarSchema>;
export type UpdateSuratKeluar = z.infer<typeof updateSuratKeluarSchema>;
export type QuerySuratKeluar = z.infer<typeof querySuratKeluarSchema>;

// ==================== Letter form prefill ====================

export const letterPrefillSchema = z.object({
    extractedText: z.string('Teks surat wajib diisi')
        .min(1, 'Teks surat wajib diisi')
        .max(LETTER_FORM_TEXT_MAX_CHARS, `Teks surat maksimal ${LETTER_FORM_TEXT_MAX_CHARS} karakter`),
}).strict();

export type LetterPrefillInput = z.infer<typeof letterPrefillSchema>;

// ==================== Distribution & Rangkaian ====================

export const createDistributionSchema = z.object({
    suratMasukId: uuidSchema,
    sourceUnitId: z.string().min(1, 'Unit asal wajib diisi').max(50),
    targetUnitId: z.string().min(1, 'Unit tujuan wajib diisi').max(50).optional(),
    instruction: z.string().max(2000).nullish(),
    ccUnits: z.array(z.string().max(50)).max(20, 'Tembusan maksimal 20 unit').optional(),
    batasWaktu: batasWaktuSchema.nullish(),
    penanggungJawab: z.boolean().optional(),
    targets: disposisiTargetsSchema.optional(),
}).superRefine((value, ctx) => {
    if (!value.targetUnitId && !value.targets) {
        ctx.addIssue({ code: 'custom', path: ['targets'], message: 'Pilih minimal satu unit tujuan' });
    } else if (value.targetUnitId && value.targets) {
        ctx.addIssue({ code: 'custom', path: ['targets'], message: 'Unit tujuan terkirim dua kali. Muat ulang halaman, lalu coba lagi.' });
    }
}).transform((value) => ({
    suratMasukId: value.suratMasukId,
    sourceUnitId: value.sourceUnitId,
    instruksi: value.instruction ?? null,
    ccUnits: value.ccUnits,
    bentuk: value.targets ? 'jamak' as const : 'tunggal' as const,
    targets: value.targets ?? [{
        unitKerjaId: value.targetUnitId as string,
        batasWaktu: value.batasWaktu ?? null,
        penanggungJawab: value.penanggungJawab ?? false,
    }],
}));

export const rejectDistributionSchema = z.object({
    reason: z.string().min(1, 'Alasan penolakan harus diisi').max(2000),
});

export const processDistributionSchema = z.union([
    z.object({ penyelesaianSuratKeluarId: uuidSchema }).strict(),
    z.object({ catatanPenyelesaian: z.string().trim().min(10, 'Catatan penyelesaian minimal 10 karakter').max(2000) }).strict(),
]);
export type ProcessDistributionInput = z.infer<typeof processDistributionSchema>;
export type CreateDistribution = z.infer<typeof createDistributionSchema>;
export type RejectDistribution = z.infer<typeof rejectDistributionSchema>;

export const selesaiRangkaianSchema = z.object({ catatan: alasanText }).strict();
export const berkaskanSchema = z.object({
    unitPengolahId: z.string().trim().min(1).max(50),
    klasifikasiItemId: z.coerce.number().int().positive(),
    konfirmasi: z.literal(true, { message: 'Konfirmasi dua langkah wajib' }),
    catatan: z.string().trim().max(2000).optional(),
}).strict();
/**
 * Arsipkan Berkas: menutup alur surat dan membuat berkas arsipnya. Unit
 * pengolah dan klasifikasi wajib untuk rangkaian yang belum diberkaskan
 * (diperiksa layanan); pemicu retensi tidak diterima dari klien.
 */
export const arsipkanRangkaianSchema = z.object({
    unitPengolahId: z.string().trim().min(1).max(50).optional(),
    klasifikasiItemId: z.coerce.number().int().positive().optional(),
    jraItemId: z.coerce.number().int().positive(),
    nomorBerkas: z.string().trim().min(1, 'Nomor berkas wajib diisi').max(100),
    uraianBerkas: z.string().trim().min(1, 'Uraian berkas wajib diisi').max(2000),
    klasifikasiKeamanan: z.enum(['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']).optional(),
    storageLocationId: uuidSchema.optional(),
    lokasiFc: z.string().trim().max(50).optional(),
    lokasiLaci: z.string().trim().max(50).optional(),
    lokasiFolder: z.string().trim().max(50).optional(),
    keterangan: z.string().trim().max(2000).optional(),
    catatan: z.string().trim().max(2000).optional(),
    catatPemicuRetensi: z.boolean().optional(),
    konfirmasi: z.literal(true, { message: 'Konfirmasi pengarsipan permanen wajib' }),
}).strict();
export type ArsipkanRangkaian = z.infer<typeof arsipkanRangkaianSchema>;
export const unitPengolahSchema = z.object({ unitPengolahId: z.string().trim().min(1).max(50) }).strict();
export const tautanSchema = z.object({
    jenis: z.enum(['surat_masuk', 'surat_keluar']),
    suratId: uuidSchema,
    keAnggotaId: uuidSchema,
    jenisRelasi: z.enum(['balasan', 'tindak_lanjut', 'menjelaskan', 'merujuk']),
    keterangan: z.string().trim().max(2000).nullish(),
}).strict();
export const tautanKeSuratSchema = z.object({
    jenis: z.enum(['surat_masuk', 'surat_keluar']),
    suratId: uuidSchema,
    keJenis: z.enum(['surat_masuk', 'surat_keluar']),
    keSuratId: uuidSchema,
    jenisRelasi: z.enum(['balasan', 'tindak_lanjut', 'menjelaskan', 'merujuk']),
    keterangan: z.string().trim().max(2000).nullish(),
}).strict();
export const gabungSchema = z.object({ sumberId: uuidSchema, alasan: alasanText }).strict();
export const ajukanAksesSchema = z.object({
    purpose: z.string().trim().min(20, 'Tujuan akses minimal 20 karakter').max(2000),
    accessMode: z.enum(['view', 'download']).default('view'),
}).strict();

export const lacakQuerySchema = z.object({
    q: z.string().trim().min(3, 'Kata kunci minimal 3 karakter').max(100, 'Kata kunci maksimal 100 karakter'),
    tahun: z.coerce.number().int().min(2000).max(2100).optional(),
    mode: z.enum(['lacak', 'referensi', 'cek']).default('lacak'),
    limit: z.coerce.number().int().min(1).max(8).default(8),
    jenis: z.enum(['surat_masuk', 'surat_keluar']).optional(),
});
export type LacakQuery = z.infer<typeof lacakQuerySchema>;

export const daftarRangkaianQuerySchema = z.object({
    unitPengolahId: z.string().trim().min(1).max(50).optional(),
    status: z.enum(['aktif', 'selesai', 'diberkaskan']).optional(),
    asal: z.enum(['surat_masuk', 'inisiatif', 'data_lama']).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
export type DaftarRangkaianQuery = z.infer<typeof daftarRangkaianQuerySchema>;

const benderaQuerySchema = z.enum(['true', 'false']).default('false').transform((value) => value === 'true');
export const perluDilengkapiQuerySchema = z.object({
    kategori: z.enum(KATEGORI_PERLU_DILENGKAPI).optional(),
    tampilkanDataLama: benderaQuerySchema,
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
export type PerluDilengkapiQuery = z.infer<typeof perluDilengkapiQuerySchema>;
export const ringkasanPerluDilengkapiQuerySchema = z.object({ tampilkanDataLama: benderaQuerySchema }).strict();
export type RingkasanPerluDilengkapiQuery = z.infer<typeof ringkasanPerluDilengkapiQuerySchema>;
export const tandaiInisiatifSchema = z.preprocess((value) => value ?? {}, z.object({}).strict());
