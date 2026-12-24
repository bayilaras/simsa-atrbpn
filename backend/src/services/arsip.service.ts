import { db } from '../config/database';
import {
    arsip,
    NewArsip,
    Arsip,
    arsipItems,
    type ArsipItem,
    arsipRuleSnapshots,
    jraAppraisalCases,
    jraAppraisalDecisions,
    retentionTriggerEvents,
    retentionTriggerVerifications,
    users,
    recordAccessGrants,
    unitKerja,
    storageLocations,
    type StorageLocation,
    archiveLending,
} from '../db/schema';
import { eq, and, desc, sql, or, isNotNull, isNull, ne, inArray, getTableColumns, type SQL } from 'drizzle-orm';
import { cocokTeksCari } from '../utils/cari-teks.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors';
import {
    PESAN_BOKS_TUJUAN_SEDANG_DIPINJAM,
    PESAN_KELAS_MELEBIHI_KEWENANGAN,
    PESAN_LOKASI_ARSIP_SEDANG_DIPINJAM,
    PESAN_LOKASI_SIMPAN_TIDAK_SESUAI,
} from '../constants/pesan-akses.js';
import { hasPermission, type Role } from '../config/permissions';
import { lockAuthorizationMandatesShared } from '../utils/authorization-mandate-lock';
import { pastikanBelumBerubah } from '../utils/versi-rekaman.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';
import { jakartaDate, jakartaTanggalPanjang } from '../utils/jakarta-date.js';
import { isAllowedForClassification, recordAccessService, requiresExplicitAccessGrant } from './record-access.service';
import { barisDari, kelasSumberSurat, normalizeSecurityClassification, rankKelas } from './access/visibility-spec';
import { alasanArsipTerkunci } from './access/arsip-aksi';
import { ARSIP_KOLOM_DAFTAR, KOLOM_ARSIP, proyeksiTanpaIsi } from './access/kolom-rekaman';
import { uuidArraySql } from './rangkaian/sql-rows';
import type { JenisPenyusutanLama } from './arsip-fase';
import {
    archiveRuleAssignmentService,
    CURRENT_APPRAISAL_CASE_JOIN,
    CURRENT_APPRAISAL_DECISION_JOIN,
    CURRENT_RETENTION_TRIGGER_JOIN,
    CURRENT_RETENTION_VERIFICATION_JOIN,
    RETENTION_GOVERNANCE_EVIDENCE_SELECT,
    type ArchiveLifecycleStatus,
    type CanonicalRetentionEvidence,
    type CanonicalRetentionEvaluation,
    type StructuredRetentionRule,
} from './archive-rule-assignment.service';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';

export interface ArsipFilters {
    unitKerjaId?: string;
    jenisArsip?: string;
    tahun?: number;
    search?: string;
    /** Arsip pada lokasi simpan ini dan seluruh sub-lokasinya. */
    storageLocationId?: string;
    page?: number;
    limit?: number;
    /** null means all classes (super_admin); [] fails closed. */
    securityClassifications?: string[] | null;
}

interface ArchiveRetentionMetadata {
    retentionTriggerType?: 'kegiatan_selesai' | 'berkas_ditutup' | 'serah_terima' | 'penetapan' | 'lainnya';
    retentionTriggerLabel?: string;
    retentionTriggerDate?: string;
    retentionTriggerEvidence?: string;
    jraVersion?: string;
    jraReference?: string;
}

function archiveSecurityCondition(classes: string[] | null | undefined) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    return inArray(
        sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
        classes,
    );
}

const RULE_ASSIGNMENT_FIELDS = new Set([
    'kodeKlasifikasi',
    'klasifikasiArsipId',
    'klasifikasiRuleSetId',
    'klasifikasiVersion',
    'klasifikasiReference',
    'klasifikasiSnapshotHash',
    'masaSimpanAktif',
    'masaSimpanInaktif',
    'hasilAkhir',
    'jraKode',
    'jraItemId',
    'jraRuleSetId',
    'jraUraian',
    'jraVersion',
    'jraReference',
    'retensiAktif',
    'retensiInaktif',
    'retensiKeterangan',
    'retentionDecisionHash',
    'currentRuleSnapshotId',
    'ruleProvenanceStatus',
]);

const RETENTION_TRIGGER_FIELDS = new Set([
    'retentionTriggerType',
    'retentionTriggerLabel',
    'retentionTriggerDate',
    'retentionTriggerEvidence',
]);

const SYSTEM_MANAGED_RETENTION_FIELDS = new Set([
    'disposalStatus',
    'disposalBatchId',
    'legalHold',
    'legalHoldReason',
    'legalHoldPlacedAt',
    'legalHoldPlacedBy',
    'legalHoldReleasedAt',
    'legalHoldReleasedBy',
    'legalHoldReleaseReason',
    'tanggalKadaluarsa',
]);

// Ringkasan item pada baris arsip adalah salinan item pertama berkas yang
// dibuat saat registrasi (kolom arsip → kolom arsip_items). Jumlah dan media
// tidak ikut disalin, jadi keduanya tidak disinkronkan.
const KOLOM_ITEM_CERMIN = {
    nomorItem: 'nomorItem',
    uraianItem: 'uraianItem',
    tingkatPerkembangan: 'tingkatPerkembangan',
    tanggalArsip: 'tanggalItem',
    lokasiFc: 'lokasiFc',
    lokasiLaci: 'lokasiLaci',
    lokasiFolder: 'lokasiFolder',
} as const;
type KolomArsipCermin = keyof typeof KOLOM_ITEM_CERMIN;
type KolomItemCermin = (typeof KOLOM_ITEM_CERMIN)[KolomArsipCermin];
const KOLOM_LOKASI = ['lokasiFc', 'lokasiLaci', 'lokasiFolder'] as const;
const teks = (value: unknown) => (value ?? '').toString().trim();

export type StatusSinkronItemArsip = 'tidak_perlu' | 'tanpa_item' | 'item_utama_ambigu' | 'disinkronkan';
type PerubahanItemArsip = { id: string; before: Record<string, unknown>; after: Record<string, unknown> };

// List read models never carry document content (OCR text); only the detail
// read that passed check() returns it. The projection comes from the column
// registry so new content columns stay out of lists by default.
export { ARSIP_KOLOM_DAFTAR };
export type ArsipDaftar = Omit<Arsip, 'extractedText'>;
type ArsipBaris = ArsipDaftar & Partial<Pick<Arsip, 'extractedText'>>;

const RULE_SNAPSHOT_SELECT = {
    ruleSnapshotId: arsipRuleSnapshots.id,
    ruleSnapshotArsipId: arsipRuleSnapshots.arsipId,
    ruleSnapshotStatus: arsipRuleSnapshots.status,
    ruleSnapshotJraItemId: arsipRuleSnapshots.jraItemId,
    ruleSnapshotJraRuleSetId: arsipRuleSnapshots.jraRuleSetId,
    ruleSnapshot: arsipRuleSnapshots.snapshot,
    ruleSnapshotSha256: arsipRuleSnapshots.snapshotSha256,
    ...RETENTION_GOVERNANCE_EVIDENCE_SELECT,
};

const ARCHIVE_WITH_RULE_SNAPSHOT = { ...getTableColumns(arsip), ...RULE_SNAPSHOT_SELECT };
const ARCHIVE_LIST_WITH_RULE_SNAPSHOT = { ...ARSIP_KOLOM_DAFTAR, ...RULE_SNAPSHOT_SELECT };

type ArchiveWithRuleSnapshot = ArsipBaris & CanonicalRetentionEvidence & {
    ruleSnapshotId: string | null;
    ruleSnapshotArsipId: string | null;
    ruleSnapshotStatus: string | null;
    ruleSnapshotJraItemId: number | null;
    ruleSnapshotJraRuleSetId: string | null;
    ruleSnapshot: unknown;
    ruleSnapshotSha256: string | null;
};

function withoutRuleSnapshot(row: ArchiveWithRuleSnapshot): ArsipBaris {
    const {
        ruleSnapshotId: _ruleSnapshotId,
        ruleSnapshotArsipId: _ruleSnapshotArsipId,
        ruleSnapshotStatus: _ruleSnapshotStatus,
        ruleSnapshotJraItemId: _ruleSnapshotJraItemId,
        ruleSnapshotJraRuleSetId: _ruleSnapshotJraRuleSetId,
        ruleSnapshot: _ruleSnapshot,
        ruleSnapshotSha256: _ruleSnapshotSha256,
        triggerEventRecordId: _triggerEventRecordId,
        triggerEventArsipId: _triggerEventArsipId,
        triggerEventType: _triggerEventType,
        triggerEventLabel: _triggerEventLabel,
        triggerEventDate: _triggerEventDate,
        triggerEventEvidenceUri: _triggerEventEvidenceUri,
        triggerEventRevision: _triggerEventRevision,
        triggerEventActorId: _triggerEventActorId,
        triggerVerificationVerdict: _triggerVerificationVerdict,
        triggerVerifierId: _triggerVerifierId,
        latestTriggerEventRevision: _latestTriggerEventRevision,
        appraisalDecisionRecordId: _appraisalDecisionRecordId,
        appraisalDecisionArsipId: _appraisalDecisionArsipId,
        appraisalDecisionStatus: _appraisalDecisionStatus,
        appraisalDecisionOutcome: _appraisalDecisionOutcome,
        appraisalDecisionSnapshot: _appraisalDecisionSnapshot,
        appraisalDecisionSha256: _appraisalDecisionSha256,
        appraisalCaseStatus: _appraisalCaseStatus,
        hasActiveAppraisalCase: _hasActiveAppraisalCase,
        ...archive
    } = row;
    return archive;
}

export type JalurLokasiSimpan = Array<Pick<StorageLocation, 'id' | 'code' | 'name' | 'level'>>;

/** Lokasi simpan beserta semua sub-lokasinya, untuk filter daftar arsip. */
function lokasiDanSubLokasi(storageLocationId: string): SQL {
    return sql`${arsip.storageLocationId} in (
        with recursive cabang as (
            select sl.id from storage_locations sl where sl.id = ${storageLocationId}::uuid
            union
            select anak.id from storage_locations anak join cabang on anak.parent_id = cabang.id
        )
        select id from cabang)`;
}

export const PESAN_KELAS_DI_BAWAH_SUMBER = 'Klasifikasi arsip tidak boleh lebih rendah dari surat sumber';

export const PESAN_ATURAN_BEDA_SUMBER =
    'Pilihan klasifikasi atau JRA berbeda dari surat sumber. Ubah pilihan pada surat sumber sebelum mengarsipkan.';
// Surat keluar hanya dapat diarsipkan setelah disetujui, dan surat yang sudah
// disetujui tidak dapat disunting, jadi "ubah surat sumber" bukan jalan keluar.
// Rekonsiliasi pada detail arsip dapat mengganti JRA; kode klasifikasi arsip
// dari surat tetap dijaga sama dengan suratnya oleh pengaman basis data (0021).
export const PESAN_ATURAN_BEDA_SURAT_KELUAR_DISETUJUI =
    'Pilihan klasifikasi atau JRA berbeda dari surat keluar sumber, dan surat keluar yang sudah disetujui tidak dapat diubah. '
    + 'Arsipkan dengan klasifikasi dan JRA yang tercatat pada surat. '
    + 'Bila JRA perlu diganti, gunakan tombol "Rekonsiliasi Klasifikasi/JRA" di halaman detail arsip sesudahnya; '
    + 'kode klasifikasi arsip tetap mengikuti surat.';

export const PESAN_KLASIFIKASI_ARSIP_IKUT_SURAT =
    'Kode klasifikasi arsip yang berasal dari surat harus sama dengan klasifikasi suratnya, jadi tidak dapat diganti lewat rekonsiliasi. '
    + 'Pilih butir dengan kode klasifikasi yang sama; JRA tetap dapat diganti.';

function pesanGalatMemuat(error: unknown, potongan: string): boolean {
    let current: unknown = error;
    for (let depth = 0; depth < 16 && current && typeof current === 'object'; depth += 1) {
        const candidate = current as { message?: unknown; cause?: unknown };
        if (typeof candidate.message === 'string' && candidate.message.includes(potongan)) return true;
        current = candidate.cause;
    }
    return false;
}

function dispositionLabel(code: string | null | undefined): Arsip['hasilAkhir'] {
    if (code === 'musnah') return 'Musnah';
    if (code === 'permanen') return 'Permanen';
    return 'Dinilai Kembali';
}

export class ArsipService {
    private assertRuleIdentityMatchesSource(
        assignment: { cache: { klasifikasiArsipId: number; jraItemId: number } },
        source: { klasifikasiItemId?: number | null; jraItemId?: number | null },
        pesan: string = PESAN_ATURAN_BEDA_SUMBER,
    ) {
        if ((source.klasifikasiItemId && source.klasifikasiItemId !== assignment.cache.klasifikasiArsipId)
            || (source.jraItemId && source.jraItemId !== assignment.cache.jraItemId)) {
            throw new ValidationError(pesan);
        }
    }

