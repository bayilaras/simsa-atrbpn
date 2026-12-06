import { AppError, ValidationError, ConflictError } from '../utils/errors';
import { db } from '../config/database';
import { archiveLending, arsip, recordAccessGrants, storageLocations, users } from '../db/schema';
import { eq, and, desc, sql, lt, inArray, or, ilike, gte, gt, type SQL } from 'drizzle-orm';
import type { RecordUnitScope } from '../utils/record-unit-scope.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import { jakartaDate, selisihHariKalender } from '../utils/jakarta-date.js';
import { klasifikasiInSql, normalizeSecurityClassification } from './access/visibility-spec.js';
import { requiresExplicitAccessGrant } from './record-access.service.js';
import {
    BATAS_RIWAYAT_PINJAM_ARSIP,
    PESAN_JATUH_TEMPO_LAMPAU,
    PESAN_PERPANJANGAN_TIDAK_MAJU,
} from './archive-lending.constants.js';

export interface LendingFilters {
    unitKerjaId: RecordUnitScope;
    securityClassifications?: string[];
    status?: 'borrowed' | 'returned' | 'overdue';
    lendingType?: 'arsip' | 'box';
    borrowerId?: string;
    arsipId?: string;
    storageLocationId?: string;
    search?: string;
    page?: number;
    limit?: number;
}

export class ArchiveLendingService {
    private unitCondition(unitKerjaId: RecordUnitScope) {
        if (unitKerjaId === null) return undefined;

        // archive_lending has no unit column. Resolve ownership from the
        // authoritative target for both lending types and fail closed for
        // malformed/legacy rows whose target no longer exists.
        return sql`(
            (${archiveLending.lendingType} = 'arsip' AND EXISTS (
                SELECT 1 FROM arsip a
                WHERE a.id = ${archiveLending.arsipId}
                  AND a.unit_kerja_id = ${unitKerjaId}
            ))
            OR
            (${archiveLending.lendingType} = 'box' AND EXISTS (
                SELECT 1 FROM storage_locations sl
                WHERE sl.id = ${archiveLending.storageLocationId}
                  AND sl.unit_kerja_id = ${unitKerjaId}
            ))
        )`;
    }

    private scopedWhere(unitKerjaId: RecordUnitScope, ...conditions: any[]) {
        const unitCondition = this.unitCondition(unitKerjaId);
        const allConditions = unitCondition
            ? [...conditions, unitCondition]
            : conditions;
        return allConditions.length > 0 ? and(...allConditions) : undefined;
    }

    readableWhere(unitKerjaId: RecordUnitScope, securityClassifications: string[], ...conditions: any[]) {
        // Match the archive catalog's role policy before filtering, counting,
        // or paging. Redacting the join alone would still expose a protected
        // archive's existence through search, borrower names and totals.
        const archiveClassification = securityClassifications.length > 0
            ? inArray(sql<string>`lower(coalesce(a.klasifikasi_keamanan, 'biasa'))`, securityClassifications)
            : sql`false`;
        const readableTarget = sql`(
            ${archiveLending.lendingType} = 'box'
            OR (${archiveLending.lendingType} = 'arsip' AND EXISTS (
                SELECT 1 FROM arsip a
                WHERE a.id = ${archiveLending.arsipId} AND ${archiveClassification}
            ))
        )`;
        return this.scopedWhere(unitKerjaId, readableTarget, ...conditions);
    }

    /**
     * Syarat penyaring status yang dipakai daftar Peminjaman dan Laporan.
     * Terlambat dihitung dari jatuh tempo sebelum hari ini (WIB), bukan dari
     * kolom status: tidak ada proses yang menulis status 'overdue'.
     */
    statusConditions(status: string | undefined, today: string): SQL[] {
        if (status === 'overdue') {
            return [inArray(archiveLending.status, ['borrowed', 'overdue']), lt(archiveLending.dueDate, today)];
        }
        if (status === 'borrowed') {
            return [inArray(archiveLending.status, ['borrowed', 'overdue']), gte(archiveLending.dueDate, today)];
        }
        return status ? [eq(archiveLending.status, status)] : [];
    }

