import { db } from '../config/database';
import { suratMasuk } from '../db/schema/surat-masuk';
import { notificationReads } from '../db/schema/notification-reads';
import {
    arsip,
    jraAppraisalCases,
    permanentTransferCancellationRequests,
    permanentTransferEvents,
    permanentTransferManifestItems,
    permanentTransferManifests,
    penyusutanArsip,
    retentionTriggerEvents,
    retentionTriggerVerifications,
    suratDistributions,
    userPreferences,
    archiveLending,
    storageLocations,
} from '../db/schema';
import { archiveLendingService } from './archive-lending.service.js';
import { eq, and, desc, inArray, or, sql, type SQL, isNull, ne } from 'drizzle-orm';
import { arsipService } from './arsip.service';
import { ValidationError } from '../utils/errors.js';
import {
    isValidNotificationId,
    MAX_NOTIFICATION_READ_IDS,
} from '../utils/notification-id.js';
import { klasifikasiInSql, normalizeSecurityClassification } from './access/visibility-spec';
import { LABEL_DIKECUALIKAN, readRefKey, recordAccessService, type RecordUser } from './rangkaian/deps.js';
import { jakartaDate } from '../utils/jakarta-date.js';
import { invalidateNotificationCache, notificationCache } from '../utils/memory-cache.js';

type SecurityClassScope = string[] | null | undefined;
const ADMIN_NOTIFICATION_ROLES = new Set(['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen']);
const RETENTION_NOTIFICATION_ROLES = new Set([...ADMIN_NOTIFICATION_ROLES, 'auditor']);

// Sifat hasil impor tersimpan seperti di sumber ('Sangat Segera', 'Amat Segera/Kilat'),
// jadi dibaca dengan kunci yang sama dengan sifatKunciSql (trim, lower, `[\s-]+` -> '_').
const URGENSI_SURAT_MASUK = new Map<string, { type: 'urgent' | 'warning'; label: string }>([
    ['sangat_segera', { type: 'urgent', label: 'Sangat Segera' }],
    ['segera', { type: 'warning', label: 'Segera' }],
    ['kilat', { type: 'urgent', label: 'Kilat' }],
    ['amat_segera', { type: 'urgent', label: 'Amat Segera' }],
    ['amat_segera/kilat', { type: 'urgent', label: 'Amat Segera/Kilat' }],
    ['amat_segera_/_kilat', { type: 'urgent', label: 'Amat Segera/Kilat' }],
]);
const LABEL_KELAS_SURAT_MASUK = new Map([
    ['terbatas', 'Terbatas'],
    ['rahasia', 'Rahasia'],
    ['sangat_rahasia', 'Sangat Rahasia'],
]);

/** Urgensi dan label sifat untuk notifikasi surat masuk yang belum diproses. */
export function sifatNotifikasiSuratMasuk(sifatSurat: string | null | undefined): {
    urgensi: 'urgent' | 'warning' | null;
    label: string;
} {
    const kunci = (sifatSurat ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const urgensi = URGENSI_SURAT_MASUK.get(kunci);
    if (urgensi) return { urgensi: urgensi.type, label: urgensi.label };
    return {
        urgensi: null,
        label: LABEL_KELAS_SURAT_MASUK.get(normalizeSecurityClassification(sifatSurat)) ?? 'Biasa',
    };
}

function incomingSecurityCondition(classes: SecurityClassScope) {
    return klasifikasiInSql(suratMasuk.sifatSurat, classes);
}

function archiveSecurityCondition(classes: SecurityClassScope) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    return inArray(
        sql<string>`lower(replace(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'), '-', '_'))`,
        classes,
    );
}

function batchSecurityCondition(classes: SecurityClassScope) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    const allowed = sql.join(classes.map(value => sql`${value}`), sql`, `);
    return sql`NOT EXISTS (
        SELECT 1
        FROM penyusutan_items notification_item
        INNER JOIN arsip notification_archive ON notification_archive.id = notification_item.arsip_id
        WHERE notification_item.penyusutan_id = ${penyusutanArsip.id}
          AND lower(replace(coalesce(notification_archive.klasifikasi_keamanan, 'biasa'), '-', '_'))
              NOT IN (${allowed})
    )`;
}

function manifestSecurityCondition(classes: SecurityClassScope) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    const allowed = sql.join(classes.map(value => sql`${value}`), sql`, `);
    return sql`NOT EXISTS (
        SELECT 1
        FROM permanent_transfer_manifest_items notification_item
        INNER JOIN arsip notification_archive ON notification_archive.id = notification_item.arsip_id
        WHERE notification_item.manifest_id = ${permanentTransferManifests.id}
          AND lower(replace(coalesce(notification_archive.klasifikasi_keamanan, 'biasa'), '-', '_'))
              NOT IN (${allowed})
    )`;
}

function ageUrgency(
    createdAt: Date | string,
    now = new Date(),
    warningAfterDays = 2,
    urgentAfterDays = 7,
): { type: 'urgent' | 'warning' | 'info'; ageDays: number } {
    const ageDays = Math.max(0, Math.floor(
        (now.getTime() - new Date(createdAt).getTime()) / 86_400_000,
    ));
    return {
        type: ageDays >= urgentAfterDays ? 'urgent' : ageDays >= warningAfterDays ? 'warning' : 'info',
        ageDays,
    };
}