    // Migration 0021 keeps a source-linked archive's classification code equal
    // to its letter's. Without this mapping a reconciliation to another code
    // surfaces as an unexplained 500.
    private async denganPesanKlasifikasiSumber<T>(operasi: () => Promise<T>): Promise<T> {
        try {
            return await operasi();
        } catch (error) {
            if (hasPostgresErrorCode(error, '23514') && pesanGalatMemuat(error, 'Archive classification does not match source')) {
                throw new ValidationError(PESAN_KLASIFIKASI_ARSIP_IKUT_SURAT);
            }
            throw error;
        }
    }

    private assertClassificationMatchesSource(
        selectedCode: string,
        sourceCodes: Array<string | null | undefined>,
        sourceLabel: string,
    ) {
        const authoritativeCodes = sourceCodes
            .map((code) => code?.trim())
            .filter((code): code is string => Boolean(code));
        if (authoritativeCodes.length > 0
            && !authoritativeCodes.includes(selectedCode.trim())) {
            throw new ValidationError(
                `Klasifikasi arsip ${selectedCode} tidak cocok dengan klasifikasi yang tercatat pada ${sourceLabel}.`,
            );
        }
    }

    /**
     * Kelas keamanan arsip dari surat tidak boleh di bawah kelas surat
     * sumbernya: nomor, tanggal, dan perihal yang tersalin ke arsip akan
     * terbaca peran yang tidak memegang grant atas sumber. Tanpa pilihan,
     * arsip mewarisi kelas sumber. Kelas sumber tak dikenal (atau sumber
     * hilang, null) gagal-tertutup.
     */
    private kelasArsipDariSumber(kelasSumber: string | null, kelasDiminta: string | null | undefined): string {
        const rankSumber = kelasSumber === null ? null : rankKelas(kelasSumber);
        if (kelasSumber === null || rankSumber === null) {
            throw new ValidationError(
                'Klasifikasi keamanan surat sumber tidak dikenali. Perbaiki sifat atau klasifikasi keamanan surat sumber terlebih dahulu.',
            );
        }
        if (kelasDiminta === undefined || kelasDiminta === null) return kelasSumber;
        const kelas = normalizeSecurityClassification(kelasDiminta);
        const rank = rankKelas(kelas);
        if (rank === null) throw new ValidationError('Klasifikasi keamanan arsip tidak dikenali.');
        if (rank < rankSumber) throw new AppError(PESAN_KELAS_DI_BAWAH_SUMBER, 422);
        return kelas;
    }

    /**
     * Kelas tertinggi surat anggota sebuah rangkaian (yang tidak terhapus);
     * null bila ada anggota yang kelasnya tidak dikenali.
     */
    private async kelasTertinggiRangkaian(tx: any, rangkaianId: string): Promise<string | null> {
        const baris = barisDari<{ jenis: 'surat_masuk' | 'surat_keluar'; sifat_surat: string | null; klasifikasi_keamanan: string | null }>(
            await tx.execute(sql`
                SELECT CASE WHEN a.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END AS jenis,
                       sm.sifat_surat, sk.klasifikasi_keamanan
                  FROM rangkaian_anggota a
                  LEFT JOIN surat_masuk sm ON sm.id = a.surat_masuk_id
                  LEFT JOIN surat_keluar sk ON sk.id = a.surat_keluar_id
                 WHERE a.rangkaian_id = ${rangkaianId}
                   AND coalesce(sm.is_deleted, sk.is_deleted) IS NOT TRUE`));
        let tertinggi = 'biasa';
        for (const row of baris) {
            const kelas = kelasSumberSurat(row.jenis, { sifatSurat: row.sifat_surat, klasifikasiKeamanan: row.klasifikasi_keamanan });
            const rank = rankKelas(kelas);
            if (rank === null) return null;
            if (rank > (rankKelas(tertinggi) ?? 0)) tertinggi = kelas;
        }
        return tertinggi;
    }

    /** Kelas ternormalisasi surat sumber arsip tertaut; null bila sumbernya tidak ada. */
    private async kelasSumberArsip(tx: any, existing: Pick<Arsip, 'jenisArsip' | 'sourceSuratId'>): Promise<string | null> {
        const { suratMasuk, suratKeluar } = await import('../db/schema');
        if (!existing.sourceSuratId) return null;
        if (existing.jenisArsip === 'masuk') {
            const [surat] = await tx.select({ sifatSurat: suratMasuk.sifatSurat }).from(suratMasuk)
                .where(eq(suratMasuk.id, existing.sourceSuratId)).limit(1);
            return surat ? kelasSumberSurat('surat_masuk', surat) : null;
        }
        if (existing.jenisArsip === 'keluar') {
            const [surat] = await tx.select({ klasifikasiKeamanan: suratKeluar.klasifikasiKeamanan }).from(suratKeluar)
                .where(eq(suratKeluar.id, existing.sourceSuratId)).limit(1);
            return surat ? kelasSumberSurat('surat_keluar', surat) : null;
        }
        return null;
    }

    /**
     * Lokasi simpan harus berada di unit kerja arsipnya dan tidak sedang
     * dipinjam sebagai boks. Baris lokasi dikunci sampai transaksi selesai agar
     * tidak terhapus, dan agar peminjaman boks (yang mengunci baris yang sama)
     * tidak berjalan bersamaan dengan penautan arsip ke boks itu.
     */
    private async kunciLokasiSimpan(tx: any, storageLocationId: string, unitKerjaId: string): Promise<void> {
        const [lokasi] = await tx
            .select({ id: storageLocations.id })
            .from(storageLocations)
            .where(and(
                eq(storageLocations.id, storageLocationId),
                eq(storageLocations.unitKerjaId, unitKerjaId),
            ))
            .limit(1)
            .for('key share');
        if (!lokasi) throw new ValidationError(PESAN_LOKASI_SIMPAN_TIDAK_SESUAI);
        if (await this.boksSedangDipinjam(tx, storageLocationId)) {
            throw new ConflictError(PESAN_BOKS_TUJUAN_SEDANG_DIPINJAM);
        }
    }

    /** Peminjaman per boks menandai arsip lewat tautan lokasinya. */
    private async boksSedangDipinjam(tx: any, storageLocationId: string): Promise<boolean> {
        const [pinjaman] = await tx
            .select({ id: archiveLending.id })
            .from(archiveLending)
            .where(and(
                eq(archiveLending.storageLocationId, storageLocationId),
                inArray(archiveLending.status, ['borrowed', 'overdue']),
            ))
            .limit(1);
        return Boolean(pinjaman);
    }

    /** Jalur lokasi simpan dari gedung sampai lokasi yang dipilih. */
    async jalurLokasiSimpan(storageLocationId: string): Promise<JalurLokasiSimpan> {
        const rows = barisDari<{ id: string; code: string; name: string; level: string }>(await db.execute(sql`
            with recursive jalur as (
                select sl.id, sl.code, sl.name, sl.level, sl.parent_id, 0 as kedalaman
                from storage_locations sl where sl.id = ${storageLocationId}::uuid
                union all
                select induk.id, induk.code, induk.name, induk.level, induk.parent_id, jalur.kedalaman + 1
                from storage_locations induk join jalur on induk.id = jalur.parent_id
                where jalur.kedalaman < 8
            )
            select id, code, name, level from jalur order by kedalaman desc`));
        return rows.map(({ id, code, name, level }) => ({ id, code, name, level }));
    }

    private assertNoDirectRetentionTrigger(data: Record<string, any>) {
        if ([
            data.retentionTriggerType,
            data.retentionTriggerLabel,
            data.retentionTriggerDate,
            data.retentionTriggerEvidence,
        ].some((value) => value !== undefined && value !== null && value !== '')) {
            throw new ValidationError(
                'Pemicu retensi tidak boleh dicatat langsung pada arsip. Gunakan workflow peristiwa retensi dan verifikasi independen setelah registrasi.',
            );
        }
        if (data.tanggalKadaluarsa !== undefined
            && data.tanggalKadaluarsa !== null
            && data.tanggalKadaluarsa !== '') {
            throw new ValidationError(
                'Tanggal kedaluwarsa hanya dihitung sistem dari snapshot JRA dan peristiwa retensi terverifikasi.',
            );
        }
        if (data.hasilAkhir !== undefined && data.hasilAkhir !== null && data.hasilAkhir !== '') {
            throw new ValidationError(
                'Hasil akhir hanya boleh berasal dari snapshot JRA atau keputusan appraisal efektif.',
            );
        }
    }