    /** Status yang ditampilkan: pinjaman belum kembali yang lewat jatuh tempo tampil 'overdue'. */
    statusTampil(row: { status: string; dueDate: string }, today: string) {
        return row.status !== 'returned' && row.dueDate < today ? 'overdue' : row.status;
    }

    async findAll(filters: LendingFilters) {
        const { unitKerjaId, securityClassifications = [], status, lendingType, borrowerId, arsipId, storageLocationId, search, page = 1, limit = 20 } = filters;
        const offset = (page - 1) * limit;
        const today = jakartaDate();

        const conditions: any[] = [...this.statusConditions(status, today)];

        if (lendingType) {
            conditions.push(eq(archiveLending.lendingType, lendingType));
        }
        if (borrowerId) {
            conditions.push(eq(archiveLending.borrowerId, borrowerId));
        }
        if (arsipId) {
            conditions.push(eq(archiveLending.arsipId, arsipId));
        }
        if (storageLocationId) {
            conditions.push(eq(archiveLending.storageLocationId, storageLocationId));
        }
        if (search?.trim()) {
            const pattern = `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`;
            conditions.push(or(
                ilike(archiveLending.borrowerName, pattern),
                sql`(${archiveLending.lendingType} = 'arsip' AND EXISTS (
                    SELECT 1 FROM arsip a WHERE a.id = ${archiveLending.arsipId}
                    AND (a.nomor_berkas ILIKE ${pattern} OR a.uraian_berkas ILIKE ${pattern})
                ))`,
                sql`(${archiveLending.lendingType} = 'box' AND EXISTS (
                    SELECT 1 FROM storage_locations sl WHERE sl.id = ${archiveLending.storageLocationId}
                    AND (sl.code ILIKE ${pattern} OR sl.name ILIKE ${pattern})
                ))`,
            ));
        }
        const whereClause = this.readableWhere(unitKerjaId, securityClassifications, ...conditions);

        const [{ count }] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(archiveLending)
            .where(whereClause);

        const data = await db
            .select({
                lending: archiveLending,
                borrower: {
                    id: users.id,
                    name: users.name,
                },
                arsip: { id: arsip.id, noArsip: arsip.nomorBerkas, nomorBerkas: arsip.nomorBerkas, uraianBerkas: arsip.uraianBerkas },
                storageLocation: { id: storageLocations.id, code: storageLocations.code, name: storageLocations.name },
            })
            .from(archiveLending)
            .leftJoin(users, eq(archiveLending.borrowerId, users.id))
            .leftJoin(arsip, and(eq(archiveLending.lendingType, 'arsip'), eq(archiveLending.arsipId, arsip.id), unitKerjaId === null ? undefined : eq(arsip.unitKerjaId, unitKerjaId)))
            .leftJoin(storageLocations, and(eq(archiveLending.lendingType, 'box'), eq(archiveLending.storageLocationId, storageLocations.id), unitKerjaId === null ? undefined : eq(storageLocations.unitKerjaId, unitKerjaId)))
            .where(whereClause)
            .orderBy(desc(archiveLending.createdAt))
            .limit(limit)
            .offset(offset);

        return {
            data: data.map(d => ({ ...d.lending, status: this.statusTampil(d.lending, today), borrower: d.borrower, arsip: d.arsip, storageLocation: d.storageLocation })),
            pagination: {
                page,
                limit,
                total: count,
                totalPages: Math.ceil(count / limit),
            },
        };
    }

    async findById(id: string, unitKerjaId: RecordUnitScope, securityClassifications: string[] = []) {
        const [result] = await db
            .select()
            .from(archiveLending)
            .where(this.readableWhere(unitKerjaId, securityClassifications, eq(archiveLending.id, id)))
            .limit(1);

        return result || null;
    }