function statefulId(
    category: Notification['category'],
    referenceId: string,
    state: string,
    type: Notification['type'],
): string {
    return `${category}:${referenceId}:${state}:${type}`;
}

function excerpt(value: string | null | undefined, length = 70): string {
    const text = value?.trim() || '-';
    return text.length > length ? `${text.slice(0, length)}...` : text;
}

const DEADLINE_WINDOW_DAYS = 2;

/** Spec §5: distribusi dengan batas_waktu ≤ 2 hari (atau terlewati) selalu mendesak. Tanggal dibanding pada kalender Jakarta. */
export function deadlineUrgency(
    batasWaktu: string | null | undefined,
    today: string = jakartaDate(),
): { type: 'urgent'; sisaHari: number } | null {
    if (!batasWaktu) return null;
    const sisaHari = Math.round(
        (Date.parse(`${batasWaktu}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
    );
    if (!Number.isFinite(sisaHari) || sisaHari > DEADLINE_WINDOW_DAYS) return null;
    return { type: 'urgent', sisaHari };
}

export function deadlineTitle(sisaHari: number): string {
    if (sisaHari < 0) return `Disposisi lewat batas waktu ${Math.abs(sisaHari)} hari`;
    if (sisaHari === 0) return 'Batas waktu disposisi hari ini';
    return `Batas waktu disposisi ${sisaHari} hari lagi`;
}

/**
 * Spec §5/§8: surat induk rangkaian data lama yang tertutup tidak masuk daftar kerja/notifikasi.
 * Register hasil impor (penanda diimpor_at, 0055) yang belum menjadi anggota rangkaian mana pun
 * juga data lama, sama dengan aturan Perlu Dilengkapi (dataLamaSurat). Begitu surat impor
 * didisposisikan atau ditindaklanjuti, ia menjadi anggota rangkaian dan kembali dinotifikasi.
 */
export function notDataLamaIncomingCondition(): SQL {
    return sql`(NOT EXISTS (
        SELECT 1 FROM rangkaian_anggota notif_ra
        JOIN rangkaian_surat notif_rs ON notif_rs.id = notif_ra.rangkaian_id
        WHERE notif_ra.surat_masuk_id = ${suratMasuk.id}
          AND notif_rs.asal = 'data_lama'
          AND notif_rs.status <> 'aktif'
    ) AND (${suratMasuk.diimporAt} IS NULL OR EXISTS (
        SELECT 1 FROM rangkaian_anggota notif_rb WHERE notif_rb.surat_masuk_id = ${suratMasuk.id}
    )))`;
}

export interface Notification {
    id: string;
    type: 'urgent' | 'warning' | 'info';
    category:
        | 'surat-masuk'
        | 'arsip-retensi'
        | 'distribusi'
        | 'verifikasi-retensi'
        | 'appraisal'
        | 'penyusutan'
        | 'penyerahan-permanen'
        | 'peminjaman';
    title: string;
    message: string;
    daysLeft?: number;
    daysMetric?: 'age' | 'deadline';
    referenceId: string;
    createdAt: Date;
    isRead?: boolean;
    state: string;
}

export interface NotificationCounts {
    total: number;
    urgent: number;
    warning: number;
    info: number;
    suratMasuk: number;
    arsipRetensi: number;
    distribusi: number;
    verifikasiRetensi: number;
    appraisal: number;
    penyusutan: number;
    penyerahanPermanen: number;
    peminjaman: number;
}

export interface NotificationReadContext {
    unitKerjaId: string;
    userId: string;
    securityClassifications?: string[] | null;
    userRole?: string;
    /** Pengguna pemanggil; bila ada, notifikasi disposisi disamarkan per checkMany (§4.8). */
    user?: RecordUser;
}

/** Pinjaman yang jatuh tempo dalam sekian hari kalender ke depan ikut diingatkan. */
export const LENDING_DUE_SOON_DAYS = 2;
const SEMUA_KELAS = ['biasa', 'terbatas', 'rahasia', 'sangat_rahasia'];

function tambahHariKalender(tanggal: string, hari: number): string {
    const waktu = new Date(`${tanggal}T00:00:00.000Z`);
    waktu.setUTCDate(waktu.getUTCDate() + hari);
    return waktu.toISOString().slice(0, 10);
}

function selisihHariKalender(dari: string, sampai: string): number {
    return Math.round((Date.parse(`${sampai}T00:00:00.000Z`) - Date.parse(`${dari}T00:00:00.000Z`)) / 86_400_000);
}

export class NotificationService {
    /**
     * Get surat masuk yang belum diproses (belum diarsipkan dan belum dibalas)
     * Surat dianggap "sudah diproses" jika sudah diarsipkan ATAU sudah dibalas
     */
    async getPendingSuratMasuk(
        unitKerjaId: string,
        userId: string,
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        // Surat masuk yang belum diproses = belum diarsipkan DAN status bukan sudah_dibalas
        const pendingSurat = await db
            .select({
                id: suratMasuk.id,
                nomorSurat: suratMasuk.nomorSurat,
                perihal: suratMasuk.perihal,
                dari: suratMasuk.dari,
                sifatSurat: suratMasuk.sifatSurat,
                tanggalSurat: suratMasuk.tanggalSurat,
                status: suratMasuk.status,
                createdAt: suratMasuk.createdAt,
            })
            .from(suratMasuk)
            .where(and(
                eq(suratMasuk.unitKerjaId, unitKerjaId),
                sql`${suratMasuk.isArchived} IS NOT TRUE`,
                // Baris lama bisa ber-is_deleted NULL; hanya TRUE yang berarti terhapus.
                sql`${suratMasuk.isDeleted} IS NOT TRUE`,
                sql`coalesce(${suratMasuk.status}, 'belum_dibalas') <> 'sudah_dibalas'`,
                incomingSecurityCondition(securityClassifications),
                notDataLamaIncomingCondition(),
            ))
            .orderBy(desc(suratMasuk.createdAt))
            .limit(50);

        // Filter defensif tambahan untuk test double statis
        const unprocessedSurat = pendingSurat.filter(s => s.status !== 'sudah_dibalas');

        const todayWib = jakartaDate();

        const notifications = unprocessedSurat.map(surat => {
            // Calculate days since received on Jakarta WIB calendar
            const rawDate = (surat.tanggalSurat ?? surat.createdAt) as Date | string | undefined;
            let refDate = todayWib;
            if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
                refDate = rawDate;
            } else if (rawDate) {
                const parsed = rawDate instanceof Date ? rawDate : new Date(rawDate);
                if (!Number.isNaN(parsed.getTime())) refDate = jakartaDate(parsed);
            }
            const daysSince = Math.max(0, selisihHariKalender(refDate, todayWib));

            // Determine priority based on sifat surat and age
            const { urgensi, label: sifatLabel } = sifatNotifikasiSuratMasuk(surat.sifatSurat);
            let type: 'urgent' | 'warning' | 'info' = 'info';
            if (urgensi === 'urgent' || daysSince > 7) {
                type = 'urgent';
            } else if (urgensi === 'warning' || daysSince > 3) {
                type = 'warning';
            }

            return {
                id: statefulId('surat-masuk', surat.id, surat.status || 'pending', type),
                type,
                category: 'surat-masuk' as const,
                title: `Surat ${sifatLabel} belum diproses`,
                message: `${surat.nomorSurat || 'Surat'} dari ${surat.dari || 'pengirim tidak diketahui'} - ${(surat.perihal || '').substring(0, 50)}${(surat.perihal || '').length > 50 ? '...' : ''}`,
                daysLeft: daysSince,
                referenceId: surat.id,
                createdAt: surat.createdAt,
                isRead: false,
                state: surat.status || 'pending',
            };
        });

        return this.withoutRead(userId, notifications, knownReadIds);
    }

    /**
     * Get arsip yang akan kadaluarsa dalam N hari (jadwal retensi)
     */
    async getExpiringArchives(
        unitKerjaId: string,
        userId: string,
        daysAhead: number = 90,
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        const currentDate = new Date();
        // Reuse the canonical, hash-verified snapshot evaluator. Cached expiry
        // and outcome columns are display caches and must never trigger alerts.
        const expiringArchives = (await arsipService.getExpiring(
            unitKerjaId,
            daysAhead,
            securityClassifications,
        )).slice(0, 50);

        // getExpiring exposes canonical compatibility fields sourced from the
        // verified event/evaluator. Keep this final defensive filter so a
        // malformed adapter or stale test double cannot emit a notification.
        const notifications = expiringArchives
            .filter(arc => !arc.legalHold && arc.retentionTriggerDate && arc.tanggalKadaluarsa)
            .map(arc => {
                const tanggalKadaluarsa = new Date(arc.tanggalKadaluarsa as string);
                const daysLeft = Math.ceil((tanggalKadaluarsa.getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24));

                // Determine priority based on days left - tiered urgency
                let type: 'urgent' | 'warning' | 'info' = 'info';
                let label = 'akan kadaluarsa';
                if (daysLeft <= 7) {
                    type = 'urgent';
                    label = 'segera kadaluarsa';
                } else if (daysLeft <= 30) {
                    type = 'warning';
                    label = 'mendekati kadaluarsa';
                }

                const hasilLabel = arc.hasilAkhir ? ` (${arc.hasilAkhir})` : '';

                return {
                    id: statefulId(
                        'arsip-retensi',
                        arc.id,
                        `${arc.tanggalKadaluarsa}:${arc.hasilAkhir || 'pending'}`,
                        type,
                    ),
                    type,
                    category: 'arsip-retensi' as const,
                    title: `Arsip ${label}${hasilLabel}`,
                    message: `${arc.nomorBerkas || arc.kodeKlasifikasi || 'Arsip'} - ${(arc.uraianBerkas || '').substring(0, 50)}${(arc.uraianBerkas || '').length > 50 ? '...' : ''}`,
                    daysLeft,
                    referenceId: arc.id,
                    createdAt: arc.createdAt,
                    isRead: false,
                    state: arc.hasilAkhir || 'retention_due',
                };
            });

        return this.withoutRead(userId, notifications, knownReadIds);
    }

    /**
     * Read state for the given candidate IDs only (unique index on
     * (user_id, notification_id)), so a poll never loads the user's whole
     * read history.
     */
    private async getReadIds(userId: string, candidateIds: string[]): Promise<Set<string>> {
        const ids = [...new Set(candidateIds)];
        if (ids.length === 0) return new Set();
        const rows = await db
            .select({ notificationId: notificationReads.notificationId })
            .from(notificationReads)
            .where(and(
                eq(notificationReads.userId, userId),
                inArray(notificationReads.notificationId, ids),
            ));
        return new Set(rows.map(row => row.notificationId));
    }

    /** Drops notifications the user has read; `knownReadIds` replaces the lookup. */
    private async withoutRead(
        userId: string,
        notifications: Notification[],
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        const readIds = knownReadIds ?? await this.getReadIds(userId, notifications.map(item => item.id));
        return notifications.filter(item => !readIds.has(item.id));
    }

    /**
     * Notifikasi disposisi terbuka unit target. Dengan `user`, kebijakan
     * penyamaran sama dengan DistributionService.findInbox (§4.8): semua baris
     * target tampil, baris yang tidak boleh dibaca hanya bermuatan
     * 'Dikecualikan' (tanpa nomor, perihal, atau instruksi). Tanpa `user`
     * (pemanggil lama) baris disaring per kelas role.
     */
    async getDistributionNotifications(
        unitKerjaId: string,
        userId: string,
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
        userRole = 'user',
        user?: RecordUser,
    ): Promise<Notification[]> {
        if (!ADMIN_NOTIFICATION_ROLES.has(userRole)) return [];
        const rows = await db.select({
            id: suratDistributions.id,
            suratMasukId: suratDistributions.suratMasukId,
            status: suratDistributions.status,
            instruction: suratDistributions.instruction,
            sentAt: suratDistributions.sentAt,
            updatedAt: suratDistributions.updatedAt,
            batasWaktu: suratDistributions.batasWaktu,
            nomorSurat: suratMasuk.nomorSurat,
            perihal: suratMasuk.perihal,
        })
            .from(suratDistributions)
            .innerJoin(suratMasuk, eq(suratDistributions.suratMasukId, suratMasuk.id))
            .where(and(
                eq(suratDistributions.targetUnitId, unitKerjaId),
                inArray(suratDistributions.status, ['sent', 'received']),
                sql`${suratMasuk.isDeleted} IS NOT TRUE`,
                // Kebijakan penyamaran sama dengan DistributionService.findInbox (§4.8).
                user ? undefined : klasifikasiInSql(suratMasuk.sifatSurat, securityClassifications),
            ))
            .orderBy(desc(suratDistributions.updatedAt))
            .limit(50);
        const akses = user && rows.length > 0
            ? await recordAccessService.checkMany(user, rows.map(row => ({ type: 'surat_masuk' as const, id: row.suratMasukId })))
            : null;
        const bolehDibaca = (suratMasukId: string) => akses === null
            || akses.get(readRefKey({ type: 'surat_masuk', id: suratMasukId }))?.allowed === true;

        return this.withoutRead(userId, rows.map(row => {
            const urgency = ageUrgency(row.updatedAt || row.sentAt, new Date(), 1, 3);
            const deadline = deadlineUrgency(row.batasWaktu);
            const type = deadline ? deadline.type : urgency.type;
            const state = row.status === 'sent' ? 'awaiting_receipt' : 'awaiting_processing';
            const notification: Notification = {
                id: statefulId('distribusi', row.id, state, type),
                type,
                category: 'distribusi',
                title: deadline
                    ? deadlineTitle(deadline.sisaHari)
                    : row.status === 'sent'
                        ? 'Distribusi menunggu penerimaan'
                        : 'Distribusi menunggu tindak lanjut',
                message: bolehDibaca(row.suratMasukId)
                    ? `${row.nomorSurat || 'Surat'} - ${excerpt(row.instruction || row.perihal)}`
                    : LABEL_DIKECUALIKAN,
                daysLeft: deadline ? deadline.sisaHari : urgency.ageDays,
                daysMetric: deadline ? 'deadline' : 'age',
                referenceId: row.id,
                createdAt: row.updatedAt || row.sentAt,
                isRead: false,
                state,
            };
            return notification;
        }), knownReadIds);
    }

    async getRetentionVerificationNotifications(
        unitKerjaId: string,
        userId: string,
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
        userRole = 'user',
    ): Promise<Notification[]> {
        if (!RETENTION_NOTIFICATION_ROLES.has(userRole)) return [];
        const rows = await db.select({
            id: retentionTriggerEvents.id,
            archiveId: retentionTriggerEvents.arsipId,
            revision: retentionTriggerEvents.revision,
            label: retentionTriggerEvents.label,
            actorId: retentionTriggerEvents.actorId,
            createdAt: retentionTriggerEvents.createdAt,
            nomorBerkas: arsip.nomorBerkas,
            uraianBerkas: arsip.uraianBerkas,
        })
            .from(retentionTriggerEvents)
            .innerJoin(arsip, eq(retentionTriggerEvents.arsipId, arsip.id))
            .leftJoin(
                retentionTriggerVerifications,
                eq(retentionTriggerEvents.id, retentionTriggerVerifications.eventId),
            )
            .where(and(
                eq(arsip.unitKerjaId, unitKerjaId),
                isNull(retentionTriggerVerifications.id),
                ne(retentionTriggerEvents.actorId, userId),
                archiveSecurityCondition(securityClassifications),
            ))
            .orderBy(desc(retentionTriggerEvents.createdAt))
            .limit(50);

        return this.withoutRead(userId, rows.map(row => {
            const urgency = ageUrgency(row.createdAt, new Date(), 2, 7);
            const state = `revision_${row.revision}_pending`;
            const notification: Notification = {
                id: statefulId('verifikasi-retensi', row.id, state, urgency.type),
                type: urgency.type,
                category: 'verifikasi-retensi',
                title: 'Pemicu retensi perlu diverifikasi',
                message: `${row.nomorBerkas || 'Arsip'} - ${excerpt(row.label || row.uraianBerkas)}`,
                daysLeft: urgency.ageDays,
                referenceId: row.archiveId,
                createdAt: row.createdAt,
                isRead: false,
                state,
            };
            return notification;
        }), knownReadIds);
    }

    async getAppraisalNotifications(
        unitKerjaId: string,
        userId: string,
        userRole = 'user',
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        if (!RETENTION_NOTIFICATION_ROLES.has(userRole)) return [];
        const reviewer = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen', 'auditor']
            .includes(userRole);
        const actionable = reviewer
            ? or(
                and(eq(jraAppraisalCases.status, 'open'), eq(jraAppraisalCases.assessorId, userId)),
                and(eq(jraAppraisalCases.status, 'in_review'), ne(jraAppraisalCases.assessorId, userId)),
            )
            : and(
                eq(jraAppraisalCases.status, 'open'),
                eq(jraAppraisalCases.assessorId, userId),
            );
        const rows = await db.select({
            id: jraAppraisalCases.id,
            archiveId: jraAppraisalCases.arsipId,
            status: jraAppraisalCases.status,
            reason: jraAppraisalCases.reason,
            createdAt: jraAppraisalCases.createdAt,
            updatedAt: jraAppraisalCases.updatedAt,
            nomorBerkas: arsip.nomorBerkas,
        })
            .from(jraAppraisalCases)
            .innerJoin(arsip, eq(jraAppraisalCases.arsipId, arsip.id))
            .where(and(
                eq(arsip.unitKerjaId, unitKerjaId),
                actionable,
                archiveSecurityCondition(securityClassifications),
            ))
            .orderBy(desc(jraAppraisalCases.updatedAt))
            .limit(50);

        return this.withoutRead(userId, rows.map(row => {
            const urgency = ageUrgency(row.updatedAt || row.createdAt, new Date(), 3, 7);
            const state = row.status === 'open' ? 'prepare_submission' : 'review_required';
            const notification: Notification = {
                id: statefulId('appraisal', row.id, state, urgency.type),
                type: urgency.type,
                category: 'appraisal',
                title: row.status === 'open'
                    ? 'Appraisal perlu diajukan'
                    : 'Appraisal menunggu keputusan',
                message: `${row.nomorBerkas || 'Arsip'} - ${excerpt(row.reason)}`,
                daysLeft: urgency.ageDays,
                referenceId: row.id,
                createdAt: row.updatedAt || row.createdAt,
                isRead: false,
                state,
            };
            return notification;
        }), knownReadIds);
    }

    async getDispositionNotifications(
        unitKerjaId: string,
        userId: string,
        userRole = 'user',
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        const reviewer = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'].includes(userRole);
        if (!reviewer) return [];
        const statuses = userRole === 'super_admin'
            ? ['proposed', 'reviewed', 'approved']
            : ['proposed'];
        const rows = await db.select({
            id: penyusutanArsip.id,
            status: penyusutanArsip.status,
            jenisPenyusutan: penyusutanArsip.jenisPenyusutan,
            nomorBA: penyusutanArsip.nomorBA,
            totalBerkas: penyusutanArsip.totalBerkas,
            createdBy: penyusutanArsip.createdBy,
            proposedBy: penyusutanArsip.proposedBy,
            reviewedBy: penyusutanArsip.reviewedBy,
            approvedBy: penyusutanArsip.approvedBy,
            createdAt: penyusutanArsip.createdAt,
            updatedAt: penyusutanArsip.updatedAt,
        })
            .from(penyusutanArsip)
            .where(and(
                eq(penyusutanArsip.unitKerjaId, unitKerjaId),
                inArray(penyusutanArsip.status, statuses),
                batchSecurityCondition(securityClassifications),
            ))
            .orderBy(desc(penyusutanArsip.updatedAt))
            .limit(50);

        return this.withoutRead(userId, rows.filter(row => {
            const priorActors = [row.createdBy, row.proposedBy];
            if (row.status === 'reviewed') priorActors.push(row.reviewedBy);
            if (row.status === 'approved') priorActors.push(row.reviewedBy, row.approvedBy);
            return !priorActors.filter(Boolean).includes(userId);
        }).map(row => {
            const urgency = ageUrgency(row.updatedAt || row.createdAt, new Date(), 2, 5);
            const state = row.status === 'proposed'
                ? 'review_required'
                : row.status === 'reviewed' ? 'approval_required' : 'execution_required';
            const title = row.status === 'proposed'
                ? 'Usulan penyusutan perlu direview'
                : row.status === 'reviewed'
                    ? 'Penyusutan perlu disetujui'
                    : 'Penyusutan siap dieksekusi';
            const notification: Notification = {
                id: statefulId('penyusutan', row.id, state, urgency.type),
                type: urgency.type,
                category: 'penyusutan',
                title,
                message: `${row.nomorBA || row.jenisPenyusutan} - ${row.totalBerkas || 0} berkas`,
                daysLeft: urgency.ageDays,
                referenceId: row.id,
                createdAt: row.updatedAt || row.createdAt,
                isRead: false,
                state,
            };
            return notification;
        }), knownReadIds);
    }

    async getPermanentTransferNotifications(
        unitKerjaId: string,
        userId: string,
        userRole = 'user',
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        if (!['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'].includes(userRole)) return [];
        const rows = await db.select({
            id: permanentTransferManifests.id,
            manifestNumber: permanentTransferManifests.manifestNumber,
            destination: permanentTransferManifests.destination,
            createdAt: permanentTransferManifests.createdAt,
            hasHandover: sql<boolean>`EXISTS (
                SELECT 1 FROM permanent_transfer_events handover_event
                WHERE handover_event.manifest_id = ${permanentTransferManifests.id}
                  AND handover_event.event_type = 'handover'
            )`,
            hasAcknowledgement: sql<boolean>`EXISTS (
                SELECT 1 FROM permanent_transfer_events acknowledgement_event
                WHERE acknowledgement_event.manifest_id = ${permanentTransferManifests.id}
                  AND acknowledgement_event.event_type = 'acknowledgement'
            )`,
            pendingCancellationRequestedBy: sql<string | null>`(
                SELECT cancellation.requested_by::text
                FROM permanent_transfer_cancellation_requests cancellation
                WHERE cancellation.manifest_id = ${permanentTransferManifests.id}
                  AND cancellation.status = 'pending'
                ORDER BY cancellation.requested_at DESC
                LIMIT 1
            )`,
        })
            .from(permanentTransferManifests)
            .where(and(
                eq(permanentTransferManifests.unitKerjaId, unitKerjaId),
                manifestSecurityCondition(securityClassifications),
            ))
            .orderBy(desc(permanentTransferManifests.createdAt))
            .limit(50);

        return this.withoutRead(userId, rows.filter(row => !row.hasAcknowledgement).map(row => {
            const pendingCancellation = Boolean(row.pendingCancellationRequestedBy);
            if (pendingCancellation && row.pendingCancellationRequestedBy === userId) return null;
            const state = pendingCancellation
                ? 'cancellation_review_required'
                : row.hasHandover ? 'acknowledgement_required' : 'handover_required';
            const urgency = ageUrgency(row.createdAt, new Date(), 3, 7);
            const notification: Notification = {
                id: statefulId('penyerahan-permanen', row.id, state, urgency.type),
                type: urgency.type,
                category: 'penyerahan-permanen',
                title: pendingCancellation
                    ? 'Pembatalan penyerahan perlu direview'
                    : row.hasHandover
                        ? 'Penyerahan menunggu tanda terima'
                        : 'Manifest penyerahan siap diserahterimakan',
                message: `${row.manifestNumber} - ${excerpt(row.destination)}`,
                daysLeft: urgency.ageDays,
                referenceId: row.id,
                createdAt: row.createdAt,
                isRead: false,
                state,
            };
            return notification;
        }).filter((item): item is Notification => Boolean(item)), knownReadIds);
    }

    /**
     * Peminjaman arsip/boks yang belum kembali dan sudah lewat jatuh tempo
     * (mendesak) atau jatuh tempo dalam LENDING_DUE_SOON_DAYS hari (perhatian),
     * dengan kebijakan baca yang sama dengan daftar Peminjaman. ID memuat
     * tanggal jatuh tempo, sehingga perpanjangan memunculkan pengingat baru.
     */
    async getLendingNotifications(
        unitKerjaId: string,
        userId: string,
        userRole = 'user',
        securityClassifications?: string[] | null,
        knownReadIds?: Set<string>,
    ): Promise<Notification[]> {
        if (!ADMIN_NOTIFICATION_ROLES.has(userRole)) return [];
        const hariIni = jakartaDate();
        const batas = tambahHariKalender(hariIni, LENDING_DUE_SOON_DAYS);
        const rows = await db
            .select({
                id: archiveLending.id,
                lendingType: archiveLending.lendingType,
                borrowerName: archiveLending.borrowerName,
                dueDate: archiveLending.dueDate,
                createdAt: archiveLending.createdAt,
                nomorBerkas: arsip.nomorBerkas,
                uraianBerkas: arsip.uraianBerkas,
                kodeLokasi: storageLocations.code,
                namaLokasi: storageLocations.name,
            })
            .from(archiveLending)
            .leftJoin(arsip, and(eq(archiveLending.lendingType, 'arsip'), eq(archiveLending.arsipId, arsip.id)))
            .leftJoin(storageLocations, and(eq(archiveLending.lendingType, 'box'), eq(archiveLending.storageLocationId, storageLocations.id)))
            .where(archiveLendingService.readableWhere(
                unitKerjaId,
                securityClassifications ?? SEMUA_KELAS,
                inArray(archiveLending.status, ['borrowed', 'overdue']),
                sql`${archiveLending.dueDate} <= ${batas}`,
            ))
            .orderBy(archiveLending.dueDate)
            .limit(50);

        return this.withoutRead(userId, rows.map(row => {
            const sisaHari = selisihHariKalender(hariIni, row.dueDate);
            const terlambat = sisaHari < 0;
            const type: Notification['type'] = terlambat ? 'urgent' : 'warning';
            const objek = row.lendingType === 'box'
                ? `Boks ${row.kodeLokasi || row.namaLokasi || '-'}`
                : `${row.nomorBerkas || 'Arsip'} - ${excerpt(row.uraianBerkas, 50)}`;
            const notification: Notification = {
                id: statefulId('peminjaman', row.id, `jatuh_tempo_${row.dueDate}`, type),
                type,
                category: 'peminjaman',
                title: terlambat
                    ? `Peminjaman terlambat ${-sisaHari} hari`
                    : sisaHari === 0 ? 'Peminjaman jatuh tempo hari ini' : `Peminjaman jatuh tempo dalam ${sisaHari} hari`,
                message: `${objek} - dipinjam ${row.borrowerName || 'peminjam tidak diketahui'}`,
                daysLeft: sisaHari,
                referenceId: row.id,
                createdAt: row.createdAt,
                isRead: false,
                state: terlambat ? 'overdue' : 'due_soon',
            };
            return notification;
        }), knownReadIds);
    }

    /**
     * Get all notifications combined and sorted by priority
     * Returns separate category counts for tab-based UI
     */
    async getAllNotifications(
        unitKerjaId: string,
        userId: string,
        limit: number = 20,
        securityClassifications?: string[] | null,
        userRole = 'user',
        user?: RecordUser,
    ): Promise<{
        notifications: Notification[];
        counts: NotificationCounts;
    }> {
        const classesKey = securityClassifications === null
            ? '*'
            : (securityClassifications ?? []).slice().sort().join(',');
        const cacheKey = `${userId}:${unitKerjaId}:${userRole}:${classesKey}:${user?.unitKerjaId ?? ''}`;
        const full = await notificationCache.getOrLoad(cacheKey, async () => {
            const [preference] = await db.select({ notificationsEnabled: userPreferences.notificationsEnabled })
                .from(userPreferences)
                .where(eq(userPreferences.userId, userId))
                .limit(1);
            const emptyCounts: NotificationCounts = {
                total: 0, urgent: 0, warning: 0, info: 0,
                suratMasuk: 0, arsipRetensi: 0, distribusi: 0,
                verifikasiRetensi: 0, appraisal: 0, penyusutan: 0,
                penyerahanPermanen: 0, peminjaman: 0,
            };
            if (preference?.notificationsEnabled === false) {
                return { notifications: [] as Notification[], counts: emptyCounts };
            }

            // Producers receive an empty read set so they return every candidate;
            // read state is then looked up once, for the union of candidate IDs.
            const unfiltered = new Set<string>();
            const candidates = await Promise.all([
                this.getPendingSuratMasuk(unitKerjaId, userId, securityClassifications, unfiltered),
                this.getExpiringArchives(unitKerjaId, userId, 90, securityClassifications, unfiltered),
                this.getDistributionNotifications(
                    unitKerjaId, userId, securityClassifications, unfiltered, userRole, user,
                ),
                this.getRetentionVerificationNotifications(
                    unitKerjaId, userId, securityClassifications, unfiltered, userRole,
                ),
                this.getAppraisalNotifications(
                    unitKerjaId, userId, userRole, securityClassifications, unfiltered,
                ),
                this.getDispositionNotifications(
                    unitKerjaId, userId, userRole, securityClassifications, unfiltered,
                ),
                this.getPermanentTransferNotifications(
                    unitKerjaId, userId, userRole, securityClassifications, unfiltered,
                ),
                this.getLendingNotifications(
                    unitKerjaId, userId, userRole, securityClassifications, unfiltered,
                ),
            ]);
            const readIds = await this.getReadIds(userId, candidates.flat().map(item => item.id));
            const [
                pendingSurat,
                expiringArchives,
                distributions,
                verifications,
                appraisals,
                dispositions,
                permanentTransfers,
                lendings,
            ] = candidates.map(items => items.filter(item => !readIds.has(item.id)));

            // Combine all notifications
            const allNotifications = [
                ...pendingSurat,
                ...expiringArchives,
                ...distributions,
                ...verifications,
                ...appraisals,
                ...dispositions,
                ...permanentTransfers,
                ...lendings,
            ];

            // Sort by priority (urgent > warning > info) and then by createdAt
            const priorityOrder = { urgent: 0, warning: 1, info: 2 };
            allNotifications.sort((a, b) => {
                const priorityDiff = priorityOrder[a.type] - priorityOrder[b.type];
                if (priorityDiff !== 0) return priorityDiff;
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            });

            // Calculate counts with category separation
            const counts: NotificationCounts = {
                total: allNotifications.length,
                urgent: allNotifications.filter(n => n.type === 'urgent').length,
                warning: allNotifications.filter(n => n.type === 'warning').length,
                info: allNotifications.filter(n => n.type === 'info').length,
                suratMasuk: pendingSurat.length,
                arsipRetensi: expiringArchives.length,
                distribusi: distributions.length,
                verifikasiRetensi: verifications.length,
                appraisal: appraisals.length,
                penyusutan: dispositions.length,
                penyerahanPermanen: permanentTransfers.length,
                peminjaman: lendings.length,
            };

            return {
                notifications: allNotifications,
                counts,
            };
        });

        return {
            notifications: full.notifications.slice(0, limit),
            counts: full.counts,
        };
    }

    /**
     * Get notification count only (for badge)
     */
    async getNotificationCount(
        unitKerjaId: string,
        userId: string,
        securityClassifications?: string[] | null,
        userRole = 'user',
        user?: RecordUser,
    ): Promise<{
        total: number;
        urgent: number;
        warning: number;
        suratMasuk: number;
        arsipRetensi: number;
        distribusi: number;
        verifikasiRetensi: number;
        appraisal: number;
        penyusutan: number;
        penyerahanPermanen: number;
        peminjaman: number;
    }> {
        const { counts } = await this.getAllNotifications(
            unitKerjaId,
            userId,
            100,
            securityClassifications,
            userRole,
            user,
        );
        return {
            total: counts.total,
            urgent: counts.urgent,
            warning: counts.warning,
            suratMasuk: counts.suratMasuk,
            arsipRetensi: counts.arsipRetensi,
            distribusi: counts.distribusi,
            verifikasiRetensi: counts.verifikasiRetensi,
            appraisal: counts.appraisal,
            penyusutan: counts.penyusutan,
            penyerahanPermanen: counts.penyerahanPermanen,
            peminjaman: counts.peminjaman,
        };
    }

    /**
     * Mark all as read
     */
    async markAllAsRead(userId: string, notificationIds: string[]): Promise<void> {
        if (notificationIds.length === 0) return;
        const uniqueIds = [...new Set(notificationIds)];
        if (
            uniqueIds.length > MAX_NOTIFICATION_READ_IDS
            || uniqueIds.some(id => !isValidNotificationId(id))
        ) {
            throw new ValidationError('Daftar ID notifikasi tidak valid');
        }

        await db.insert(notificationReads).values(uniqueIds.map(notificationId => ({
            userId,
            notificationId,
        }))).onConflictDoNothing({
            target: [notificationReads.userId, notificationReads.notificationId],
        });
        invalidateNotificationCache(userId);
    }

    /**
     * Persist acknowledgements only for IDs emitted by the current producer
     * state (or IDs already acknowledged by this user). This prevents the read
     * table from becoming an arbitrary user-controlled key/value store.
     */
    async markCurrentAsRead(
        context: NotificationReadContext,
        notificationIds: string[],
    ): Promise<void> {
        const uniqueIds = [...new Set(notificationIds)];
        if (
            uniqueIds.length === 0
            || uniqueIds.length > MAX_NOTIFICATION_READ_IDS
            || uniqueIds.some(id => !isValidNotificationId(id))
        ) {
            throw new ValidationError('Daftar ID notifikasi tidak valid');
        }

        const existingRows = await db
            .select({ notificationId: notificationReads.notificationId })
            .from(notificationReads)
            .where(and(
                eq(notificationReads.userId, context.userId),
                inArray(notificationReads.notificationId, uniqueIds),
            ));
        const existing = new Set(existingRows.map(row => row.notificationId));
        const unresolved = uniqueIds.filter(id => !existing.has(id));
        if (unresolved.length === 0) return;

        const current = await this.getAllNotifications(
            context.unitKerjaId,
            context.userId,
            500,
            context.securityClassifications,
            context.userRole || 'user',
            context.user,
        );
        const currentIds = new Set(current.notifications.map(item => item.id));
        if (unresolved.some(id => !currentIds.has(id))) {
            throw new ValidationError('Notifikasi tidak tersedia atau statusnya telah berubah');
        }

        await this.markAllAsRead(context.userId, unresolved);
    }
}

export const notificationService = new NotificationService();
