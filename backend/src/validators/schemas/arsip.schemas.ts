import { z } from 'zod';
import { LEGACY_PERMANENT_TRANSFER_READ_ONLY_MESSAGE } from '../../utils/permanent-transfer-policy';
import {
    MAX_NOTIFICATION_ID_LENGTH,
    MAX_NOTIFICATION_READ_IDS,
    NOTIFICATION_ID_PATTERN,
} from '../../utils/notification-id.js';
import { jakartaDate } from '../../utils/jakarta-date.js';
import { PESAN_JATUH_TEMPO_LAMPAU } from '../../services/archive-lending.constants.js';
import {
    dateSchema,
    paginationSchema,
    updatedAtDimuatSchema,
    uuidSchema,
} from './common.schemas.js';

// ==================== Arsip schemas ====================

export const retentionTriggerTypeSchema = z.enum([
    'kegiatan_selesai',
    'berkas_ditutup',
    'serah_terima',
    'penetapan',
    'lainnya',
]);

const retentionMetadataFields = {
    jraKode: z.string().max(50).optional(),
    jraUraian: z.string().max(2000).optional(),
    retensiAktif: z.string().max(50).optional(),
    retensiInaktif: z.string().max(50).optional(),
    tanggalKadaluarsa: dateSchema.optional(),
    hasilAkhir: z.enum(['Musnah', 'Permanen', 'Dinilai Kembali']).optional(),
    retentionTriggerType: retentionTriggerTypeSchema.optional(),
    retentionTriggerLabel: z.string().max(255).optional(),
    retentionTriggerDate: dateSchema.optional(),
    retentionTriggerEvidence: z.string().max(4000).optional(),
    jraVersion: z.string().max(100).optional(),
    jraReference: z.string().max(2000).optional(),
};

const archiveItemRegistrationSchema = z.object({
    nomor: z.string().trim().min(1).max(100),
    uraian: z.string().trim().min(1).max(2000),
    perkembangan: z.enum(['Asli', 'Salinan', 'Tembusan']),
    tanggal: dateSchema,
    jumlah: z.coerce.number().int().min(1).max(10000),
    mediaType: z.string().trim().max(50).optional(),
    lokasiFc: z.string().trim().max(50).optional(),
    lokasiLaci: z.string().trim().max(50).optional(),
    lokasiFolder: z.string().trim().max(50).optional(),
}).strict();

function rejectDirectRetentionTrigger(
    data: Record<string, unknown>,
    ctx: z.RefinementCtx,
) {
    const fields = [
        'retentionTriggerType',
        'retentionTriggerLabel',
        'retentionTriggerDate',
        'retentionTriggerEvidence',
        'tanggalKadaluarsa',
        'hasilAkhir',
    ] as const;
    for (const field of fields) {
        const value = data[field];
        if (value !== undefined && value !== null && value !== '') {
            ctx.addIssue({
                code: 'custom',
                path: [field],
                message: field === 'hasilAkhir'
                    ? 'Hasil akhir hanya boleh berasal dari snapshot JRA atau keputusan appraisal efektif'
                    : field === 'tanggalKadaluarsa'
                        ? 'Tanggal kedaluwarsa dihitung sistem dari snapshot JRA dan peristiwa retensi terverifikasi'
                        : 'Catat pemicu setelah registrasi melalui workflow peristiwa retensi dan verifikasi independen',
            });
        }
    }
}