    /**
     * Peminjaman satu arsip untuk kartu di halaman detail: pinjaman yang masih
     * berjalan (atas arsip itu sendiri atau atas boks tempatnya disimpan) dan
     * riwayat pinjaman arsip yang sudah dikembalikan, terbaru lebih dulu.
     *
     * Arsip di luar unit atau di atas kelas pemanggil dijawab sama dengan arsip
     * yang tidak ada (`readable: false`), dan boksnya tidak ikut dicari, supaya
     * jawaban tidak membenarkan keberadaan arsip itu. Baris pinjamannya tetap
     * disaring `readableWhere`, sama dengan daftar Peminjaman.
     */
    async getHistoryByArsipId(
        arsipId: string,
        unitKerjaId: RecordUnitScope,
        securityClassifications: string[] = [],
        limit: number = BATAS_RIWAYAT_PINJAM_ARSIP,
    ) {
        const today = jakartaDate();
        const [target] = await db
            .select({ id: arsip.id, storageLocationId: arsip.storageLocationId })
            .from(arsip)
            .where(and(
                eq(arsip.id, arsipId),
                unitKerjaId === null ? undefined : eq(arsip.unitKerjaId, unitKerjaId),
                klasifikasiInSql(arsip.klasifikasiKeamanan, securityClassifications),
            ))
            .limit(1);

        if (!target) {
            return { readable: false, active: [], history: [], total: 0, limit };
        }

        const view = {
            id: archiveLending.id,
            lendingType: archiveLending.lendingType,
            borrowerName: archiveLending.borrowerName,
            departmentUnit: archiveLending.departmentUnit,
            borrowDate: archiveLending.borrowDate,
            dueDate: archiveLending.dueDate,
            returnDate: archiveLending.returnDate,
            status: archiveLending.status,
            purpose: archiveLending.purpose,
            storageLocation: { id: storageLocations.id, code: storageLocations.code, name: storageLocations.name },
        };
        const boxJoin = and(
            eq(archiveLending.lendingType, 'box'),
            eq(archiveLending.storageLocationId, storageLocations.id),
            unitKerjaId === null ? undefined : eq(storageLocations.unitKerjaId, unitKerjaId),
        );
        const ownLoan = and(eq(archiveLending.lendingType, 'arsip'), eq(archiveLending.arsipId, arsipId));
        // Boks yang dipinjam utuh membawa arsip ini keluar bersama isinya.
        const openTarget = target.storageLocationId
            ? or(ownLoan, and(
                eq(archiveLending.lendingType, 'box'),
                eq(archiveLending.storageLocationId, target.storageLocationId),
            ))
            : ownLoan;

        const active = await db
            .select(view)
            .from(archiveLending)
            .leftJoin(storageLocations, boxJoin)
            .where(this.readableWhere(
                unitKerjaId,
                securityClassifications,
                openTarget,
                inArray(archiveLending.status, ['borrowed', 'overdue']),
            ))
            .orderBy(archiveLending.lendingType, desc(archiveLending.borrowDate), desc(archiveLending.createdAt));

        const returnedWhere = this.readableWhere(
            unitKerjaId,
            securityClassifications,
            ownLoan,
            eq(archiveLending.status, 'returned'),
        );
        const [{ count }] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(archiveLending)
            .where(returnedWhere);
        const history = count > 0
            ? await db
                .select(view)
                .from(archiveLending)
                .leftJoin(storageLocations, boxJoin)
                .where(returnedWhere)
                .orderBy(desc(archiveLending.borrowDate), desc(archiveLending.createdAt))
                .limit(limit)
            : [];

        const tampil = (row: (typeof active)[number]) => {
            const status = this.statusTampil(row, today);
            return {
                ...row,
                status,
                daysOverdue: status === 'overdue' ? Math.max(0, selisihHariKalender(row.dueDate, today)) : 0,
            };
        };

        return { readable: true, active: active.map(tampil), history: history.map(tampil), total: count, limit };
    }