    async findAll(filters: ArsipFilters) {
        const {
            unitKerjaId,
            jenisArsip,
            tahun,
            search,
            storageLocationId,
            page = 1,
            limit = 20,
            securityClassifications,
        } = filters;
        const offset = (page - 1) * limit;

        const conditions = [];

        if (unitKerjaId) {
            conditions.push(eq(arsip.unitKerjaId, unitKerjaId));
        }

        if (securityClassifications !== undefined && securityClassifications !== null) {
            conditions.push(securityClassifications.length > 0
                ? inArray(
                    sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
                    securityClassifications,
                )
                : sql`false`);
        }

        if (jenisArsip) {
            conditions.push(eq(arsip.jenisArsip, jenisArsip));
        }
        if (tahun) {
            conditions.push(eq(arsip.tahun, tahun));
        }
        if (storageLocationId) {
            conditions.push(lokasiDanSubLokasi(storageLocationId));
        }
        if (search) {
            conditions.push(
                or(
                    cocokTeksCari(arsip.nomorBerkas, search),
                    cocokTeksCari(arsip.uraianBerkas, search),
                    cocokTeksCari(arsip.nomorSuratOriginal, search),
                    cocokTeksCari(arsip.perihalOriginal, search)
                )!
            );
        }


        const whereClause = and(...conditions);
        const [[{ count }], rows] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(arsip)
                .where(whereClause),
            db
                .select(ARCHIVE_LIST_WITH_RULE_SNAPSHOT)
                .from(arsip)
                .leftJoin(arsipRuleSnapshots, and(
                    eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                    eq(arsipRuleSnapshots.arsipId, arsip.id),
                ))
                .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
                .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
                .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
                .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
                .where(whereClause)
                .orderBy(desc(arsip.createdAt), desc(arsip.id))
                .limit(limit)
                .offset(offset),
        ]);
        const data = rows.map((row) => this.toCanonicalReadModel(row as ArchiveWithRuleSnapshot));


        return {
            data,
            pagination: {
                page,
                limit,
                total: count,
                totalPages: Math.ceil(count / limit),
            },
        };
    }

    /**
     * Jenis batch penyusutan yang menandai arsip `executed` tanpa mengakhiri
     * siklusnya (pemindahan atau alih media yang dilaksanakan sebelum migrasi
     * 0035). Bukti diambil dari keanggotaan penyusutan_items, bukan dari
     * disposal_batch_id. Arsip yang juga anggota batch tereksekusi jenis lain
     * (pemusnahan, penyerahan, atau jenis tak dikenal), atau yang serah terima
     * permanennya sudah diterima, tidak dikembalikan sehingga tetap selesai.
     *
     * Tidak menyaring unit atau kelas keamanan: pemanggil wajib meneruskan id
     * dari baris yang sudah tersaring unit dan kelasnya.
     */
    async jenisPenyusutanLamaPerArsip(arsipIds: string[]): Promise<Map<string, JenisPenyusutanLama>> {
        const hasil = new Map<string, JenisPenyusutanLama>();
        if (arsipIds.length === 0) return hasil;
        const anggotaBatchTereksekusi = (syaratJenis: SQL) => sql`exists (
            select 1 from penyusutan_items i
            join penyusutan_arsip b on b.id = i.penyusutan_id
            where i.arsip_id = a.id and b.status = 'executed' and ${syaratJenis})`;
        const rows = barisDari<{ id: string; jenis: JenisPenyusutanLama | null }>(await db.execute(sql`
            select a.id,
                case
                    when ${anggotaBatchTereksekusi(sql`b.jenis_penyusutan = 'pemindahan'`)} then 'pemindahan'
                    when ${anggotaBatchTereksekusi(sql`b.jenis_penyusutan = 'alih_media'`)} then 'alih_media'
                end as jenis
            from arsip a
            where a.id = any(${uuidArraySql(arsipIds)})
              and a.disposal_status = 'executed'
              and not ${anggotaBatchTereksekusi(sql`b.jenis_penyusutan not in ('pemindahan', 'alih_media')`)}
              and not exists (
                  select 1 from permanent_transfer_manifest_items mi
                  where mi.arsip_id = a.id
                    and exists (
                        select 1 from permanent_transfer_events e
                        where e.manifest_id = mi.manifest_id and e.event_type = 'acknowledgement'))
        `));
        for (const row of rows) {
            if (row.jenis === 'pemindahan' || row.jenis === 'alih_media') hasil.set(row.id, row.jenis);
        }
        return hasil;
    }

    /**
     * Item arsip untuk sekumpulan arsip, diambil dalam satu query dan
     * dikelompokkan per arsip. Tidak menyaring unit atau kelas keamanan:
     * pemanggil wajib meneruskan id dari baris yang sudah tersaring unit dan
     * kelasnya.
     */
    async itemPerArsip(arsipIds: string[]): Promise<Map<string, ArsipItem[]>> {
        const hasil = new Map<string, ArsipItem[]>();
        const ids = [...new Set(arsipIds)];
        if (ids.length === 0) return hasil;
        const rows: ArsipItem[] = await db
            .select()
            .from(arsipItems)
            .where(sql`${arsipItems.arsipId} = any(${uuidArraySql(ids)})`)
            .orderBy(arsipItems.arsipId, arsipItems.nomorItem, arsipItems.createdAt, arsipItems.id);
        for (const row of rows) {
            const daftar = hasil.get(row.arsipId);
            if (daftar) daftar.push(row);
            else hasil.set(row.arsipId, [row]);
        }
        return hasil;
    }

    async findById(id: string) {
        const [result] = await db
            .select(ARCHIVE_WITH_RULE_SNAPSHOT)
            .from(arsip)
            .leftJoin(arsipRuleSnapshots, and(
                eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                eq(arsipRuleSnapshots.arsipId, arsip.id),
            ))
            .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
            .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
            .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
            .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
            .where(eq(arsip.id, id))
            .limit(1);

        if (!result) return null;

        // Fetch related items from arsip_items table
        const items = await db
            .select()
            .from(arsipItems)
            .where(eq(arsipItems.arsipId, id))
            .orderBy(arsipItems.nomorItem);

        // Nama jalur lokasi ikut rekaman detail; daftar hanya membawa id-nya.
        const jalur = result.storageLocationId
            ? await this.jalurLokasiSimpan(result.storageLocationId)
            : [];
        const lokasi = jalur.at(-1);

        return {
            ...this.toCanonicalReadModel(result as ArchiveWithRuleSnapshot),
            items,
            lokasiSimpan: lokasi ? { ...lokasi, jalur } : null,
        };
    }

    /**
     * Arsip tanpa surat sumber (impor CSV dan Tambah Arsip). Klasifikasi/JRA
     * dan pemicu retensi tidak pernah diterima: arsip mulai berstatus
     * legacy_unverified dan dicocokkan lewat rekonsiliasi aturan.
     *
     * `tolakNomorBerkasGanda`: Tambah Arsip menolak nomor berkas yang sudah
     * dipakai di unit dan tahun yang sama (identitas yang sama dengan impor),
     * di bawah kunci advisory agar dua simpan bersamaan tidak lolos keduanya.
     */
    async create(
        data: NewArsip,
        auditContext: CriticalAuditContext,
        { tolakNomorBerkasGanda = false, sumber }: { tolakNomorBerkasGanda?: boolean; sumber?: 'manual' | 'impor' } = {},
    ) {
        this.assertNoDirectRetentionTrigger(data);
        if (Object.keys(data).some((field) => RULE_ASSIGNMENT_FIELDS.has(field))) {
            throw new ValidationError(
                'Klasifikasi dan hasil akhir JRA wajib ditetapkan melalui registrasi bersnapshot atau rekonsiliasi aturan.',
            );
        }
        return db.transaction(async (tx) => {
            if (data.storageLocationId) await this.kunciLokasiSimpan(tx, data.storageLocationId, data.unitKerjaId);
            const nomorBerkas = data.nomorBerkas?.trim();
            if (tolakNomorBerkasGanda && nomorBerkas) {
                await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${JSON.stringify(['arsip-nomor-berkas', data.unitKerjaId, data.tahun, nomorBerkas])}))`);
                const [ganda] = await tx.select({ id: arsip.id }).from(arsip).where(and(
                    eq(arsip.unitKerjaId, data.unitKerjaId),
                    eq(arsip.tahun, data.tahun),
                    eq(arsip.nomorBerkas, nomorBerkas),
                )).limit(1);
                if (ganda) {
                    throw new ConflictError(`Nomor berkas ${nomorBerkas} sudah dipakai arsip lain di unit ini untuk tahun ${data.tahun}. Periksa daftar arsip atau gunakan nomor berkas lain.`);
                }
            }
            const [result] = await tx
                .insert(arsip)
                .values({
                    ...data,
                    retentionTriggerType: null,
                    retentionTriggerLabel: null,
                    retentionTriggerDate: null,
                    retentionTriggerEvidence: null,
                    tanggalKadaluarsa: null,
                })
                .returning();

            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'create',
                entityType: 'arsip',
                entityId: result.id,
                changes: {
                    after: {
                        unitKerjaId: result.unitKerjaId,
                        jenisArsip: result.jenisArsip,
                        nomorBerkas: result.nomorBerkas,
                        uraianBerkas: result.uraianBerkas,
                        tahun: result.tahun,
                        ruleProvenanceStatus: result.ruleProvenanceStatus,
                        ...(sumber ? { sumber } : {}),
                        ...(result.storageLocationId ? { storageLocationId: result.storageLocationId } : {}),
                        ...(result.lokasiFc || result.lokasiLaci || result.lokasiFolder
                            ? { lokasiFc: result.lokasiFc, lokasiLaci: result.lokasiLaci, lokasiFolder: result.lokasiFolder }
                            : {}),
                        ...(result.klasifikasiKeamanan ? { klasifikasiKeamanan: result.klasifikasiKeamanan } : {}),
                    },
                },
            }, tx);

            return result;
        });
    }

    async getRuleHistory(id: string) {
        return db
            .select()
            .from(arsipRuleSnapshots)
            .where(eq(arsipRuleSnapshots.arsipId, id))
            .orderBy(desc(arsipRuleSnapshots.revision));
    }

    async reconcileRules(
        id: string,
        unitKerjaId: string,
        selection: {
            klasifikasiItemId?: number;
            kodeKlasifikasi?: string;
            jraItemId?: number;
            jraKode?: string;
        },
        reason: string,
        userId?: string,
        auditContext?: CriticalAuditContext,
    ) {
        if (reason.trim().length < 10) {
            throw new ValidationError('Alasan rekonsiliasi minimal 10 karakter.');
        }

        return this.denganPesanKlasifikasiSumber(() => db.transaction(async (tx: any) => {
            const [existing] = await tx
                .select()
                .from(arsip)
                .where(and(eq(arsip.id, id), eq(arsip.unitKerjaId, unitKerjaId)))
                .limit(1)
                .for('update');

            if (!existing) throw new NotFoundError('Arsip');
            if (existing.disposalStatus === 'executed') {
                throw new ConflictError('Arsip yang penyusutannya sudah dilaksanakan tidak dapat diubah.');
            }
            if (existing.legalHold || existing.disposalStatus !== 'active' || existing.disposalBatchId) {
                throw new ConflictError(
                    'Rekonsiliasi aturan tidak dapat dilakukan saat legal hold atau setelah arsip masuk workflow penyusutan.'
                );
            }
            const [activeAppraisal] = await tx
                .select({ id: jraAppraisalCases.id })
                .from(jraAppraisalCases)
                .where(and(
                    eq(jraAppraisalCases.arsipId, id),
                    inArray(jraAppraisalCases.status, ['open', 'in_review']),
                ))
                .limit(1)
                .for('update');
            if (activeAppraisal) {
                throw new ConflictError(
                    'Rekonsiliasi aturan ditolak selama appraisal masih terbuka atau sedang ditelaah.',
                );
            }

            const assignment = await archiveRuleAssignmentService.resolveActive(tx, selection);
            if (
                existing.ruleProvenanceStatus === 'verified'
                && existing.klasifikasiArsipId === assignment.cache.klasifikasiArsipId
                && existing.jraItemId === assignment.cache.jraItemId
                && existing.klasifikasiRuleSetId === assignment.cache.klasifikasiRuleSetId
                && existing.jraRuleSetId === assignment.cache.jraRuleSetId
            ) {
                throw new ConflictError('Arsip sudah menggunakan butir klasifikasi dan JRA aktif yang dipilih.');
            }

            const result = await archiveRuleAssignmentService.appendRevision(
                tx,
                id,
                assignment,
                reason,
                existing.retentionTriggerDate,
                userId,
            );
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'arsip_rule_assignment',
                    entityId: id,
                    changes: {
                        before: {
                            ruleProvenanceStatus: existing.ruleProvenanceStatus,
                            currentRuleSnapshotId: existing.currentRuleSnapshotId,
                        },
                        after: {
                            ruleProvenanceStatus: result.archive.ruleProvenanceStatus,
                            currentRuleSnapshotId: result.snapshot.id,
                            revision: result.snapshot.revision,
                        },
                        reason,
                    },
                }, tx);
            }
            return result;
        }));
    }

    async update(
        id: string,
        data: Partial<Arsip>,
        auditContext?: CriticalAuditContext,
        /** expectedUpdatedAt: the updatedAt the Ubah Metadata dialog loaded; a different stored value is a 409. */
        { expectedUpdatedAt }: { expectedUpdatedAt?: Date } = {},
    ) {
        // HTTP callers supply this context on the server, never from the body.
        // Retain the existing trusted internal, unaudited metadata API contract.
        if (auditContext && !auditContext.userId) {
            throw new ForbiddenError('Identitas aktor perubahan arsip wajib tersedia.');
        }
        const requestedFields = Object.keys(data);
        const changesRuleAssignment = requestedFields.some(field =>
            RULE_ASSIGNMENT_FIELDS.has(field),
        );
        const changesRetentionTrigger = requestedFields.some(field =>
            RETENTION_TRIGGER_FIELDS.has(field),
        );
        const changesSystemManagedState = requestedFields.some(field =>
            SYSTEM_MANAGED_RETENTION_FIELDS.has(field),
        );
        if (changesSystemManagedState) {
            throw new ValidationError(
                'Status penyusutan dan legal hold hanya dapat diubah melalui workflow khusus.'
            );
        }
        if (changesRuleAssignment) {
            throw new ValidationError(
                'Klasifikasi dan keputusan JRA hanya dapat diubah melalui rekonsiliasi aturan agar riwayat revisi tetap utuh.'
            );
        }
        if (changesRetentionTrigger) {
            throw new ValidationError(
                'Pemicu retensi hanya dapat diubah melalui workflow peristiwa retensi dan verifikasi independen.',
            );
        }

        return db.transaction(async (tx: any) => {
            if (auditContext) await lockAuthorizationMandatesShared(tx);
            const [existing] = await tx
                .select()
                .from(arsip)
                .where(eq(arsip.id, id))
                .limit(1)
                .for('update');

            if (!existing) return undefined;
            if (existing.disposalStatus === 'executed') {
                throw new ConflictError(
                    'Arsip yang penyusutannya sudah dilaksanakan tidak dapat diubah.'
                );
            }

            let actorAudit = auditContext;
            let assertGrantCurrent = () => {};
            if (auditContext) {
                const [actor] = await tx.select({ id: users.id, email: users.email, role: users.role,
                    unitKerjaId: users.unitKerjaId, isActive: users.isActive }).from(users)
                    .where(eq(users.id, auditContext.userId!)).limit(1).for('update');
                if (!actor?.isActive || !hasPermission(actor.role as Role, 'arsip', 'update')) {
                    throw new ForbiddenError('Akun aktif dengan izin kelola arsip diperlukan.');
                }
                let access = await recordAccessService.check(actor, 'arsip', id, tx);
                const lockedGrantId = access.grantId;
                if (lockedGrantId) {
                    await tx.select({ id: recordAccessGrants.id }).from(recordAccessGrants)
                        .where(eq(recordAccessGrants.id, lockedGrantId)).for('update');
                    // A revocation may have committed while the grant lock was pending.
                    access = await recordAccessService.check(actor, 'arsip', id, tx);
                }
                // Predikat yang sama dengan hak aksi pada GET /api/arsip/:id.
                if (access.grantId !== lockedGrantId || alasanArsipTerkunci(actor.role, access, existing) !== null) {
                    throw new ForbiddenError('Izin kelola arsip tidak tersedia atau arsip ditahan dalam penyusutan.');
                }
                assertGrantCurrent = () => {
                    // Row locks cannot prevent a time-bounded mandate expiring.
                    if (access.grantExpiresAt && access.grantExpiresAt <= new Date()) {
                        throw new ForbiddenError('Izin akses kelola arsip telah berakhir.');
                    }
                };
                assertGrantCurrent();
                if (
                    data.klasifikasiKeamanan !== undefined
                    && !isAllowedForClassification(actor, data.klasifikasiKeamanan)
                    && normalizeSecurityClassification(data.klasifikasiKeamanan)
                        !== normalizeSecurityClassification(existing.klasifikasiKeamanan)
                ) {
                    throw new ForbiddenError(PESAN_KELAS_MELEBIHI_KEWENANGAN);
                }
                actorAudit = { ...auditContext, userId: actor.id, userEmail: actor.email };
            }
            // Baris sudah dikunci: perubahan orang lain sejak dialog dibuka tidak ditimpa.
            pastikanBelumBerubah(existing.updatedAt, expectedUpdatedAt);
            // Plafon peran di atas hanya membatasi kenaikan; arsip tertaut juga
            // tidak boleh diturunkan di bawah kelas surat sumbernya (NULL = biasa).
            if (data.klasifikasiKeamanan !== undefined && existing.sourceSuratId) {
                this.kelasArsipDariSumber(
                    await this.kelasSumberArsip(tx, existing),
                    data.klasifikasiKeamanan ?? 'biasa',
                );
            }
            // Berkas arsip dari alur surat: tidak di bawah kelas tertinggi surat di dalamnya.
            if (data.klasifikasiKeamanan !== undefined && existing.rangkaianId) {
                this.kelasArsipDariSumber(
                    await this.kelasTertinggiRangkaian(tx, existing.rangkaianId),
                    data.klasifikasiKeamanan ?? 'biasa',
                );
            }
            // Status pinjam arsip mengikuti boksnya; selama arsip atau boksnya
            // dipinjam, tautan lokasi tidak berpindah.
            const lokasiBaru = data.storageLocationId ?? null;
            if (Object.hasOwn(data, 'storageLocationId') && lokasiBaru !== (existing.storageLocationId ?? null)) {
                if (
                    existing.lendingStatus === 'borrowed'
                    || (existing.storageLocationId && await this.boksSedangDipinjam(tx, existing.storageLocationId))
                ) {
                    throw new ConflictError(PESAN_LOKASI_ARSIP_SEDANG_DIPINJAM);
                }
                if (lokasiBaru) await this.kunciLokasiSimpan(tx, lokasiBaru, existing.unitKerjaId);
            }

            const [result] = await tx
                .update(arsip)
                .set({ ...data, updatedAt: new Date() })
                .where(eq(arsip.id, id))
                .returning();

            const sinkronItem = await this.sinkronkanItemArsip(tx, existing, result, requestedFields);

            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...actorAudit,
                    action: 'update',
                    entityType: 'arsip',
                    entityId: id,
                    changes: {
                        // The audit log is append-only and super admins read it
                        // without a record grant: no 'isi' columns (OCR text).
                        before: proyeksiTanpaIsi(existing, KOLOM_ARSIP),
                        after: proyeksiTanpaIsi(result, KOLOM_ARSIP),
                        fields: requestedFields,
                        items: sinkronItem.items,
                        itemSync: sinkronItem.status,
                    },
                }, tx);
            }

            assertGrantCurrent();

            return result;
        });
    }

    /**
     * Menyelaraskan baris arsip_items dengan ringkasan item yang baru disimpan
     * pada baris arsip, di dalam transaksi `update`. Baris diubah di tempat
     * (tanpa hapus/sisip) karena keputusan retensi per item merujuk id-nya.
     * Item utama hanya dikenali bila tunggal atau cocok penuh dengan ringkasan
     * lama; bila tidak, hanya item yang berlokasi sama yang dipindahkan.
     */
    private async sinkronkanItemArsip(
        tx: any,
        existing: Arsip,
        result: Arsip,
        requestedFields: string[],
    ): Promise<{ status: StatusSinkronItemArsip; items: PerubahanItemArsip[] }> {
        const berubah = requestedFields.filter((field): field is KolomArsipCermin =>
            Object.hasOwn(KOLOM_ITEM_CERMIN, field)
            && teks(existing[field as KolomArsipCermin]) !== teks(result[field as KolomArsipCermin]));
        if (berubah.length === 0) return { status: 'tidak_perlu', items: [] };

        const rows: ArsipItem[] = await tx
            .select()
            .from(arsipItems)
            .where(eq(arsipItems.arsipId, existing.id))
            .orderBy(arsipItems.nomorItem, arsipItems.id)
            .for('no key update');
        if (rows.length === 0) return { status: 'tanpa_item', items: [] };

        // Penilaian JRA membekukan rincian item saat diajukan dan membacanya
        // lagi saat diputuskan; keduanya harus sama.
        const [appraisalAktif] = await tx
            .select({ id: jraAppraisalCases.id })
            .from(jraAppraisalCases)
            .where(and(
                eq(jraAppraisalCases.arsipId, existing.id),
                inArray(jraAppraisalCases.status, ['open', 'in_review']),
            ))
            .limit(1)
            .for('update');
        if (appraisalAktif) {
            throw new ConflictError(
                'Ringkasan item dan lokasi arsip tidak dapat diubah selama appraisal JRA masih terbuka atau sedang ditelaah.',
            );
        }

        const cocokRingkasanLama = rows.filter(row =>
            teks(row.nomorItem) === teks(existing.nomorItem)
            && teks(row.uraianItem) === teks(existing.uraianItem)
            && teks(row.tingkatPerkembangan) === teks(existing.tingkatPerkembangan)
            && teks(row.tanggalItem) === teks(existing.tanggalArsip));
        const utama = rows.length === 1 ? rows[0]
            : cocokRingkasanLama.length === 1 ? cocokRingkasanLama[0] : null;

        const nilaiItem = (kolom: KolomItemCermin, nilai: unknown) =>
            kolom === 'tanggalItem' && teks(nilai) === '' ? null : (nilai ?? null);
        const perubahanPerBaris = new Map<string, Partial<Record<KolomItemCermin, unknown>>>();
        if (utama) {
            const set: Partial<Record<KolomItemCermin, unknown>> = {};
            for (const [kolomArsip, kolomItem] of Object.entries(KOLOM_ITEM_CERMIN) as [KolomArsipCermin, KolomItemCermin][]) {
                if (teks(utama[kolomItem]) !== teks(result[kolomArsip])) {
                    set[kolomItem] = nilaiItem(kolomItem, result[kolomArsip]);
                }
            }
            if (Object.keys(set).length > 0) perubahanPerBaris.set(utama.id, set);
        }

        const lokasiLama = KOLOM_LOKASI.map(kolom => teks(existing[kolom]));
        const lokasiBerubah = berubah.some(field => (KOLOM_LOKASI as readonly string[]).includes(field));
        if (lokasiBerubah && lokasiLama.some(Boolean)) {
            for (const row of rows) {
                if (row.id === utama?.id) continue;
                if (!KOLOM_LOKASI.every((kolom, index) => teks(row[kolom]) === lokasiLama[index])) continue;
                const set: Partial<Record<KolomItemCermin, unknown>> = {};
                for (const kolom of KOLOM_LOKASI) {
                    if (teks(row[kolom]) !== teks(result[kolom])) set[kolom] = result[kolom] ?? null;
                }
                if (Object.keys(set).length > 0) perubahanPerBaris.set(row.id, set);
            }
        }

        const items: PerubahanItemArsip[] = [];
        for (const row of rows) {
            const set = perubahanPerBaris.get(row.id);
            if (!set) continue;
            const [updated] = await tx
                .update(arsipItems)
                .set(set)
                .where(and(eq(arsipItems.id, row.id), eq(arsipItems.arsipId, existing.id)))
                .returning();
            const kolom = Object.keys(set) as KolomItemCermin[];
            items.push({
                id: row.id,
                before: Object.fromEntries(kolom.map(key => [key, row[key]])),
                after: Object.fromEntries(kolom.map(key => [key, updated?.[key]])),
            });
        }

        return { status: utama ? 'disinkronkan' : 'item_utama_ambigu', items };
    }

    async delete(id: string) {
        void id;
        throw new ConflictError(
            'Penghapusan langsung arsip dinonaktifkan. Gunakan workflow penyusutan sesuai JRA dan legal hold.'
        );
    }

    // Create arsip from surat masuk
    async archiveFromSuratMasuk(suratMasukId: string, metadata: {
        klasifikasiItemId?: number;
        jraItemId?: number;
        nomorBerkas?: string;
        kodeKlasifikasi?: string;
        uraianBerkas?: string;
        lokasiFc?: string;
        lokasiLaci?: string;
        lokasiFolder?: string;
        jraKode?: string;
        jraUraian?: string;
        retensiAktif?: string;
        retensiInaktif?: string;
        retentionTriggerType?: ArchiveRetentionMetadata['retentionTriggerType'];
        retentionTriggerLabel?: string;
        retentionTriggerDate?: string;
        retentionTriggerEvidence?: string;
        jraVersion?: string;
        jraReference?: string;
        hasilAkhir?: string;
        keterangan?: string;
        klasifikasiKeamanan?: string;
        personInCharge?: string;
        unitPengolah?: string;
        kurunWaktu?: string;
        nomorItem?: string;
        uraianItem?: string;
        tingkatPerkembangan?: string;
        tanggalArsip?: string;
        jumlah?: number;
        storageLocationId?: string;
        createdBy?: string;
    }, authorizedUnitKerjaId?: string, auditContext?: CriticalAuditContext) {
        const { suratMasuk } = await import('../db/schema');
        this.assertNoDirectRetentionTrigger(metadata);

        return await db.transaction(async (tx: any) => {
            // Get the surat masuk — locked so concurrent requests cannot both pass the
            // "already archived" check below and create duplicate arsip rows
            const [surat] = await tx
                .select()
                .from(suratMasuk)
                .where(eq(suratMasuk.id, suratMasukId))
                .limit(1)
                .for('update');

            if (!surat) {
                throw new Error('Surat masuk not found');
            }
            // Route authorization happens before this transaction. Re-check
            // the mutable source state and its authorized unit after acquiring
            // the row lock to close delete/archive and unit-transfer races.
            if (authorizedUnitKerjaId && surat.unitKerjaId !== authorizedUnitKerjaId) {
                throw new NotFoundError('Surat masuk');
            }
            if (surat.isDeleted) {
                throw new NotFoundError('Surat masuk');
            }
            if (surat.isArchived) {
                throw new ConflictError('Surat masuk sudah diarsipkan');
            }
            // Dihitung dari baris yang terkunci: kelas arsip >= kelas sumber.
            const klasifikasiKeamanan = this.kelasArsipDariSumber(
                kelasSumberSurat('surat_masuk', surat),
                metadata.klasifikasiKeamanan,
            );

            if (metadata.storageLocationId) {
                await this.kunciLokasiSimpan(tx, metadata.storageLocationId, surat.unitKerjaId);
            }

            // Check if already archived
            const [existing] = await tx
                .select()
                .from(arsip)
                .where(and(
                    eq(arsip.sourceSuratId, suratMasukId),
                    eq(arsip.jenisArsip, 'masuk')
                ))
                .limit(1);

            if (existing) {
                throw new Error('Surat masuk sudah diarsipkan');
            }

            // Resolve both decisions against the currently published instruments.
            // Client-provided retention text/version/outcome is display-only and is
            // intentionally ignored to prevent a forged disposal decision.
            const assignment = await archiveRuleAssignmentService.resolveActive(tx, {
                ...metadata,
                klasifikasiItemId: metadata.klasifikasiItemId ?? (metadata.kodeKlasifikasi?.trim() ? undefined : surat.klasifikasiItemId ?? undefined),
                jraItemId: metadata.jraItemId ?? (metadata.jraKode?.trim() ? undefined : surat.jraItemId ?? undefined),
            });
            this.assertRuleIdentityMatchesSource(assignment, surat);
            this.assertClassificationMatchesSource(
                assignment.cache.kodeKlasifikasi,
                [surat.klasifikasiKode],
                'surat masuk sumber',
            );

            // Create arsip entry
            const [arsipEntry] = await tx
                .insert(arsip)
                .values({
                    unitKerjaId: surat.unitKerjaId,
                    jenisArsip: 'masuk',
                    sourceSuratId: suratMasukId,
                    tahun: surat.tahun,
                    nomorBerkas: metadata.nomorBerkas,
                    uraianBerkas: metadata.uraianBerkas || surat.perihal,
                    tanggalArsip: metadata.tanggalArsip || surat.tanggalSurat,
                    lokasiFc: metadata.lokasiFc,
                    lokasiLaci: metadata.lokasiLaci,
                    lokasiFolder: metadata.lokasiFolder,
                    storageLocationId: metadata.storageLocationId ?? null,
                    retentionTriggerType: null,
                    retentionTriggerLabel: null,
                    retentionTriggerDate: null,
                    retentionTriggerEvidence: null,
                    klasifikasiKeamanan,
                    personInCharge: metadata.personInCharge,
                    unitPengolah: metadata.unitPengolah,
                    kurunWaktu: metadata.kurunWaktu,
                    nomorItem: metadata.nomorItem,
                    uraianItem: metadata.uraianItem,
                    tingkatPerkembangan: metadata.tingkatPerkembangan,
                    jumlah: metadata.jumlah,
                    keterangan: metadata.keterangan,
                    nomorSuratOriginal: surat.nomorSurat,
                    tanggalSuratOriginal: surat.tanggalSurat,
                    perihalOriginal: surat.perihal,
                    tanggalKadaluarsa: null,
                    ...assignment.cache,
                    createdBy: metadata.createdBy,
                })
                .returning();

            // Insert items into arsip_items table
            if ((metadata as any).items && Array.isArray((metadata as any).items) && (metadata as any).items.length > 0) {
                const itemsToInsert = (metadata as any).items.map((item: any) => ({
                    arsipId: arsipEntry.id,
                    nomorItem: item.nomor || item.nomorItem || '',
                    uraianItem: item.uraian || item.uraianItem || '',
                    tingkatPerkembangan: item.perkembangan || item.tingkatPerkembangan || '',
                    tanggalItem: item.tanggal || item.tanggalItem || null,
                    jumlah: item.jumlah || 1,
                    mediaType: item.mediaType || 'kertas',
                    lokasiFc: item.lokasiFc || '',
                    lokasiLaci: item.lokasiLaci || '',
                    lokasiFolder: item.lokasiFolder || '',
                }));
                await tx.insert(arsipItems).values(itemsToInsert);
            }

            // Update surat masuk isArchived flag
            await tx
                .update(suratMasuk)
                .set({ isArchived: true, updatedAt: new Date(),
                    klasifikasiItemId: assignment.cache.klasifikasiArsipId,
                    jraItemId: assignment.cache.jraItemId,
                    klasifikasiKode: assignment.cache.kodeKlasifikasi,
                    klasifikasiUraian: assignment.snapshot.classification.title,
                })
                .where(eq(suratMasuk.id, suratMasukId));

            const archived = await archiveRuleAssignmentService.attachInitialSnapshot(
                tx,
                arsipEntry.id,
                assignment,
                metadata.createdBy,
            );
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'archive',
                    entityType: 'surat_masuk',
                    entityId: suratMasukId,
                    changes: {
                        before: { klasifikasiItemId: surat.klasifikasiItemId ?? null, jraItemId: surat.jraItemId ?? null },
                        after: { arsipId: arsipEntry.id, isArchived: true, klasifikasiItemId: assignment.cache.klasifikasiArsipId,
                            jraItemId: assignment.cache.jraItemId, kodeKlasifikasi: assignment.cache.kodeKlasifikasi },
                    },
                }, tx);
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'create',
                    entityType: 'arsip',
                    entityId: arsipEntry.id,
                    changes: { after: { sourceSuratId: suratMasukId, jenisArsip: 'masuk',
                        storageLocationId: arsipEntry.storageLocationId ?? null } },
                }, tx);
            }
            return archived;
        });
    }

    // Create arsip from surat keluar
    async archiveFromSuratKeluar(suratKeluarId: string, metadata: {
        klasifikasiItemId?: number;
        jraItemId?: number;
        nomorBerkas?: string;
        kodeKlasifikasi?: string;
        uraianBerkas?: string;
        lokasiFc?: string;
        lokasiLaci?: string;
        lokasiFolder?: string;
        jraKode?: string;
        jraUraian?: string;
        retensiAktif?: string;
        retensiInaktif?: string;
        retentionTriggerType?: ArchiveRetentionMetadata['retentionTriggerType'];
        retentionTriggerLabel?: string;
        retentionTriggerDate?: string;
        retentionTriggerEvidence?: string;
        jraVersion?: string;
        jraReference?: string;
        hasilAkhir?: string;
        keterangan?: string;
        klasifikasiKeamanan?: string;
        personInCharge?: string;
        unitPengolah?: string;
        kurunWaktu?: string;
        nomorItem?: string;
        uraianItem?: string;
        tingkatPerkembangan?: string;
        tanggalArsip?: string;
        jumlah?: number;
        storageLocationId?: string;
        createdBy?: string;
    }, authorizedUnitKerjaId?: string, auditContext?: CriticalAuditContext) {
        const { suratKeluar } = await import('../db/schema');
        this.assertNoDirectRetentionTrigger(metadata);

        return await db.transaction(async (tx: any) => {
            // Get the surat keluar — locked so concurrent requests cannot both pass the
            // "already archived" check below and create duplicate arsip rows
            const [surat] = await tx
                .select()
                .from(suratKeluar)
                .where(eq(suratKeluar.id, suratKeluarId))
                .limit(1)
                .for('update');

            if (!surat) {
                throw new Error('Surat keluar not found');
            }
            if (authorizedUnitKerjaId && surat.unitKerjaId !== authorizedUnitKerjaId) {
                throw new NotFoundError('Surat keluar');
            }
            if (surat.isDeleted) {
                throw new NotFoundError('Surat keluar');
            }
            if (surat.isArchived) {
                throw new ConflictError('Surat keluar sudah diarsipkan');
            }
            if (surat.approvalStatus !== 'approved') {
                throw new ConflictError(
                    'Surat keluar harus memperoleh persetujuan final sebelum dapat diregistrasikan sebagai arsip',
                );
            }
            const klasifikasiKeamanan = this.kelasArsipDariSumber(
                kelasSumberSurat('surat_keluar', surat),
                metadata.klasifikasiKeamanan,
            );

            if (metadata.storageLocationId) {
                await this.kunciLokasiSimpan(tx, metadata.storageLocationId, surat.unitKerjaId);
            }

            // Check if already archived
            const [existing] = await tx
                .select()
                .from(arsip)
                .where(and(
                    eq(arsip.sourceSuratId, suratKeluarId),
                    eq(arsip.jenisArsip, 'keluar')
                ))
                .limit(1);

            if (existing) {
                throw new Error('Surat keluar sudah diarsipkan');
            }

            const assignment = await archiveRuleAssignmentService.resolveActive(tx, {
                ...metadata,
                klasifikasiItemId: metadata.klasifikasiItemId ?? (metadata.kodeKlasifikasi?.trim() ? undefined : surat.klasifikasiItemId ?? undefined),
                jraItemId: metadata.jraItemId ?? (metadata.jraKode?.trim() ? undefined : surat.jraItemId ?? undefined),
            });
            this.assertRuleIdentityMatchesSource(assignment, surat, PESAN_ATURAN_BEDA_SURAT_KELUAR_DISETUJUI);
            // Surat tanpa identitas katalog (kode mentah dari sumber impor) tidak
            // dapat dicocokkan secara harfiah dan tidak dapat lagi disunting
            // setelah disetujui. Butir katalog pilihan pengarsip dipakai, dan kode
            // asalnya dicatat pada jejak audit. Surat beridentitas katalog tetap
            // wajib cocok persis.
            const kodeAsalTanpaKatalog = surat.klasifikasiItemId
                ? null
                : [surat.klasifikasiFasilitatifKode, surat.klasifikasiSubstantifKode]
                    .map((code: string | null) => code?.trim())
                    .filter((code: string | undefined): code is string => Boolean(code));
            if (kodeAsalTanpaKatalog === null) {
                this.assertClassificationMatchesSource(
                    assignment.cache.kodeKlasifikasi,
                    [surat.klasifikasiFasilitatifKode, surat.klasifikasiSubstantifKode],
                    'surat keluar sumber',
                );
            } else if (kodeAsalTanpaKatalog.length > 0) {
                // Pengaman basis data mencocokkan kode arsip dengan kode surat
                // saat baris arsip dibuat, jadi pilihan katalog disimpan pada
                // surat lebih dahulu dalam transaksi yang sama.
                const tipe = assignment.snapshot.classification.type;
                await tx
                    .update(suratKeluar)
                    .set({
                        klasifikasiFasilitatifKode: tipe === 'fasilitatif' ? assignment.cache.kodeKlasifikasi : null,
                        klasifikasiFasilitatif: tipe === 'fasilitatif' ? assignment.snapshot.classification.title : null,
                        klasifikasiSubstantifKode: tipe === 'substantif' ? assignment.cache.kodeKlasifikasi : null,
                        klasifikasiSubstantif: tipe === 'substantif' ? assignment.snapshot.classification.title : null,
                    })
                    .where(eq(suratKeluar.id, suratKeluarId));
            }

            // Create arsip entry
            const [arsipEntry] = await tx
                .insert(arsip)
                .values({
                    unitKerjaId: surat.unitKerjaId,
                    jenisArsip: 'keluar',
                    sourceSuratId: suratKeluarId,
                    tahun: surat.tahun,
                    nomorBerkas: metadata.nomorBerkas,
                    uraianBerkas: metadata.uraianBerkas || surat.perihal,
                    tanggalArsip: metadata.tanggalArsip || surat.tanggalSurat,
                    lokasiFc: metadata.lokasiFc,
                    lokasiLaci: metadata.lokasiLaci,
                    lokasiFolder: metadata.lokasiFolder,
                    storageLocationId: metadata.storageLocationId ?? null,
                    retentionTriggerType: null,
                    retentionTriggerLabel: null,
                    retentionTriggerDate: null,
                    retentionTriggerEvidence: null,
                    klasifikasiKeamanan,
                    personInCharge: metadata.personInCharge,
                    unitPengolah: metadata.unitPengolah,
                    kurunWaktu: metadata.kurunWaktu,
                    nomorItem: metadata.nomorItem,
                    uraianItem: metadata.uraianItem,
                    tingkatPerkembangan: metadata.tingkatPerkembangan,
                    jumlah: metadata.jumlah,
                    keterangan: metadata.keterangan,
                    nomorSuratOriginal: surat.nomorSurat,
                    tanggalSuratOriginal: surat.tanggalSurat,
                    perihalOriginal: surat.perihal,
                    tanggalKadaluarsa: null,
                    ...assignment.cache,
                    createdBy: metadata.createdBy,
                })
                .returning();

            // Insert items into arsip_items table
            if ((metadata as any).items && Array.isArray((metadata as any).items) && (metadata as any).items.length > 0) {
                const itemsToInsert = (metadata as any).items.map((item: any) => ({
                    arsipId: arsipEntry.id,
                    nomorItem: item.nomor || item.nomorItem || '',
                    uraianItem: item.uraian || item.uraianItem || '',
                    tingkatPerkembangan: item.perkembangan || item.tingkatPerkembangan || '',
                    tanggalItem: item.tanggal || item.tanggalItem || null,
                    jumlah: item.jumlah || 1,
                    mediaType: item.mediaType || 'kertas',
                    lokasiFc: item.lokasiFc || '',
                    lokasiLaci: item.lokasiLaci || '',
                    lokasiFolder: item.lokasiFolder || '',
                }));
                await tx.insert(arsipItems).values(itemsToInsert);
            }

            // Update surat keluar isArchived flag
            await tx
                .update(suratKeluar)
                .set({ isArchived: true, updatedAt: new Date(),
                    klasifikasiItemId: assignment.cache.klasifikasiArsipId,
                    jraItemId: assignment.cache.jraItemId,
                    klasifikasiFasilitatifKode: assignment.snapshot.classification.type === 'fasilitatif' ? assignment.cache.kodeKlasifikasi : null,
                    klasifikasiFasilitatif: assignment.snapshot.classification.type === 'fasilitatif' ? assignment.snapshot.classification.title : null,
                    klasifikasiSubstantifKode: assignment.snapshot.classification.type === 'substantif' ? assignment.cache.kodeKlasifikasi : null,
                    klasifikasiSubstantif: assignment.snapshot.classification.type === 'substantif' ? assignment.snapshot.classification.title : null,
                })
                .where(eq(suratKeluar.id, suratKeluarId));

            const archived = await archiveRuleAssignmentService.attachInitialSnapshot(
                tx,
                arsipEntry.id,
                assignment,
                metadata.createdBy,
            );
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'archive',
                    entityType: 'surat_keluar',
                    entityId: suratKeluarId,
                    changes: {
                        before: {
                            klasifikasiItemId: surat.klasifikasiItemId ?? null,
                            jraItemId: surat.jraItemId ?? null,
                            ...(kodeAsalTanpaKatalog?.length ? { kodeKlasifikasiAsal: kodeAsalTanpaKatalog.join(', ') } : {}),
                        },
                        after: { arsipId: arsipEntry.id, isArchived: true, klasifikasiItemId: assignment.cache.klasifikasiArsipId,
                            jraItemId: assignment.cache.jraItemId, kodeKlasifikasi: assignment.cache.kodeKlasifikasi },
                    },
                }, tx);
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'create',
                    entityType: 'arsip',
                    entityId: arsipEntry.id,
                    changes: { after: { sourceSuratId: suratKeluarId, jenisArsip: 'keluar',
                        storageLocationId: arsipEntry.storageLocationId ?? null } },
                }, tx);
            }
            return archived;
        });
    }

    /**
     * Berkas arsip dari satu alur surat (rangkaian) yang sudah diberkaskan:
     * satu baris arsip milik unit pengolah, dan satu butir untuk setiap surat
     * anggota, urut tanggal surat. Dijalankan di dalam transaksi pemanggil,
     * yang sudah mengunci rangkaian dan memeriksa wewenangnya.
     *
     * - Surat anggota tidak diubah: `is_archived` dan pemiliknya tetap. Berkas
     *   ini tidak memakai `source_surat_id`, jadi pengaman 0021 tidak berlaku;
     *   surat anggota terkunci oleh status rangkaian (0046).
     * - Kelas keamanan berkas tidak boleh di bawah kelas tertinggi anggotanya.
     *   Kelas anggota yang tidak dikenal menghentikan pengarsipan.
     * - Uraian butir memuat nomor dan perihal hanya untuk surat milik unit
     *   pengolah sendiri yang kelasnya terbuka. Surat unit lain dan surat yang
     *   kelasnya memerlukan izin akses per rekaman dicatat tanpa nomor dan
     *   perihal: hak baca atas berkas arsip bukan hak baca atas surat itu.
     *   Isinya tetap dibaca lewat alur surat, yang menyamarkan per pembaca.
     */
    async registerFromRangkaian(tx: any, input: {
        rangkaian: { id: string; kode: string; tahun: number; unitPengolahId: string };
        klasifikasiItemId: number;
        jraItemId: number;
        nomorBerkas: string;
        uraianBerkas: string;
        klasifikasiKeamanan?: string | null;
        storageLocationId?: string | null;
        lokasiFc?: string | null;
        lokasiLaci?: string | null;
        lokasiFolder?: string | null;
        keterangan?: string | null;
        createdBy?: string;
    }): Promise<{ arsip: Arsip; jumlahButir: number; kelasTertinggiAnggota: string; anggota: Array<{ jenis: 'surat_masuk' | 'surat_keluar'; suratId: string }> }> {
        const { rangkaian } = input;
        const anggota = barisDari<{
            jenis: 'surat_masuk' | 'surat_keluar'; surat_id: string; peran: string;
            nomor_surat: string | null; perihal: string | null; tanggal_surat: string | null;
            sifat_surat: string | null; klasifikasi_keamanan: string | null;
            unit_kerja_id: string | null; unit_nama: string | null;
        }>(await tx.execute(sql`
            SELECT CASE WHEN a.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END AS jenis,
                   coalesce(a.surat_masuk_id, a.surat_keluar_id)::text AS surat_id,
                   a.peran,
                   coalesce(sm.nomor_surat, sk.nomor_surat) AS nomor_surat,
                   coalesce(sm.perihal, sk.perihal) AS perihal,
                   coalesce(sm.tanggal_surat, sk.tanggal_surat)::text AS tanggal_surat,
                   sm.sifat_surat, sk.klasifikasi_keamanan,
                   coalesce(sm.unit_kerja_id, sk.unit_kerja_id) AS unit_kerja_id, u.name AS unit_nama
              FROM rangkaian_anggota a
              LEFT JOIN surat_masuk sm ON sm.id = a.surat_masuk_id
              LEFT JOIN surat_keluar sk ON sk.id = a.surat_keluar_id
              LEFT JOIN unit_kerja u ON u.id = coalesce(sm.unit_kerja_id, sk.unit_kerja_id)
             WHERE a.rangkaian_id = ${rangkaian.id}
               AND coalesce(sm.is_deleted, sk.is_deleted) IS NOT TRUE
             ORDER BY coalesce(sm.tanggal_surat, sk.tanggal_surat) NULLS LAST, a.ditambahkan_at, a.id`));
        if (anggota.length === 0) {
            throw new ValidationError('Rangkaian ini tidak memiliki surat yang dapat diarsipkan.');
        }

        let kelasTertinggiAnggota = 'biasa';
        const kelasAnggota = anggota.map((row) => {
            const kelas = kelasSumberSurat(row.jenis, { sifatSurat: row.sifat_surat, klasifikasiKeamanan: row.klasifikasi_keamanan });
            const rank = rankKelas(kelas);
            if (rank === null) {
                throw new ValidationError(
                    'Klasifikasi keamanan salah satu surat dalam rangkaian tidak dikenali. Perbaiki sifat atau klasifikasi keamanan surat itu terlebih dahulu.',
                );
            }
            if (rank > (rankKelas(kelasTertinggiAnggota) ?? 0)) kelasTertinggiAnggota = kelas;
            return kelas;
        });
        const klasifikasiKeamanan = this.kelasArsipDariSumber(kelasTertinggiAnggota, input.klasifikasiKeamanan);

        const [unit] = await tx.select({ name: unitKerja.name }).from(unitKerja)
            .where(eq(unitKerja.id, rangkaian.unitPengolahId)).limit(1);
        if (!unit) throw new ValidationError('Unit pengolah berkas tidak ditemukan.');

        if (input.storageLocationId) {
            await this.kunciLokasiSimpan(tx, input.storageLocationId, rangkaian.unitPengolahId);
        }

        // Berkas ganda dan aturan retensi diperiksa sebelum keunikan nomor berkas: pengiriman ulang
        // mendapat pesan yang benar, dan permintaan yang memang akan ditolak tidak dapat dipakai
        // untuk menebak nomor berkas yang sudah ada di unit pengolah.
        const [sudahAda] = await tx.select({ id: arsip.id }).from(arsip)
            .where(eq(arsip.rangkaianId, rangkaian.id)).limit(1);
        if (sudahAda) throw new ConflictError('Rangkaian ini sudah memiliki berkas arsip.');

        const assignment = await archiveRuleAssignmentService.resolveActive(tx, {
            klasifikasiItemId: input.klasifikasiItemId,
            jraItemId: input.jraItemId,
        });

        const nomorBerkas = input.nomorBerkas.trim();
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${JSON.stringify(['arsip-nomor-berkas', rangkaian.unitPengolahId, rangkaian.tahun, nomorBerkas])}))`);
        const [ganda] = await tx.select({ id: arsip.id }).from(arsip).where(and(
            eq(arsip.unitKerjaId, rangkaian.unitPengolahId),
            eq(arsip.tahun, rangkaian.tahun),
            eq(arsip.nomorBerkas, nomorBerkas),
        )).limit(1);
        if (ganda) {
            throw new ConflictError(`Nomor berkas ${nomorBerkas} sudah dipakai arsip lain di unit pengolah untuk tahun ${rangkaian.tahun}. Gunakan nomor berkas lain.`);
        }

        const butir = anggota.map((row, index) => {
            const jenisTeks = row.jenis === 'surat_masuk' ? 'Surat masuk' : 'Surat keluar';
            // Nomor dan perihal hanya untuk surat milik unit pengolah sendiri yang kelasnya terbuka:
            // berkas ini dibaca seluruh unit pengolah, sedangkan surat unit lain tidak.
            const milikUnitPengolah = row.unit_kerja_id === rangkaian.unitPengolahId;
            const uraian = requiresExplicitAccessGrant(kelasAnggota[index])
                ? `${jenisTeks} (isi dikecualikan; lihat alur surat ${rangkaian.kode})`
                : !milikUnitPengolah
                    ? `${jenisTeks} dari ${row.unit_nama?.trim() || 'unit lain'} (rincian pada alur surat ${rangkaian.kode})`
                    : `${jenisTeks} ${row.nomor_surat?.trim() ? `No. ${row.nomor_surat.trim()}` : 'tanpa nomor'}: ${row.perihal?.trim() || '-'}`;
            return {
                // Lebar tetap agar urutan teks sama dengan urutan tanggal pada berkas berisi 10 surat atau lebih.
                nomorItem: String(index + 1).padStart(String(anggota.length).length, '0'),
                uraianItem: uraian,
                tingkatPerkembangan: 'Asli',
                tanggalItem: row.tanggal_surat,
                jumlah: 1,
                mediaType: 'kertas',
                lokasiFc: input.lokasiFc?.trim() || '',
                lokasiLaci: input.lokasiLaci?.trim() || '',
                lokasiFolder: input.lokasiFolder?.trim() || '',
                sourceSuratMasukId: row.jenis === 'surat_masuk' ? row.surat_id : null,
                sourceSuratKeluarId: row.jenis === 'surat_keluar' ? row.surat_id : null,
            };
        });
        const tanggal = anggota.map((row) => row.tanggal_surat).filter((nilai): nilai is string => Boolean(nilai)).sort();
        const induk = anggota.find((row) => row.peran === 'induk') ?? anggota[0];

        const [arsipEntry] = await tx
            .insert(arsip)
            .values({
                unitKerjaId: rangkaian.unitPengolahId,
                // Jenis mengikuti surat induk agar berkas tampil pada tab daftar arsip yang sama.
                jenisArsip: induk.jenis === 'surat_masuk' ? 'masuk' : 'keluar',
                sourceSuratId: null,
                rangkaianId: rangkaian.id,
                tahun: rangkaian.tahun,
                nomorBerkas,
                uraianBerkas: input.uraianBerkas.trim(),
                tanggalArsip: butir[0].tanggalItem,
                lokasiFc: input.lokasiFc?.trim() || null,
                lokasiLaci: input.lokasiLaci?.trim() || null,
                lokasiFolder: input.lokasiFolder?.trim() || null,
                storageLocationId: input.storageLocationId ?? null,
                retentionTriggerType: null,
                retentionTriggerLabel: null,
                retentionTriggerDate: null,
                retentionTriggerEvidence: null,
                klasifikasiKeamanan,
                unitPengolah: unit.name,
                kurunWaktu: tanggal.length > 0 ? `${tanggal[0]} s/d ${tanggal[tanggal.length - 1]}` : null,
                nomorItem: butir[0].nomorItem,
                uraianItem: butir[0].uraianItem,
                tingkatPerkembangan: butir[0].tingkatPerkembangan,
                jumlah: butir.length,
                keterangan: input.keterangan?.trim() || null,
                nomorSuratOriginal: rangkaian.kode,
                perihalOriginal: input.uraianBerkas.trim(),
                tanggalKadaluarsa: null,
                ...assignment.cache,
                createdBy: input.createdBy,
            })
            .returning();

        await tx.insert(arsipItems).values(butir.map((item) => ({ ...item, arsipId: arsipEntry.id })));

        const terdaftar = await archiveRuleAssignmentService.attachInitialSnapshot(
            tx,
            arsipEntry.id,
            assignment,
            input.createdBy,
        );
        return {
            arsip: terdaftar,
            jumlahButir: butir.length,
            kelasTertinggiAnggota,
            anggota: anggota.map((row) => ({ jenis: row.jenis, suratId: row.surat_id })),
        };
    }

    /** Evaluate lifecycle state from the archive's immutable current snapshot. */
    evaluateCanonicalRetention(row: Partial<ArchiveWithRuleSnapshot>): CanonicalRetentionEvaluation {
        return archiveRuleAssignmentService.evaluateCanonicalRetention(
            row.retentionTriggerDate,
            {
                arsipId: row.id,
                ruleProvenanceStatus: row.ruleProvenanceStatus,
                currentRuleSnapshotId: row.currentRuleSnapshotId,
                jraItemId: row.jraItemId,
                jraRuleSetId: row.jraRuleSetId,
                retentionDecisionHash: row.retentionDecisionHash,
                snapshotId: row.ruleSnapshotId,
                snapshotArsipId: row.ruleSnapshotArsipId,
                snapshotStatus: row.ruleSnapshotStatus,
                snapshotJraItemId: row.ruleSnapshotJraItemId,
                snapshotJraRuleSetId: row.ruleSnapshotJraRuleSetId,
                snapshot: row.ruleSnapshot,
                snapshotSha256: row.ruleSnapshotSha256,
                currentRetentionTriggerEventId: row.currentRetentionTriggerEventId,
                triggerEventRecordId: row.triggerEventRecordId,
                triggerEventArsipId: row.triggerEventArsipId,
                triggerEventDate: row.triggerEventDate,
                triggerEventRevision: row.triggerEventRevision,
                triggerEventActorId: row.triggerEventActorId,
                triggerVerificationVerdict: row.triggerVerificationVerdict,
                triggerVerifierId: row.triggerVerifierId,
                latestTriggerEventRevision: row.latestTriggerEventRevision,
                currentAppraisalDecisionId: row.currentAppraisalDecisionId,
                appraisalDecisionRecordId: row.appraisalDecisionRecordId,
                appraisalDecisionArsipId: row.appraisalDecisionArsipId,
                appraisalDecisionStatus: row.appraisalDecisionStatus,
                appraisalDecisionOutcome: row.appraisalDecisionOutcome,
                appraisalDecisionSnapshot: row.appraisalDecisionSnapshot,
                appraisalDecisionSha256: row.appraisalDecisionSha256,
                appraisalCaseStatus: row.appraisalCaseStatus,
                hasActiveAppraisalCase: row.hasActiveAppraisalCase,
            },
        );
    }

    /**
     * Public archive reads expose the raw columns only as compatibility fields.
     * Their values are replaced from verified evidence, while canonicalRetention
     * makes the authority and any fail-closed reason explicit to clients.
     */
    private toCanonicalReadModel(row: ArchiveWithRuleSnapshot) {
        const canonicalRetention = this.evaluateCanonicalRetention(row);
        const archive = withoutRuleSnapshot(row);
        const classification = archiveRuleAssignmentService.readClassificationSnapshot({
            archiveId: row.id, currentSnapshotId: row.currentRuleSnapshotId,
            snapshotId: row.ruleSnapshotId, snapshotArsipId: row.ruleSnapshotArsipId,
            snapshotStatus: row.ruleSnapshotStatus, snapshot: row.ruleSnapshot,
            snapshotSha256: row.ruleSnapshotSha256, classificationItemId: row.klasifikasiArsipId,
            classificationRuleSetId: row.klasifikasiRuleSetId, classificationSnapshotHash: row.klasifikasiSnapshotHash,
        });
        const displayDisposition = canonicalRetention.effectiveDispositionCode
            || canonicalRetention.normalizedRetention?.dispositionCode
            || null;
        return {
            ...archive,
            klasifikasiArsip: classification?.title ?? null,
            klasifikasiTipe: classification?.type ?? null,
            retentionTriggerType: canonicalRetention.verified
                ? (row.triggerEventType as Arsip['retentionTriggerType'])
                : null,
            retentionTriggerLabel: canonicalRetention.verified ? row.triggerEventLabel : null,
            retentionTriggerDate: canonicalRetention.verified ? row.triggerEventDate : null,
            retentionTriggerEvidence: canonicalRetention.verified
                ? row.triggerEventEvidenceUri
                : null,
            tanggalKadaluarsa: canonicalRetention.verified
                ? canonicalRetention.dates.tanggalKadaluarsa
                : null,
            hasilAkhir: canonicalRetention.verified && displayDisposition
                ? dispositionLabel(displayDisposition)
                : null,
            canonicalRetention,
        };
    }

    // Get arsip that will expire within N days
    async getExpiring(
        unitKerjaId?: string | null,
        daysAhead: number = 30,
        securityClassifications?: string[] | null,
    ) {
        // Hari ini dan batas ke depan menurut kalender WIB, bukan jam server.
        const todayIso = jakartaDate();
        const futureIso = new Date(Date.parse(`${todayIso}T00:00:00.000Z`) + daysAhead * 86_400_000).toISOString().slice(0, 10);

        const rows = await db
            .select(ARCHIVE_LIST_WITH_RULE_SNAPSHOT)
            .from(arsip)
            .leftJoin(arsipRuleSnapshots, and(
                eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                eq(arsipRuleSnapshots.arsipId, arsip.id),
            ))
            .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
            .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
            .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
            .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
            .where(and(
                unitKerjaId ? eq(arsip.unitKerjaId, unitKerjaId) : undefined,
                archiveSecurityCondition(securityClassifications),
                eq(arsip.legalHold, false),
                eq(arsip.ruleProvenanceStatus, 'verified'),
                isNotNull(arsip.currentRetentionTriggerEventId),
                isNotNull(arsip.retentionTriggerDate),
            ))
            .limit(5000);

        return rows.flatMap(row => {
            // The cache check is only an additional fail-closed invariant; all
            // dates and eligibility below still come from canonical evidence.
            if (row.legalHold || !row.retentionTriggerDate) return [];
            const evaluation = this.evaluateCanonicalRetention(row as ArchiveWithRuleSnapshot);
            const expiry = evaluation.dates.tanggalKadaluarsa;
            if (!evaluation.verified || !evaluation.calculationEligible || !expiry) return [];
            if (expiry < todayIso || expiry > futureIso) return [];
            const displayDisposition = evaluation.effectiveDispositionCode
                || evaluation.normalizedRetention?.dispositionCode;
            return [{
                ...withoutRuleSnapshot(row as ArchiveWithRuleSnapshot),
                tanggalKadaluarsa: expiry,
                hasilAkhir: displayDisposition ? dispositionLabel(displayDisposition) : null,
                canonicalRetention: evaluation,
            }];
        }).sort((a, b) => String(a.tanggalKadaluarsa).localeCompare(String(b.tanggalKadaluarsa)));
    }

    async getLegalHolds(unitKerjaId: string, securityClassifications?: string[] | null) {
        return db
            .select(ARSIP_KOLOM_DAFTAR)
            .from(arsip)
            .where(and(
                eq(arsip.unitKerjaId, unitKerjaId),
                archiveSecurityCondition(securityClassifications),
                eq(arsip.legalHold, true),
            ))
            .orderBy(desc(arsip.legalHoldPlacedAt), desc(arsip.updatedAt))
            .limit(2000);
    }

    async placeLegalHold(
        id: string,
        unitKerjaId: string,
        reason: string,
        userId?: string,
        auditContext?: CriticalAuditContext,
    ) {
        if (reason.trim().length < 10) {
            throw new ValidationError('Alasan legal hold minimal 10 karakter.');
        }
        return db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(arsip)
            .where(and(eq(arsip.id, id), eq(arsip.unitKerjaId, unitKerjaId)))
            .limit(1)
            .for('update');

        if (!existing) throw new NotFoundError('Arsip');
        if (existing.legalHold) throw new ConflictError('Arsip sudah dalam status legal hold.');
        if (existing.disposalStatus === 'executed') {
            throw new ConflictError('Legal hold tidak dapat diterapkan setelah penyusutan selesai dieksekusi.');
        }

        const [updated] = await tx
            .update(arsip)
            .set({
                legalHold: true,
                legalHoldReason: reason.trim(),
                legalHoldPlacedAt: new Date(),
                legalHoldPlacedBy: userId || null,
                legalHoldReleasedAt: null,
                legalHoldReleasedBy: null,
                legalHoldReleaseReason: null,
                updatedAt: new Date(),
            })
            .where(and(
                eq(arsip.id, id),
                eq(arsip.unitKerjaId, unitKerjaId),
                eq(arsip.legalHold, false),
                or(
                    isNull(arsip.disposalStatus),
                    ne(arsip.disposalStatus, 'executed'),
                ),
            ))
            .returning();

        if (!updated) throw new ConflictError('Status legal hold berubah. Muat ulang data dan coba kembali.');
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'hold',
                entityType: 'arsip',
                entityId: id,
                changes: {
                    before: { legalHold: existing.legalHold },
                    after: {
                        legalHold: true,
                        reason: updated.legalHoldReason,
                        placedAt: updated.legalHoldPlacedAt,
                        unitKerjaId,
                    },
                    fields: ['legalHold', 'legalHoldReason', 'legalHoldPlacedAt', 'legalHoldPlacedBy'],
                },
            }, tx);
        }
        return { before: existing, after: updated };
        });
    }

    async releaseLegalHold(
        id: string,
        unitKerjaId: string,
        reason: string,
        userId?: string,
        auditContext?: CriticalAuditContext,
    ) {
        if (reason.trim().length < 10) {
            throw new ValidationError('Alasan pelepasan legal hold minimal 10 karakter.');
        }
        return db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(arsip)
            .where(and(eq(arsip.id, id), eq(arsip.unitKerjaId, unitKerjaId)))
            .limit(1)
            .for('update');

        if (!existing) throw new NotFoundError('Arsip');
        if (!existing.legalHold) throw new ConflictError('Arsip tidak sedang dalam status legal hold.');

        const [updated] = await tx
            .update(arsip)
            .set({
                legalHold: false,
                legalHoldReleasedAt: new Date(),
                legalHoldReleasedBy: userId || null,
                legalHoldReleaseReason: reason.trim(),
                updatedAt: new Date(),
            })
            .where(and(
                eq(arsip.id, id),
                eq(arsip.unitKerjaId, unitKerjaId),
                eq(arsip.legalHold, true),
            ))
            .returning();

        if (!updated) throw new ConflictError('Status legal hold berubah. Muat ulang data dan coba kembali.');
        if (auditContext) {
            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'release_hold',
                entityType: 'arsip',
                entityId: id,
                changes: {
                    before: {
                        legalHold: existing.legalHold,
                        reason: existing.legalHoldReason,
                    },
                    after: {
                        legalHold: false,
                        releaseReason: updated.legalHoldReleaseReason,
                        releasedAt: updated.legalHoldReleasedAt,
                        unitKerjaId,
                    },
                    fields: ['legalHold', 'legalHoldReleaseReason', 'legalHoldReleasedAt', 'legalHoldReleasedBy'],
                },
            }, tx);
        }
        return { before: existing, after: updated };
        });
    }

    async getStats(
        unitKerjaId: string | null,
        tahun?: number,
        securityClassifications?: string[] | null,
    ) {
        const conditions = [
            unitKerjaId ? eq(arsip.unitKerjaId, unitKerjaId) : undefined,
            archiveSecurityCondition(securityClassifications),
        ];
        if (tahun) {
            conditions.push(eq(arsip.tahun, tahun));
        }

        const stats = await db
            .select({
                total: sql<number>`count(*)::int`,
                arsipMasuk: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'masuk')::int`,
                arsipKeluar: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'keluar')::int`,
                arsipLainnya: sql<number>`count(*) filter (where ${arsip.jenisArsip} = 'lainnya')::int`,
            })
            .from(arsip)
            .where(and(...conditions));

        return stats[0];
    }

    calculateRetentionDates(
        retentionTriggerDate: string | null,
        normalizedOrLegacyText: StructuredRetentionRule | string | null,
        _legacyInactiveText?: string | null,
    ) {
        // String arguments are retained only for binary/source compatibility
        // with older callers. They deliberately fail closed instead of parsing.
        const normalized = normalizedOrLegacyText !== null
            && typeof normalizedOrLegacyText === 'object'
            ? normalizedOrLegacyText
            : null;
        return archiveRuleAssignmentService.calculateRetentionDates(
            retentionTriggerDate,
            normalized,
        );
    }

    getArchiveStatus(
        retentionTriggerDate: string | null,
        normalizedOrLegacyText: StructuredRetentionRule | string | null,
        legacyInactiveOrNow?: string | null | Date,
    ): ArchiveLifecycleStatus {
        const normalized = normalizedOrLegacyText !== null
            && typeof normalizedOrLegacyText === 'object'
            ? normalizedOrLegacyText
            : null;
        const now = legacyInactiveOrNow instanceof Date ? legacyInactiveOrNow : new Date();
        return archiveRuleAssignmentService.getArchiveStatus(
            retentionTriggerDate,
            normalized,
            now,
        );
    }

    // Get lifecycle notifications for all archives in unit
    async getLifecycleNotifications(
        unitKerjaId: string,
        securityClassifications?: string[] | null,
    ) {
        // Keep held/missing-trigger counts visible, but never mix them into actionable
        // lifecycle collections.
        const scope = and(
            eq(arsip.unitKerjaId, unitKerjaId),
            archiveSecurityCondition(securityClassifications),
        );
        // Held, unverified-rule and untriggered archives are only counted, in
        // the same precedence the loop below applies, so their snapshot and
        // evidence are never loaded; only the rest reach the canonical evaluator.
        const [hitungan] = await db
            .select({
                total: sql<number>`count(*)::int`,
                held: sql<number>`count(*) filter (where ${arsip.legalHold})::int`,
                unverifiedRules: sql<number>`count(*) filter (where not ${arsip.legalHold}
                    and ${arsip.ruleProvenanceStatus} is distinct from 'verified')::int`,
                missingTrigger: sql<number>`count(*) filter (where not ${arsip.legalHold}
                    and ${arsip.ruleProvenanceStatus} = 'verified'
                    and ${arsip.currentRetentionTriggerEventId} is null)::int`,
            })
            .from(arsip)
            .where(scope);
        const rows = await db
            .select(ARCHIVE_LIST_WITH_RULE_SNAPSHOT)
            .from(arsip)
            .leftJoin(arsipRuleSnapshots, and(
                eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                eq(arsipRuleSnapshots.arsipId, arsip.id),
            ))
            .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
            .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
            .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
            .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
            .where(and(
                scope,
                eq(arsip.legalHold, false),
                eq(arsip.ruleProvenanceStatus, 'verified'),
                isNotNull(arsip.currentRetentionTriggerEventId),
            ));

        const notifications = {
            willBeInactive: [] as ArsipDaftar[],      // Akan memasuki masa inaktif
            alreadyInactive: [] as ArsipDaftar[],     // Sudah inaktif
            willExpire: [] as ArsipDaftar[],          // Akan kadaluarsa (30 hari)
            expired: [] as ArsipDaftar[],             // Sudah kadaluarsa, perlu action
        };
        let held = hitungan?.held ?? 0;
        let missingTrigger = hitungan?.missingTrigger ?? 0;
        let unverifiedRules = hitungan?.unverifiedRules ?? 0;
        let manualReview = 0;

        for (const row of rows as ArchiveWithRuleSnapshot[]) {
            const arch = withoutRuleSnapshot(row);
            // The query already left these out; kept as a fail-closed invariant.
            if (arch.legalHold) {
                held += 1;
                continue;
            }
            if (arch.ruleProvenanceStatus !== 'verified') {
                unverifiedRules += 1;
                continue;
            }
            if (!row.currentRetentionTriggerEventId) {
                missingTrigger += 1;
                continue;
            }

            const evaluation = this.evaluateCanonicalRetention(row);
            if (!evaluation.verified) {
                unverifiedRules += 1;
                continue;
            }
            if (!evaluation.calculationEligible) {
                manualReview += 1;
                continue;
            }
            const status = evaluation.status;
            const canonicalArchive = {
                ...arch,
                tanggalKadaluarsa: evaluation.dates.tanggalKadaluarsa,
                hasilAkhir: dispositionLabel(
                    evaluation.effectiveDispositionCode
                    || evaluation.normalizedRetention?.dispositionCode,
                ),
                canonicalRetention: evaluation,
            };

            switch (status) {
                case 'akan_inaktif':
                    notifications.willBeInactive.push(canonicalArchive);
                    break;
                case 'inaktif':
                    notifications.alreadyInactive.push(canonicalArchive);
                    break;
                case 'akan_kadaluarsa':
                    notifications.willExpire.push(canonicalArchive);
                    break;
                case 'kadaluarsa':
                    notifications.expired.push(canonicalArchive);
                    break;
            }
        }

        return {
            ...notifications,
            summary: {
                willBeInactive: notifications.willBeInactive.length,
                alreadyInactive: notifications.alreadyInactive.length,
                willExpire: notifications.willExpire.length,
                expired: notifications.expired.length,
                held,
                missingTrigger,
                unverifiedRules,
                manualReview,
                total: hitungan?.total ?? 0,
            }
        };
    }

    // Get disposal candidates grouped by hasilAkhir
    async getDisposalCandidates(unitKerjaId: string, filters?: {
        hasilAkhir?: 'Musnah' | 'Permanen' | 'Dinilai Kembali';
        status?: 'kadaluarsa' | 'akan_kadaluarsa' | 'inaktif';
        page?: number;
        limit?: number;
        /** null means all classes (super_admin); [] fails closed. */
        securityClassifications?: string[] | null;
    }) {
        const {
            hasilAkhir,
            status,
            page = 1,
            limit = 20,
            securityClassifications,
        } = filters || {};
        const offset = (page - 1) * limit;

        const conditions = [
            eq(arsip.unitKerjaId, unitKerjaId),
            eq(arsip.disposalStatus, 'active'),
            eq(arsip.legalHold, false),
            eq(arsip.ruleProvenanceStatus, 'verified'),
            isNotNull(arsip.currentRetentionTriggerEventId),
            archiveSecurityCondition(securityClassifications),
        ];
        const rows = await db
            .select(ARCHIVE_LIST_WITH_RULE_SNAPSHOT)
            .from(arsip)
            .leftJoin(arsipRuleSnapshots, and(
                eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                eq(arsipRuleSnapshots.arsipId, arsip.id),
            ))
            .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
            .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
            .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
            .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
            .where(and(...conditions))
            .orderBy(arsip.tanggalKadaluarsa);

        // Recalculate only from the verified current snapshot. Legacy text and
        // stale cached expiry/outcome fields are never authoritative here.
        const evaluatedArchives = (rows as ArchiveWithRuleSnapshot[]).flatMap(row => {
            const arch = withoutRuleSnapshot(row);
            if (arch.legalHold) return [];
            const evaluation = this.evaluateCanonicalRetention(row);
            if (!evaluation.verified
                || (!evaluation.calculationEligible
                    && evaluation.effectiveDecisionSource !== 'appraisal')) return [];
            const dispositionCode = evaluation.effectiveDispositionCode
                || evaluation.normalizedRetention?.dispositionCode;
            const canonicalOutcome = dispositionLabel(dispositionCode);
            if (hasilAkhir && canonicalOutcome !== hasilAkhir) return [];
            return [{
                ...arch,
                hasilAkhir: canonicalOutcome,
                canonicalDispositionCode: dispositionCode,
                canonicalDecisionSource: evaluation.effectiveDecisionSource,
                canonicalAppraisalDecisionId: evaluation.effectiveAppraisalDecisionId,
                dispositionEligible: evaluation.dispositionEligible,
                dispositionBlockReason: evaluation.dispositionBlockReason,
                retentionStatus: evaluation.status,
                tanggalKadaluarsa: evaluation.dates.tanggalKadaluarsa,
            }];
        });

        // Filter by lifecycle status
        let filteredArchives = evaluatedArchives;
        if (status) {
            filteredArchives = evaluatedArchives.filter(arch => arch.retentionStatus === status);
        } else {
            filteredArchives = evaluatedArchives.filter(arch =>
                arch.retentionStatus === 'kadaluarsa' || arch.retentionStatus === 'akan_kadaluarsa',
            );
        }

        const grouped = {
            musnah: filteredArchives.filter(a => a.canonicalDispositionCode === 'musnah'),
            permanen: filteredArchives.filter(a => a.canonicalDispositionCode === 'permanen'),
            dinilaiKembali: filteredArchives.filter(a =>
                a.canonicalDispositionCode === 'manual_review'
                || a.canonicalDispositionCode === 'dinilai_kembali',
            ),
            belumDitentukan: filteredArchives.filter(a => !a.hasilAkhir),
        };

        const paginatedData = filteredArchives.slice(offset, offset + limit);

        return {
            data: paginatedData,
            grouped,
            pagination: { page, limit, total: filteredArchives.length, totalPages: Math.ceil(filteredArchives.length / limit) },
            summary: {
                totalMusnah: grouped.musnah.length,
                totalPermanen: grouped.permanen.length,
                totalDinilaiKembali: grouped.dinilaiKembali.length,
                totalBelumDitentukan: grouped.belumDitentukan.length,
            }
        };
    }

    // Get monthly retention summary for dashboard
    async getRetentionSummary(
        unitKerjaId: string,
        securityClassifications?: string[] | null,
    ) {
        const lifecycle = await this.getLifecycleNotifications(
            unitKerjaId,
            securityClassifications,
        );

        const expiredByHasilAkhir = {
            musnah: lifecycle.expired.filter(a => a.hasilAkhir === 'Musnah').length,
            permanen: lifecycle.expired.filter(a => a.hasilAkhir === 'Permanen').length,
            dinilaiKembali: lifecycle.expired.filter(a => a.hasilAkhir === 'Dinilai Kembali').length,
            belumDitentukan: lifecycle.expired.filter(a => !a.hasilAkhir).length,
        };

        const currentMonth = new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

        return {
            bulan: currentMonth,
            summary: lifecycle.summary,
            expiredByHasilAkhir,
            message: lifecycle.summary.expired > 0
                ? `Bulan ini ada ${lifecycle.summary.expired} berkas yang sudah habis masa retensinya dan perlu ditindaklanjuti.`
                : 'Tidak ada arsip yang kadaluarsa bulan ini.',
            alertLevel: lifecycle.summary.expired > 50 ? 'high' : lifecycle.summary.expired > 20 ? 'medium' : lifecycle.summary.expired > 0 ? 'low' : 'none',
        };
    }

    // Generate disposal report data
    async generateDisposalReportData(
        unitKerjaId: string,
        archiveIds?: string[],
        securityClassifications?: string[] | null,
    ) {
        const requestedIds = archiveIds && archiveIds.length > 0
            ? [...new Set(archiveIds)]
            : undefined;
        const rows = await db
            .select(ARCHIVE_LIST_WITH_RULE_SNAPSHOT)
            .from(arsip)
            .leftJoin(arsipRuleSnapshots, and(
                eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId),
                eq(arsipRuleSnapshots.arsipId, arsip.id),
            ))
            .leftJoin(retentionTriggerEvents, CURRENT_RETENTION_TRIGGER_JOIN)
            .leftJoin(retentionTriggerVerifications, CURRENT_RETENTION_VERIFICATION_JOIN)
            .leftJoin(jraAppraisalDecisions, CURRENT_APPRAISAL_DECISION_JOIN)
            .leftJoin(jraAppraisalCases, CURRENT_APPRAISAL_CASE_JOIN)
            .where(and(
                eq(arsip.unitKerjaId, unitKerjaId),
                archiveSecurityCondition(securityClassifications),
                requestedIds ? inArray(arsip.id, requestedIds) : eq(arsip.legalHold, false),
                requestedIds ? undefined : eq(arsip.ruleProvenanceStatus, 'verified'),
                requestedIds ? undefined : eq(arsip.disposalStatus, 'active'),
                requestedIds ? undefined : isNotNull(arsip.currentRetentionTriggerEventId),
            ));

        const wanted = requestedIds ? new Set(requestedIds) : null;
        const selectedArchives = wanted
            ? (rows as ArchiveWithRuleSnapshot[]).filter(a => wanted.has(a.id))
            : rows as ArchiveWithRuleSnapshot[];

        if (requestedIds) {
            const foundIds = new Set(selectedArchives.map(a => a.id));
            const missingIds = requestedIds.filter(id => !foundIds.has(id));
            if (missingIds.length > 0) {
                throw new ValidationError('Sebagian arsip tidak ditemukan pada unit kerja yang dipilih.');
            }
        }

        const archives = selectedArchives.flatMap(row => {
            if (row.legalHold || row.ruleProvenanceStatus !== 'verified'
                || row.disposalStatus !== 'active') return [];
            const evaluation = this.evaluateCanonicalRetention(row);
            if (!evaluation.verified
                || !evaluation.dispositionEligible
                || evaluation.effectiveDispositionCode !== 'musnah') return [];
            return [{
                ...withoutRuleSnapshot(row),
                hasilAkhir: 'Musnah' as const,
                tanggalKadaluarsa: evaluation.dates.tanggalKadaluarsa,
            }];
        });
        if (requestedIds && archives.length !== selectedArchives.length) {
            throw new ValidationError(
                'Berita acara hanya dapat dibuat untuk arsip Musnah yang retensinya telah berakhir, memiliki pemicu, tidak di-hold, dan belum masuk proses penyusutan.',
            );
        }

        const [unit] = await db
            .select({ name: unitKerja.name })
            .from(unitKerja)
            .where(eq(unitKerja.id, unitKerjaId))
            .limit(1);

        // Keluaran ini draf: tidak disimpan maupun diaudit, jadi tidak boleh
        // membawa nomor berita acara. Nomor diisi manual pada naskah resmi.
        return {
            draf: true as const,
            reportNumber: null,
            // Tanggal naskah mengikuti WIB, bukan zona waktu server (UTC).
            tanggal: jakartaTanggalPanjang(),
            unitKerjaId,
            unitKerja: unit?.name || unitKerjaId,
            totalBerkas: archives.length,
            daftarArsip: archives.map((arch, index) => ({
                no: index + 1,
                nomorBerkas: arch.nomorBerkas || '-',
                kodeKlasifikasi: arch.kodeKlasifikasi || '-',
                uraian: arch.uraianBerkas || arch.uraianItem || '-',
                kurunWaktu: arch.kurunWaktu || '-',
                jumlah: arch.jumlah || 1,
                tingkatPerkembangan: arch.tingkatPerkembangan || '-',
                jraKode: arch.jraKode || '-',
                retensiAktif: arch.retensiAktif || '-',
                retensiInaktif: arch.retensiInaktif || '-',
                retentionTriggerType: arch.retentionTriggerType || '-',
                retentionTriggerLabel: arch.retentionTriggerLabel || '-',
                retentionTriggerDate: arch.retentionTriggerDate || '-',
                retentionTriggerEvidence: arch.retentionTriggerEvidence || '-',
                jraVersion: arch.jraVersion || '-',
                jraReference: arch.jraReference || '-',
                hasilAkhir: arch.hasilAkhir || '-',
                keterangan: arch.keterangan || '-',
            })),
        };
    }
}

export const arsipService = new ArsipService();