export const archiveRegistrationSchema = z.object({
    nomorBerkas: z.string().trim().min(1, 'Nomor berkas wajib diisi').max(100),
    kodeKlasifikasi: z.string().trim().max(50).optional(),
    klasifikasiItemId: z.coerce.number().int().positive().optional(),
    klasifikasiArsip: z.string().trim().max(2000).optional(),
    uraianBerkas: z.string().trim().min(1, 'Uraian berkas wajib diisi').max(2000),
    unitPengolah: z.string().trim().min(1, 'Unit pengolah wajib diisi').max(255),
    kurunWaktu: z.string().trim().min(1, 'Kurun waktu wajib diisi').max(100),
    jraKode: z.string().trim().max(50).optional(),
    jraItemId: z.coerce.number().int().positive().optional(),
    klasifikasiKeamanan: z.enum(['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']).optional(),
    personInCharge: z.string().trim().max(255).optional(),
    keterangan: z.string().trim().max(4000).optional(),
    retentionTriggerType: retentionTriggerTypeSchema.optional(),
    retentionTriggerLabel: z.string().trim().max(255).optional(),
    retentionTriggerDate: dateSchema.optional(),
    retentionTriggerEvidence: z.string().trim().max(4000).optional(),
    tanggalArsip: dateSchema,
    nomorItem: z.string().trim().min(1).max(100),
    uraianItem: z.string().trim().min(1).max(2000),
    tingkatPerkembangan: z.enum(['Asli', 'Salinan', 'Tembusan']),
    jumlah: z.coerce.number().int().min(1).max(10000),
    lokasiFc: z.string().trim().max(50).optional(),
    lokasiLaci: z.string().trim().max(50).optional(),
    lokasiFolder: z.string().trim().max(50).optional(),
    storageLocationId: uuidSchema.optional(),
    items: z.array(archiveItemRegistrationSchema).min(1).max(100),
    // Deprecated client display/cache fields. Never trusted by the server.
    jraUraian: z.string().max(2000).optional(),
    retensiAktif: z.string().max(150).optional(),
    retensiInaktif: z.string().max(150).optional(),
    tanggalKadaluarsa: dateSchema.optional(),
    hasilAkhir: z.string().max(255).optional(),
    jraVersion: z.string().max(100).optional(),
    jraReference: z.string().max(2000).optional(),
}).strict().superRefine((data, ctx) => {
    if (!data.klasifikasiItemId && !data.kodeKlasifikasi) {
        ctx.addIssue({ code: 'custom', path: ['klasifikasiItemId'], message: 'Pilih klasifikasi arsip' });
    }
    if (!data.jraItemId && !data.jraKode) {
        ctx.addIssue({ code: 'custom', path: ['jraItemId'], message: 'Pilih Jadwal Retensi Arsip' });
    }
    rejectDirectRetentionTrigger(data, ctx);
});

export const reconcileArchiveRulesSchema = z.object({
    klasifikasiItemId: z.coerce.number().int().positive(),
    jraItemId: z.coerce.number().int().positive(),
    reason: z.string().trim().min(10, 'Alasan rekonsiliasi minimal 10 karakter').max(2000),
}).strict();

export const updateArsipSchema = z.object({
    nomorBerkas: z.string().trim().min(1).max(100).optional(),
    uraianBerkas: z.string().trim().min(1).max(2000).optional(),
    nomorItem: z.string().trim().max(100).optional(),
    uraianItem: z.string().trim().max(2000).optional(),
    tingkatPerkembangan: z.enum(['Asli', 'Salinan', 'Tembusan']).optional(),
    tanggalArsip: dateSchema.optional(),
    kurunWaktu: z.string().trim().max(100).optional(),
    jumlah: z.coerce.number().int().min(1).max(10000).optional(),
    mediaType: z.string().trim().min(1).max(50).optional(),
    lokasiFc: z.string().trim().max(50).optional(),
    lokasiLaci: z.string().trim().max(50).optional(),
    lokasiFolder: z.string().trim().max(50).optional(),
    storageLocationId: uuidSchema.nullable().optional(),
    personInCharge: z.string().trim().max(255).optional(),
    unitPengolah: z.string().trim().min(1).max(255).optional(),
    keterangan: z.string().trim().max(4000).optional(),
    klasifikasiKeamanan: z.enum(['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']).optional(),
    ...retentionMetadataFields,
    expectedUpdatedAt: updatedAtDimuatSchema,
}).strict()
    .superRefine(rejectDirectRetentionTrigger)
    .refine(value => Object.entries(value).some(([field, nilai]) => field !== 'expectedUpdatedAt' && nilai !== undefined), {
        message: 'Sedikitnya satu metadata arsip harus diberikan',
    });

/** masuk/keluar = arsip surat; lainnya = dokumen yang bukan surat (SK, laporan, berkas kegiatan). */
export const JENIS_ARSIP = ['masuk', 'keluar', 'lainnya'] as const;

export const createArsipManualSchema = z.object({
    unitKerjaId: z.string().trim().min(1).max(50).optional(),
    jenisArsip: z.enum(JENIS_ARSIP),
    nomorBerkas: z.string().trim().min(1).max(100),
    uraianBerkas: z.string().trim().min(1).max(2000),
    tanggalArsip: dateSchema,
    kurunWaktu: z.string().trim().max(100).optional(),
    tingkatPerkembangan: z.enum(['Asli', 'Salinan', 'Tembusan']).optional(),
    jumlah: z.coerce.number().int().min(1).max(10000).optional(),
    mediaType: z.enum(['kertas', 'foto', 'video', 'audio', 'elektronik', 'lainnya']).optional(),
    unitPengolah: z.string().trim().max(255).optional(),
    lokasiFc: z.string().trim().min(1).max(50),
    lokasiLaci: z.string().trim().min(1).max(50),
    lokasiFolder: z.string().trim().min(1).max(50),
    storageLocationId: uuidSchema.nullable().optional(),
    klasifikasiKeamanan: z.enum(['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']).optional(),
    personInCharge: z.string().trim().max(255).optional(),
    keterangan: z.string().trim().max(4000).optional(),
}).strict();
export type CreateArsipManual = z.infer<typeof createArsipManualSchema>;