    async getHistoryByLocationId(locationId: string, unitKerjaId: RecordUnitScope, securityClassifications: string[] = []) {
        return await db
            .select()
            .from(archiveLending)
            .where(this.readableWhere(unitKerjaId, securityClassifications, eq(archiveLending.storageLocationId, locationId)))
            .orderBy(desc(archiveLending.borrowDate));
    }

    async borrow(data: {
        lendingType: 'arsip' | 'box';
        arsipId?: string;
        storageLocationId?: string;
        borrowerId: string;
        borrowerName: string;
        departmentUnit?: string;
        dueDate: string;
        purpose?: string;
        approvedBy?: string;
        createdBy?: string;
    }, unitKerjaId: string, auditContext?: CriticalAuditContext, securityClassifications: string[] = []) {
        const borrowDate = jakartaDate();

        // Validate type-specific IDs
        if (data.lendingType === 'arsip' && !data.arsipId) {
            throw new ValidationError('Pilih arsip yang akan dipinjam.');
        }
        if (data.lendingType === 'box' && !data.storageLocationId) {
            throw new ValidationError('Pilih box yang akan dipinjam.');
        }
        if (data.dueDate < borrowDate) {
            throw new ValidationError(PESAN_JATUH_TEMPO_LAMPAU);
        }

        return await db.transaction(async (tx: any) => {
            const actorUserId = auditContext?.userId || data.createdBy || data.borrowerId;
            // Check if already borrowed
            if (data.lendingType === 'arsip' && data.arsipId) {
                const [existingArsip] = await tx
                    .select({
                        id: arsip.id,
                        lendingStatus: arsip.lendingStatus,
                        klasifikasiKeamanan: arsip.klasifikasiKeamanan,
                        disposalStatus: arsip.disposalStatus,
                        legalHold: arsip.legalHold,
                        storageLocationId: arsip.storageLocationId,
                    })
                    .from(arsip)
                    .where(and(
                        eq(arsip.id, data.arsipId),
                        eq(arsip.unitKerjaId, unitKerjaId),
                    ))
                    .limit(1)
                    .for('update');

                // Arsip di atas plafon peran pemanggil dijawab sama dengan arsip yang
                // tidak ada, kecuali pemanggil memegang grant aktif atas arsip tersebut.
                if (!existingArsip) {
                    throw new AppError('Arsip tidak ditemukan.', 404);
                }
                const classification = normalizeSecurityClassification(existingArsip.klasifikasiKeamanan);
                if (!securityClassifications.includes(classification)) {
                    if (!actorUserId || !requiresExplicitAccessGrant(classification)) {
                        throw new AppError('Arsip tidak ditemukan.', 404);
                    }
                    const [grant] = await tx
                        .select({ id: recordAccessGrants.id })
                        .from(recordAccessGrants)
                        .where(and(
                            eq(recordAccessGrants.entityType, 'arsip'),
                            eq(recordAccessGrants.entityId, existingArsip.id),
                            eq(recordAccessGrants.unitKerjaId, unitKerjaId),
                            eq(recordAccessGrants.targetUserId, actorUserId),
                            eq(recordAccessGrants.requiredClassification, classification),
                            eq(recordAccessGrants.accessMode, 'manage'),
                            eq(recordAccessGrants.status, 'approved'),
                            gt(recordAccessGrants.expiresAt, new Date()),
                        ))
                        .limit(1);
                    if (!grant) {
                        throw new AppError('Arsip tidak ditemukan.', 404);
                    }
                }
                if (existingArsip.disposalStatus === 'executed' || existingArsip.legalHold === true) {
                    throw new ConflictError('Arsip telah disusutkan atau sedang dalam penahanan hukum sehingga tidak dapat dipinjam.');
                }
                if (existingArsip.lendingStatus === 'borrowed') {
                    throw new ConflictError('Arsip ini sedang dipinjam.');
                }
                if (existingArsip.storageLocationId) {
                    const [openParentBox] = await tx
                        .select({ id: archiveLending.id })
                        .from(archiveLending)
                        .where(and(
                            eq(archiveLending.storageLocationId, existingArsip.storageLocationId),
                            inArray(archiveLending.status, ['borrowed', 'overdue']),
                        ))
                        .limit(1);
                    if (openParentBox) {
                        throw new ConflictError('Box penyimpanan arsip ini sedang dipinjam.');
                    }
                }
            }

            // A box can only be out on one loan at a time, otherwise the first return
            // would flip every arsip back to available while the second loan is still open
            if (data.lendingType === 'box' && data.storageLocationId) {
                const [box] = await tx
                    .select()
                    .from(storageLocations)
                    .where(and(
                        eq(storageLocations.id, data.storageLocationId),
                        eq(storageLocations.unitKerjaId, unitKerjaId),
                        eq(storageLocations.level, 'box'),
                    ))
                    .limit(1)
                    .for('update');

                if (!box) {
                    throw new AppError('Box penyimpanan tidak ditemukan.', 404);
                }

                const [openBoxLending] = await tx
                    .select()
                    .from(archiveLending)
                    .where(and(
                        eq(archiveLending.storageLocationId, data.storageLocationId),
                        inArray(archiveLending.status, ['borrowed', 'overdue'])
                    ))
                    .limit(1);

                if (openBoxLending) {
                    throw new ConflictError('Box ini sedang dipinjam.');
                }

                const boxArchives = await tx
                    .select({
                        id: arsip.id,
                        lendingStatus: arsip.lendingStatus,
                        klasifikasiKeamanan: arsip.klasifikasiKeamanan,
                        disposalStatus: arsip.disposalStatus,
                        legalHold: arsip.legalHold,
                    })
                    .from(arsip)
                    .where(and(
                        eq(arsip.storageLocationId, data.storageLocationId),
                        eq(arsip.unitKerjaId, unitKerjaId),
                    ))
                    .for('update');

                for (const item of boxArchives) {
                    if (item.disposalStatus === 'executed' || item.legalHold === true) {
                        throw new ConflictError('Sebagian arsip di dalam box telah disusutkan atau sedang ditahan sehingga box tidak dapat dipinjam.');
                    }
                    if (item.lendingStatus === 'borrowed') {
                        throw new ConflictError('Sebagian arsip di dalam box sedang dipinjam secara terpisah.');
                    }
                }
            }

            // Create lending record
            const [lending] = await tx
                .insert(archiveLending)
                .values({
                    ...data,
                    // A lending row has exactly one authoritative target. Never
                    // persist an irrelevant client-supplied cross-unit locator.
                    arsipId: data.lendingType === 'arsip' ? data.arsipId : null,
                    storageLocationId: data.lendingType === 'box' ? data.storageLocationId : null,
                    borrowDate,
                    status: 'borrowed',
                })
                .returning();

            // Update arsip lending status if per-arsip. Only the flag: updated_at is
            // left alone so an open Ubah Metadata dialog is not rejected as stale;
            // the lending row and its audit entry record the event.
            if (data.lendingType === 'arsip' && data.arsipId) {
                await tx
                    .update(arsip)
                    .set({ lendingStatus: 'borrowed' })
                    .where(and(
                        eq(arsip.id, data.arsipId),
                        eq(arsip.unitKerjaId, unitKerjaId),
                    ));
            }

            // If per-box, update all arsip in that box
            if (data.lendingType === 'box' && data.storageLocationId) {
                await tx
                    .update(arsip)
                    .set({ lendingStatus: 'borrowed' })
                    .where(and(
                        eq(arsip.storageLocationId, data.storageLocationId),
                        eq(arsip.unitKerjaId, unitKerjaId),
                    ));
            }

            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'create',
                    entityType: 'archive_lending',
                    entityId: lending.id,
                    changes: {
                        after: {
                            lendingType: lending.lendingType,
                            borrowerName: lending.borrowerName,
                            dueDate: lending.dueDate,
                            arsipId: lending.arsipId,
                            storageLocationId: lending.storageLocationId,
                        },
                    },
                }, tx);
            }