export const queryArsipSchema = paginationSchema.extend({
    unitKerjaId: z.string().optional(),
    tahun: z.coerce.number().int().min(2000).max(2100).optional(),
    jenisSurat: z.enum(JENIS_ARSIP).optional(),
    klasifikasiId: uuidSchema.optional(),
    storageLocationId: uuidSchema.optional(),
    expiring: z.coerce.boolean().optional(),
    search: z.string().max(255).optional(),
});

// ==================== Arsip Vital & Terjaga ====================

export const KATEGORI_ARSIP_VITAL = ['aset', 'hukum', 'personal', 'keuangan', 'kebijakan'] as const;

const optionalVitalField = <T extends z.ZodType>(schema: T) => z.preprocess(
    value => typeof value === 'string' && value.trim() === '' ? undefined : value,
    schema.nullable().optional(),
);

export const createArsipVitalSchema = z.object({
    arsipId: uuidSchema,
    unitKerjaId: z.string().min(1, 'Unit kerja wajib diisi').max(50),
    kategoriVital: z.enum(KATEGORI_ARSIP_VITAL),
    tingkatKekritisan: z.enum(['sangat_kritis', 'kritis', 'penting']),
    alasanPenetapan: optionalVitalField(z.string().max(2000)),
    metodeProteksi: optionalVitalField(z.enum(['duplikasi', 'dispersal', 'vault', 'digital_backup'])),
    lokasiBackup: optionalVitalField(z.string().max(255)),
    mediaBackup: optionalVitalField(z.string().max(100)),
    jadwalBackup: optionalVitalField(z.enum(['harian', 'mingguan', 'bulanan', 'tahunan'])),
    tanggalPenetapan: optionalVitalField(dateSchema),
    tanggalReviewSelanjutnya: optionalVitalField(dateSchema),
    statusProteksi: z.enum(['terlindungi', 'perlu_review', 'belum_diproteksi']).optional().default('belum_diproteksi'),
    penanggungJawab: optionalVitalField(z.string().max(255)),
});

export const updateArsipVitalSchema = createArsipVitalSchema.partial()
    .omit({ arsipId: true, unitKerjaId: true })
    .extend({ statusProteksi: createArsipVitalSchema.shape.statusProteksi.removeDefault().optional() });

export const createArsipTerjagaSchema = z.object({
    arsipId: uuidSchema,
    unitKerjaId: z.string().min(1, 'Unit kerja wajib diisi').max(50),
    kategoriTerjaga: z.enum(['kepulauan', 'perjanjian_internasional', 'masalah_strategis']),
    dasarHukum: optionalVitalField(z.string().max(2000)),
    uraianIsi: optionalVitalField(z.string().max(2000)),
    periodePelaporanHari: z.coerce.number().int().min(1).max(3650).optional().default(365),
    tanggalPenetapan: optionalVitalField(dateSchema),
    tanggalReviewSelanjutnya: optionalVitalField(dateSchema),
    catatan: optionalVitalField(z.string().max(2000)),
}).strict();

export const updateArsipTerjagaSchema = createArsipTerjagaSchema.partial()
    .omit({ arsipId: true, unitKerjaId: true })
    .extend({
        periodePelaporanHari: createArsipTerjagaSchema.shape.periodePelaporanHari.removeDefault().optional(),
    }).strict();

export type UpdateArsip = z.infer<typeof updateArsipSchema>;
export type QueryArsip = z.infer<typeof queryArsipSchema>;
export type CreateArsipVital = z.infer<typeof createArsipVitalSchema>;
export type UpdateArsipVital = z.infer<typeof updateArsipVitalSchema>;
export type CreateArsipTerjaga = z.infer<typeof createArsipTerjagaSchema>;
export type UpdateArsipTerjaga = z.infer<typeof updateArsipTerjagaSchema>;

// ==================== Autentikasi & Bulk Upload ====================

export const createAutentikasiSchema = z.object({
    nomorBeritaAcara: z.string().min(1, 'Nomor berita acara wajib diisi').max(100),
    tanggalAutentikasi: dateSchema,
    kegiatan: z.string().min(1, 'Kegiatan wajib diisi').max(255),
    itemArsipIds: z.array(uuidSchema).min(1, 'Pilih minimal satu arsip').max(200, 'Pilih paling banyak 200 arsip dalam satu berita acara'),
    jabatanPenandaTangan: z.string().max(100).optional(),
    tempatDilakukan: z.string().max(150).optional(),
});

export const queryAutentikasiSchema = paginationSchema.extend({
    search: z.string().max(255).optional(),
    tanggalDari: dateSchema.optional(),
    tanggalSampai: dateSchema.optional(),
});

export type CreateAutentikasi = z.infer<typeof createAutentikasiSchema>;
export type QueryAutentikasi = z.infer<typeof queryAutentikasiSchema>;

const maxBulkUploadYear = new Date().getUTCFullYear() + 1;
export const confirmBulkUploadSchema = z.object({
    items: z.array(z.object({
        itemId: uuidSchema,
        nomorBerkas: z.string().trim().min(1).max(100).optional(),
        uraianBerkas: z.string().trim().min(1).max(5000).optional(),
        kodeKlasifikasi: z.string().trim().min(1).max(50).optional(),
        tahun: z.number().int().min(1900).max(maxBulkUploadYear),
        jenisArsip: z.enum(['masuk', 'keluar']),
    }).strict()).min(1).max(50),
}).strict();
export type ConfirmBulkUpload = z.infer<typeof confirmBulkUploadSchema>;

// ==================== Dosir, Penyusutan, Lokasi, Peminjaman, Layanan, Notifikasi ====================

export const createDosirSchema = z.object({
    judul: z.string().min(1, 'Judul wajib diisi').max(500),
    deskripsi: z.string().max(2000).optional(),
    kategori: z.string().max(100).optional(),
    tanggalMulai: dateSchema.optional(),
});

export const updateDosirSchema = z.object({
    judul: z.string().min(1).max(500).optional(),
    deskripsi: z.string().max(2000).optional().nullable(),
    status: z.enum(['open', 'closed', 'archived']).optional(),
    kategori: z.string().max(100).optional().nullable(),
    tanggalMulai: dateSchema.optional().nullable(),
    tanggalSelesai: dateSchema.optional().nullable(),
    expectedUpdatedAt: updatedAtDimuatSchema,
}).refine(data => !data.tanggalMulai || !data.tanggalSelesai || data.tanggalSelesai >= data.tanggalMulai, {
    path: ['tanggalSelesai'],
    message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.',
});

export const queryArchiveLendingSchema = paginationSchema.extend({
    status: z.enum(['borrowed', 'returned', 'overdue']).optional(),
    lendingType: z.enum(['arsip', 'box']).optional(),
    borrowerId: uuidSchema.optional(),
    arsipId: uuidSchema.optional(),
    storageLocationId: uuidSchema.optional(),
    search: z.string().trim().max(255).optional(),
});

export const linkSuratToDosirSchema = z.object({
    type: z.enum(['masuk', 'keluar']),
    suratId: uuidSchema,
    notes: z.string().max(2000).optional(),
});

export type CreateDosir = z.infer<typeof createDosirSchema>;
export type UpdateDosir = z.infer<typeof updateDosirSchema>;
export type LinkSuratToDosir = z.infer<typeof linkSuratToDosirSchema>;

export const createPenyusutanSchema = z.object({
    unitKerjaId: z.string().min(1, 'Unit kerja wajib diisi').max(50),
    jenisPenyusutan: z.enum(['pemindahan', 'pemusnahan', 'penyerahan', 'alih_media']),
    arsipIds: z.array(uuidSchema).min(1, 'Minimal satu arsip harus dipilih').max(500, 'Maksimal 500 arsip per operasi'),
    keterangan: z.string().max(2000).optional(),
}).superRefine((value, ctx) => {
    if (value.jenisPenyusutan === 'penyerahan') {
        ctx.addIssue({
            code: 'custom',
            path: ['jenisPenyusutan'],
            message: LEGACY_PERMANENT_TRANSFER_READ_ONLY_MESSAGE,
        });
    }
});

export const removePenyusutanItemsSchema = z.object({
    arsipIds: z.array(uuidSchema).min(1, 'Minimal satu arsip harus dipilih').max(500, 'Maksimal 500 arsip per operasi'),
});