            return lending;
        });
    }

    async return(
        lendingId: string,
        unitKerjaId: string,
        notes?: string,
        auditContext?: CriticalAuditContext,
        securityClassifications: string[] = [],
    ) {
        const returnDate = jakartaDate();

        return await db.transaction(async (tx: any) => {
            // Lock and scope the authoritative lending row inside the same
            // transaction used for all state changes. The row is resolved with
            // the visibility of the list and findById: a loan on an archive
            // above the caller's class ceiling is answered like a missing one.
            const [lending] = await tx
                .select()
                .from(archiveLending)
                .where(this.readableWhere(unitKerjaId, securityClassifications, eq(archiveLending.id, lendingId)))
                .limit(1)
                .for('update');

            if (!lending) {
                throw new AppError('Data peminjaman tidak ditemukan.', 404);
            }
            if (lending.status === 'returned') {
                throw new ConflictError('Peminjaman ini sudah dikembalikan.');
            }

            // Update lending record
            const [updated] = await tx
                .update(archiveLending)
                .set({
                    status: 'returned',
                    returnDate,
                    notes: notes || lending.notes,
                    updatedAt: new Date(),
                })
                .where(this.scopedWhere(
                    unitKerjaId,
                    eq(archiveLending.id, lendingId),
                    inArray(archiveLending.status, ['borrowed', 'overdue']),
                ))
                .returning();

            if (!updated) {
                throw new ConflictError('Data peminjaman berubah sebelum pengembalian tersimpan. Muat ulang halaman, lalu coba lagi.');
            }

            // Update arsip lending status
            if (lending.lendingType === 'arsip' && lending.arsipId) {
                await tx
                    .update(arsip)
                    .set({ lendingStatus: 'available' })
                    .where(and(
                        eq(arsip.id, lending.arsipId),
                        eq(arsip.unitKerjaId, unitKerjaId),
                        sql`NOT EXISTS (
                            SELECT 1 FROM archive_lending al
                            WHERE al.storage_location_id = ${arsip.storageLocationId}
                              AND al.status IN ('borrowed', 'overdue')
                        )`,
                    ));
            }

            // If per-box, update all arsip in that box, except those still out on a
            // lending of their own
            if (lending.lendingType === 'box' && lending.storageLocationId) {
                await tx
                    .update(arsip)
                    .set({ lendingStatus: 'available' })
                    .where(and(
                        eq(arsip.storageLocationId, lending.storageLocationId),
                        eq(arsip.unitKerjaId, unitKerjaId),
                        sql`NOT EXISTS (SELECT 1 FROM archive_lending al WHERE al.arsip_id = arsip.id AND al.status IN ('borrowed', 'overdue'))`
                    ));
            }

            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'archive_lending',
                    entityId: lendingId,
                    changes: {
                        before: { status: lending.status, dueDate: lending.dueDate },
                        after: { status: updated.status, returnDate: updated.returnDate },
                    },
                }, tx);
            }

            return updated;
        });
    }

    async extend(
        lendingId: string,
        unitKerjaId: string,
        newDueDate: string,
        auditContext?: CriticalAuditContext,
        securityClassifications: string[] = [],
    ) {
        if (newDueDate < jakartaDate()) {
            throw new ValidationError(PESAN_JATUH_TEMPO_LAMPAU);
        }

        return await db.transaction(async (tx: any) => {
            // Same visibility as the list and findById (see return()).
            const [lending] = await tx
                .select()
                .from(archiveLending)
                .where(this.readableWhere(unitKerjaId, securityClassifications, eq(archiveLending.id, lendingId)))
                .limit(1)
                .for('update');

            if (!lending) {
                throw new AppError('Data peminjaman tidak ditemukan.', 404);
            }
            if (lending.status === 'returned') {
                throw new ConflictError('Peminjaman yang sudah dikembalikan tidak dapat diperpanjang.');
            }
            if (newDueDate <= lending.dueDate) {
                throw new ValidationError(PESAN_PERPANJANGAN_TIDAK_MAJU);
            }

            const [updated] = await tx
                .update(archiveLending)
                .set({
                    dueDate: newDueDate,
                    status: 'borrowed', // Reset overdue status
                    updatedAt: new Date(),
                })
                .where(this.scopedWhere(
                    unitKerjaId,
                    eq(archiveLending.id, lendingId),
                    inArray(archiveLending.status, ['borrowed', 'overdue']),
                ))
                .returning();

            if (!updated) {
                throw new ConflictError('Data peminjaman berubah sebelum perpanjangan tersimpan. Muat ulang halaman, lalu coba lagi.');
            }

            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'archive_lending',
                    entityId: lendingId,
                    changes: {
                        before: { status: lending.status, dueDate: lending.dueDate },
                        after: { status: updated.status, dueDate: updated.dueDate },
                    },
                }, tx);
            }

            return updated;
        });
    }

    async getOverdue(unitKerjaId: RecordUnitScope, securityClassifications: string[] = []) {
        const todayStr = jakartaDate();

        const overdue = await db
            .select({
                lending: archiveLending,
                borrower: {
                    id: users.id,
                    name: users.name,
                },
                arsip: { id: arsip.id, noArsip: arsip.nomorBerkas, nomorBerkas: arsip.nomorBerkas, uraianBerkas: arsip.uraianBerkas },
                storageLocation: { id: storageLocations.id, code: storageLocations.code, name: storageLocations.name },
            })
            .from(archiveLending)
            .leftJoin(users, eq(archiveLending.borrowerId, users.id))
            .leftJoin(arsip, and(eq(archiveLending.lendingType, 'arsip'), eq(archiveLending.arsipId, arsip.id), unitKerjaId === null ? undefined : eq(arsip.unitKerjaId, unitKerjaId)))
            .leftJoin(storageLocations, and(eq(archiveLending.lendingType, 'box'), eq(archiveLending.storageLocationId, storageLocations.id), unitKerjaId === null ? undefined : eq(storageLocations.unitKerjaId, unitKerjaId)))
            .where(this.readableWhere(
                unitKerjaId,
                securityClassifications,
                inArray(archiveLending.status, ['borrowed', 'overdue']),
                lt(archiveLending.dueDate, todayStr),
            ))
            .orderBy(archiveLending.dueDate)
            .limit(500);

        // Keep GET side-effect free. The response derives overdue state from
        // dueDate, while an explicit job may persist status separately.
        return overdue.map(d => ({
            ...d.lending,
            status: 'overdue' as const,
            borrower: d.borrower,
            arsip: d.arsip,
            storageLocation: d.storageLocation,
            daysOverdue: Math.max(0, Math.round((Date.parse(todayStr) - Date.parse(d.lending.dueDate)) / (1000 * 60 * 60 * 24))),
        }));
    }

    async getStats(unitKerjaId: RecordUnitScope, securityClassifications: string[] = []) {
        const todayStr = jakartaDate();

        const stats = await db
            .select({
                total: sql<number>`count(*)::int`,
                borrowed: sql<number>`count(*) filter (where ${archiveLending.status} in ('borrowed', 'overdue'))::int`,
                overdue: sql<number>`count(*) filter (where ${archiveLending.status} in ('borrowed', 'overdue') and ${archiveLending.dueDate} < ${todayStr})::int`,
                returned: sql<number>`count(*) filter (where ${archiveLending.status} = 'returned')::int`,
            })
            .from(archiveLending)
            .where(this.readableWhere(unitKerjaId, securityClassifications));

        return stats[0];
    }
}

export const archiveLendingService = new ArchiveLendingService();