export const legalHoldActionSchema = z.object({
    unitKerjaId: z.string().min(1, 'Unit kerja wajib diisi').max(50),
    reason: z.string()
        .trim()
        .min(10, 'Alasan legal hold minimal 10 karakter')
        .max(2000, 'Alasan legal hold maksimal 2000 karakter'),
});

export type CreatePenyusutan = z.infer<typeof createPenyusutanSchema>;
export type RemovePenyusutanItems = z.infer<typeof removePenyusutanItemsSchema>;
export type LegalHoldAction = z.infer<typeof legalHoldActionSchema>;

export const createStorageLocationSchema = z.object({
    unitKerjaId: z.string().min(1, 'Unit kerja wajib diisi').max(50),
    code: z.string().trim().min(1, 'Kode lokasi wajib diisi').max(50),
    name: z.string().min(1, 'Nama lokasi wajib diisi').max(255),
    level: z.enum(['gedung', 'ruang', 'rak', 'box']),
    parentId: uuidSchema.optional().nullable(),
    description: z.string().max(2000).optional(),
    capacity: z.coerce.number().int().positive().optional(),
});

export const updateStorageLocationSchema = createStorageLocationSchema
    .partial()
    .omit({ unitKerjaId: true })
    .extend({
        capacity: z.union([z.null(), z.coerce.number().int().positive()]).optional(),
    });

export type CreateStorageLocation = z.infer<typeof createStorageLocationSchema>;
export type UpdateStorageLocation = z.infer<typeof updateStorageLocationSchema>;

const jatuhTempoPinjamSchema = dateSchema.refine((value) => value >= jakartaDate(), PESAN_JATUH_TEMPO_LAMPAU);

export const borrowArchiveSchema = z.object({
    unitKerjaId: z.string().min(1).max(50).optional(),
    lendingType: z.enum(['arsip', 'box']),
    arsipId: uuidSchema.optional(),
    storageLocationId: uuidSchema.optional(),
    borrowerName: z.string().min(1, 'Nama peminjam wajib diisi').max(255),
    departmentUnit: z.string().max(255).optional(),
    dueDate: jatuhTempoPinjamSchema,
    purpose: z.string().max(2000).optional(),
}).refine(
    (data) => {
        if (data.lendingType === 'arsip') return !!data.arsipId;
        if (data.lendingType === 'box') return !!data.storageLocationId;
        return true;
    },
    { message: 'Pilih arsip untuk peminjaman arsip, atau box untuk peminjaman box' },
);

export const extendLendingSchema = z.object({
    newDueDate: jatuhTempoPinjamSchema,
});

export const returnLendingSchema = z.object({
    notes: z.string('Catatan kondisi tidak valid').max(2000, 'Catatan kondisi maksimal 2000 karakter').nullish(),
});

export type BorrowArchive = z.infer<typeof borrowArchiveSchema>;
export type ExtendLending = z.infer<typeof extendLendingSchema>;

export const createLayananArsipSchema = z.object({
    jenisLayanan: z.enum(['penggandaan', 'legalisasi']),
    arsipId: uuidSchema,
    jumlahRangkap: z.coerce.number().int().min(1).max(100).optional().default(1),
    keperluan: z.string().min(1, 'Keperluan harus diisi').max(2000),
    keterangan: z.string().max(2000).optional(),
});

export const updateLayananStatusSchema = z.object({
    status: z.enum(['diproses', 'selesai', 'ditolak']),
    notes: z.string().max(2000).optional(),
});

export type CreateLayananArsip = z.infer<typeof createLayananArsipSchema>;
export type UpdateLayananStatus = z.infer<typeof updateLayananStatusSchema>;

export const notificationIdSchema = z.string()
    .min(1)
    .max(MAX_NOTIFICATION_ID_LENGTH)
    .regex(NOTIFICATION_ID_PATTERN, 'Format ID notifikasi tidak valid');

export const notificationUnitScopeQuerySchema = z.object({
    unitKerjaId: z.string().trim().min(1).max(50).optional(),
}).strict();

export const markAllReadSchema = z.object({
    notificationIds: z.array(notificationIdSchema)
        .min(1, 'Minimal satu notifikasi harus dipilih')
        .max(MAX_NOTIFICATION_READ_IDS, `Maksimal ${MAX_NOTIFICATION_READ_IDS} notifikasi per permintaan`)
        .refine(ids => new Set(ids).size === ids.length, 'ID notifikasi tidak boleh duplikat'),
}).strict();

export type MarkAllRead = z.infer<typeof markAllReadSchema>;
