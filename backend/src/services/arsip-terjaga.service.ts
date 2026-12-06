import { db } from '../config/database';
import { arsipTerjaga, arsipTerjagaReports, NewArsipTerjaga, ArsipTerjaga, arsip } from '../db/schema';
import { eq, and, desc, sql, lte, or, inArray } from 'drizzle-orm';
import { memuatTeks } from '../utils/cari-teks.js';
import {
    scopedRecordByIdWhere,
    type RecordUnitScope,
} from '../utils/record-unit-scope.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import { lockTerjagaArchiveContext, lockTerjagaContext, terjagaReportService } from './terjaga-report.service';
import { ConflictError, ValidationError } from '../utils/errors';
import { createArsipTerjagaSchema } from '../validators/schemas';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';

const PESAN_SUDAH_TERJAGA = 'Arsip ini sudah ditetapkan sebagai arsip terjaga. Ubah penetapan yang ada.';

const EDITABLE_FIELDS = new Set(['kategoriTerjaga', 'dasarHukum', 'uraianIsi', 'periodePelaporanHari', 'tanggalPenetapan', 'tanggalReviewSelanjutnya', 'catatan']);

interface ArsipTerjagaFilters {
    unitKerjaId?: string;
    kategoriTerjaga?: string;
    statusPelaporan?: string;
    statusKepatuhan?: string;
    search?: string;
    page?: number;
    limit?: number;
    securityClassifications?: string[] | null;
}

function archiveSecurityCondition(classes: string[] | null | undefined) {
    if (classes === undefined || classes === null) return undefined;
    if (classes.length === 0) return sql`false`;
    return inArray(
        sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
        classes,
    );
}

class ArsipTerjagaService {

    // List all arsip terjaga with pagination and filters
    async findAll(filters: ArsipTerjagaFilters) {
        const {
            unitKerjaId,
            kategoriTerjaga,
            statusPelaporan,
            statusKepatuhan,
            search,
            page = 1,
            limit = 20,
            securityClassifications,
        } = filters;

        const conditions = [];

        if (unitKerjaId) {
            conditions.push(eq(arsipTerjaga.unitKerjaId, unitKerjaId));
        }
        if (kategoriTerjaga) {
            conditions.push(eq(arsipTerjaga.kategoriTerjaga, kategoriTerjaga));
        }
        if (statusPelaporan) {
            conditions.push(eq(arsipTerjaga.statusPelaporan, statusPelaporan));
        }
        if (statusKepatuhan) {
            conditions.push(eq(arsipTerjaga.statusKepatuhan, statusKepatuhan));
        }
        if (search) {
            conditions.push(
                or(
                    memuatTeks(arsipTerjaga.dasarHukum, search),
                    memuatTeks(arsipTerjaga.uraianIsi, search),
                    memuatTeks(arsipTerjaga.catatan, search),
                    memuatTeks(arsipTerjaga.nomorLaporanANRI, search)
                )!
            );
        }
        conditions.push(archiveSecurityCondition(securityClassifications));

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [data, countResult] = await Promise.all([
            db.select({
                id: arsipTerjaga.id,
                arsipId: arsipTerjaga.arsipId,
                unitKerjaId: arsipTerjaga.unitKerjaId,
                kategoriTerjaga: arsipTerjaga.kategoriTerjaga,
                dasarHukum: arsipTerjaga.dasarHukum,
                uraianIsi: arsipTerjaga.uraianIsi,
                statusPelaporan: arsipTerjaga.statusPelaporan,
                tanggalPelaporan: arsipTerjaga.tanggalPelaporan,
                nomorLaporanANRI: arsipTerjaga.nomorLaporanANRI,
                periodePelaporanHari: arsipTerjaga.periodePelaporanHari,
                tanggalPenetapan: arsipTerjaga.tanggalPenetapan,
                tanggalReviewSelanjutnya: arsipTerjaga.tanggalReviewSelanjutnya,
                statusKepatuhan: arsipTerjaga.statusKepatuhan,
                catatan: arsipTerjaga.catatan,
                createdAt: arsipTerjaga.createdAt,
                // Joined arsip info
                nomorBerkas: arsip.nomorBerkas,
                kodeKlasifikasi: arsip.kodeKlasifikasi,
                uraianBerkas: arsip.uraianBerkas,
                nomorSuratOriginal: arsip.nomorSuratOriginal,
                perihalOriginal: arsip.perihalOriginal,
                kurunWaktu: arsip.kurunWaktu,
            })
                .from(arsipTerjaga)
                .innerJoin(arsip, and(
                    eq(arsipTerjaga.arsipId, arsip.id),
                    eq(arsip.unitKerjaId, arsipTerjaga.unitKerjaId),
                ))
                .where(whereClause)
                .orderBy(desc(arsipTerjaga.createdAt))
                .limit(limit)
                .offset((page - 1) * limit),

            db.select({ count: sql<number>`count(*)::int` })
                .from(arsipTerjaga)
                .innerJoin(arsip, and(
                    eq(arsipTerjaga.arsipId, arsip.id),
                    eq(arsip.unitKerjaId, arsipTerjaga.unitKerjaId),
                ))
                .where(whereClause),
        ]);

        const total = countResult[0]?.count ?? 0;

        return {
            data,
            total,
            page,
            totalPages: Math.ceil(total / limit),
        };
    }

    // Get single arsip terjaga with arsip details
    async findById(
        id: string,
        unitScope: RecordUnitScope,
        securityClassifications?: string[] | null,
    ) {
        const [result] = await db
            .select({
                id: arsipTerjaga.id,
                arsipId: arsipTerjaga.arsipId,
                unitKerjaId: arsipTerjaga.unitKerjaId,
                kategoriTerjaga: arsipTerjaga.kategoriTerjaga,
                dasarHukum: arsipTerjaga.dasarHukum,
                uraianIsi: arsipTerjaga.uraianIsi,
                statusPelaporan: arsipTerjaga.statusPelaporan,
                tanggalPelaporan: arsipTerjaga.tanggalPelaporan,
                nomorLaporanANRI: arsipTerjaga.nomorLaporanANRI,
                periodePelaporanHari: arsipTerjaga.periodePelaporanHari,
                tanggalPenetapan: arsipTerjaga.tanggalPenetapan,
                tanggalReviewSelanjutnya: arsipTerjaga.tanggalReviewSelanjutnya,
                statusKepatuhan: arsipTerjaga.statusKepatuhan,
                catatan: arsipTerjaga.catatan,
                createdBy: arsipTerjaga.createdBy,
                createdAt: arsipTerjaga.createdAt,
                updatedAt: arsipTerjaga.updatedAt,
                // Joined arsip info
                nomorBerkas: arsip.nomorBerkas,
                kodeKlasifikasi: arsip.kodeKlasifikasi,
                uraianBerkas: arsip.uraianBerkas,
                uraianItem: arsip.uraianItem,
                nomorSuratOriginal: arsip.nomorSuratOriginal,
                tanggalSuratOriginal: arsip.tanggalSuratOriginal,
                perihalOriginal: arsip.perihalOriginal,
                jenisArsip: arsip.jenisArsip,
            })
            .from(arsipTerjaga)
            .innerJoin(arsip, and(
                eq(arsipTerjaga.arsipId, arsip.id),
                eq(arsip.unitKerjaId, arsipTerjaga.unitKerjaId),
            ))
            .where(and(
                scopedRecordByIdWhere(
                    arsipTerjaga.id,
                    id,
                    arsipTerjaga.unitKerjaId,
                    unitScope,
                ),
                archiveSecurityCondition(securityClassifications),
            ))
            .limit(1);

        return result || null;
    }

    // Designate an archive as terjaga
    async create(data: NewArsipTerjaga, auditContext: CriticalAuditContext) {
        try {
            return await this.createOnce(data, auditContext);
        } catch (error) {
            // A concurrent request designated the same archive first (migration 0057).
            if (hasPostgresErrorCode(error, '23505', 'arsip_terjaga_arsip_uidx')) throw new ConflictError(PESAN_SUDAH_TERJAGA);
            throw error;
        }
    }

    private async createOnce(data: NewArsipTerjaga, auditContext: CriticalAuditContext) {
        if (!createArsipTerjagaSchema.shape.kategoriTerjaga.safeParse(data.kategoriTerjaga).success) throw new ValidationError('Pilih kategori penetapan ATR/BPN yang berlaku. Kategori lama perlu ditinjau.');
        return await db.transaction(async (tx: any) => {
            const { archive: parent, user } = await lockTerjagaArchiveContext(tx, data.arsipId, { id: auditContext.userId });
            if (parent.unitKerjaId !== data.unitKerjaId || parent.disposalBatchId) {
                throw new ConflictError('Penetapan terjaga memerlukan arsip yang tersedia dan tidak sedang dalam penyusutan.');
            }
            // The parent archive row is locked above, so this check and the insert do not race.
            const [sudahAda] = await tx.select({ id: arsipTerjaga.id }).from(arsipTerjaga)
                .where(eq(arsipTerjaga.arsipId, data.arsipId)).limit(1);
            if (sudahAda) throw new ConflictError(PESAN_SUDAH_TERJAGA);
            const editable = Object.fromEntries(Object.entries(data).filter(([key]) => EDITABLE_FIELDS.has(key)));
            const [result] = await tx.insert(arsipTerjaga).values({
                ...editable, arsipId: data.arsipId, unitKerjaId: parent.unitKerjaId, createdBy: user.id,
                statusPelaporan: 'belum_dilaporkan', statusKepatuhan: 'belum_dinilai',
                createdAt: new Date(),
                updatedAt: new Date(),
            }).returning();

            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'create',
                entityType: 'arsip',
                entityId: result.arsipId,
                changes: {
                    after: result,
                    designation: 'terjaga',
                    designationId: result.id,
                },
            }, tx);

            return result;
        });
    }

    // Update arsip terjaga
    async update(
        id: string,
        data: Partial<ArsipTerjaga>,
        unitScope: RecordUnitScope,
        auditContext: CriticalAuditContext,
    ) {
        if (Object.keys(data).some(key => !EDITABLE_FIELDS.has(key))) throw new ValidationError('Status pelaporan dan kepatuhan hanya dikelola melalui alur bukti.');
        if (data.kategoriTerjaga !== undefined && !createArsipTerjagaSchema.shape.kategoriTerjaga.safeParse(data.kategoriTerjaga).success) throw new ValidationError('Kategori lama perlu ditinjau sebelum menetapkan kategori baru.');
        return await db.transaction(async (tx: any) => {
            const targetWhere = scopedRecordByIdWhere(
                arsipTerjaga.id,
                id,
                arsipTerjaga.unitKerjaId,
                unitScope,
            );
            const { designation: existing } = await lockTerjagaContext(tx, id, { id: auditContext.userId }, true, unitScope);

            const [result] = await tx
                .update(arsipTerjaga)
                .set({ ...data, updatedAt: new Date() })
                .where(targetWhere)
                .returning();

            if (!result) return null;

            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'update',
                entityType: 'arsip',
                entityId: result.arsipId,
                changes: {
                    before: existing,
                    after: result,
                    fields: Object.keys(data),
                    designation: 'terjaga',
                    designationId: result.id,
                },
            }, tx);

            return result;
        });
    }

    // Remove terjaga designation
    async delete(
        id: string,
        unitScope: RecordUnitScope,
        auditContext: CriticalAuditContext,
    ) {
        return await db.transaction(async (tx: any) => {
            const targetWhere = scopedRecordByIdWhere(
                arsipTerjaga.id,
                id,
                arsipTerjaga.unitKerjaId,
                unitScope,
            );
            const { designation: existing } = await lockTerjagaContext(tx, id, { id: auditContext.userId }, true, unitScope);

            const [report] = await tx.select({ id: arsipTerjagaReports.id }).from(arsipTerjagaReports)
                .where(eq(arsipTerjagaReports.designationId, id)).limit(1);
            if (report) throw new ConflictError('Penetapan dengan riwayat pelaporan tidak dapat dihapus.');
            const [result] = await tx
                .delete(arsipTerjaga)
                .where(targetWhere)
                .returning();

            if (!result) return null;

            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'delete',
                entityType: 'arsip',
                entityId: existing.arsipId,
                changes: {
                    before: existing,
                    designation: 'terjaga',
                    designationId: existing.id,
                },
            }, tx);

            return result;
        });
    }

    // Compatibility endpoint records a draft only; it never asserts ANRI delivery/compliance.
    async markAsReported(
        id: string,
        nomorLaporan: string,
        tanggalPelaporan: string,
        unitScope: RecordUnitScope,
        auditContext: CriticalAuditContext,
    ) {
        const existing = await this.findById(id, unitScope);
        if (!existing) return null;
        return terjagaReportService.createDraft(id, { nomorLaporan, tanggalPelaporan }, {
            id: auditContext.userId, email: auditContext.userEmail, ipAddress: auditContext.ipAddress,
        });
    }

    // Get statistics for dashboard
    async getStats(unitKerjaId: string, securityClassifications?: string[] | null) {
        const conditions = [
            eq(arsipTerjaga.unitKerjaId, unitKerjaId),
            archiveSecurityCondition(securityClassifications),
        ];

        const [total, byKategori, byPelaporan, byKepatuhan] = await Promise.all([
            db.select({ count: sql<number>`count(*)::int` })
                .from(arsipTerjaga)
                .innerJoin(arsip, eq(arsipTerjaga.arsipId, arsip.id))
                .where(and(...conditions)),

            db.select({
                kategori: arsipTerjaga.kategoriTerjaga,
                count: sql<number>`count(*)::int`,
            })
                .from(arsipTerjaga)
                .innerJoin(arsip, eq(arsipTerjaga.arsipId, arsip.id))
                .where(and(...conditions))
                .groupBy(arsipTerjaga.kategoriTerjaga),

            db.select({
                status: arsipTerjaga.statusPelaporan,
                count: sql<number>`count(*)::int`,
            })
                .from(arsipTerjaga)
                .innerJoin(arsip, eq(arsipTerjaga.arsipId, arsip.id))
                .where(and(...conditions))
                .groupBy(arsipTerjaga.statusPelaporan),

            db.select({
                status: arsipTerjaga.statusKepatuhan,
                count: sql<number>`count(*)::int`,
            })
                .from(arsipTerjaga)
                .innerJoin(arsip, eq(arsipTerjaga.arsipId, arsip.id))
                .where(and(...conditions))
                .groupBy(arsipTerjaga.statusKepatuhan),
        ]);

        return {
            total: total[0]?.count ?? 0,
            byKategori,
            byPelaporan,
            byKepatuhan,
        };
    }

    // Get arsip terjaga approaching reporting deadline
    async getDueForReporting(
        unitKerjaId: string,
        daysAhead: number = 30,
        securityClassifications?: string[] | null,
    ) {
        const futureDate = new Date();
        futureDate.setDate(futureDate.getDate() + daysAhead);
        const futureDateStr = futureDate.toISOString().split('T')[0];

        const results = await db
            .select({
                id: arsipTerjaga.id,
                arsipId: arsipTerjaga.arsipId,
                kategoriTerjaga: arsipTerjaga.kategoriTerjaga,
                statusPelaporan: arsipTerjaga.statusPelaporan,
                tanggalPelaporan: arsipTerjaga.tanggalPelaporan,
                tanggalReviewSelanjutnya: arsipTerjaga.tanggalReviewSelanjutnya,
                nomorLaporanANRI: arsipTerjaga.nomorLaporanANRI,
                statusKepatuhan: arsipTerjaga.statusKepatuhan,
                nomorBerkas: arsip.nomorBerkas,
                uraianBerkas: arsip.uraianBerkas,
                nomorSuratOriginal: arsip.nomorSuratOriginal,
            })
            .from(arsipTerjaga)
            .innerJoin(arsip, and(
                eq(arsipTerjaga.arsipId, arsip.id),
                eq(arsip.unitKerjaId, arsipTerjaga.unitKerjaId),
            ))
            .where(
                and(
                    eq(arsipTerjaga.unitKerjaId, unitKerjaId),
                    archiveSecurityCondition(securityClassifications),
                    sql`COALESCE(
                        ${arsipTerjaga.tanggalReviewSelanjutnya},
                        ${arsipTerjaga.tanggalPenetapan} + make_interval(days => COALESCE(${arsipTerjaga.periodePelaporanHari}, 365))
                    ) <= ${futureDateStr}::date`
                )
            )
            .orderBy(arsipTerjaga.tanggalPenetapan)
            .limit(500);

        return results;
    }

    // Generate ANRI report data
    async generateLaporanANRI(
        unitKerjaId: string,
        tahun?: number,
        securityClassifications?: string[] | null,
    ) {
        const conditions = [
            eq(arsipTerjaga.unitKerjaId, unitKerjaId),
            archiveSecurityCondition(securityClassifications),
        ];
        if (tahun) {
            conditions.push(
                sql`${arsipTerjaga.tanggalPenetapan} >= ${`${tahun}-01-01`}::date`,
                sql`${arsipTerjaga.tanggalPenetapan} <= ${`${tahun}-12-31`}::date`,
            );
        }

        const results = await db
            .select({
                id: arsipTerjaga.id,
                arsipId: arsipTerjaga.arsipId,
                kategoriTerjaga: arsipTerjaga.kategoriTerjaga,
                dasarHukum: arsipTerjaga.dasarHukum,
                uraianIsi: arsipTerjaga.uraianIsi,
                statusPelaporan: arsipTerjaga.statusPelaporan,
                tanggalPelaporan: arsipTerjaga.tanggalPelaporan,
                nomorLaporanANRI: arsipTerjaga.nomorLaporanANRI,
                tanggalPenetapan: arsipTerjaga.tanggalPenetapan,
                statusKepatuhan: arsipTerjaga.statusKepatuhan,
                catatan: arsipTerjaga.catatan,
                // Arsip details
                nomorBerkas: arsip.nomorBerkas,
                kodeKlasifikasi: arsip.kodeKlasifikasi,
                uraianBerkas: arsip.uraianBerkas,
                nomorSuratOriginal: arsip.nomorSuratOriginal,
                tanggalSuratOriginal: arsip.tanggalSuratOriginal,
                perihalOriginal: arsip.perihalOriginal,
                kurunWaktu: arsip.kurunWaktu,
                jumlah: arsip.jumlah,
            })
            .from(arsipTerjaga)
            .innerJoin(arsip, and(
                eq(arsipTerjaga.arsipId, arsip.id),
                eq(arsip.unitKerjaId, arsipTerjaga.unitKerjaId),
            ))
            .where(and(...conditions))
            .orderBy(arsipTerjaga.kategoriTerjaga, arsipTerjaga.tanggalPenetapan)
            .limit(2000);

        // Group by kategori for the report
        const grouped: Record<string, typeof results> = {};
        for (const item of results) {
            const kat = item.kategoriTerjaga;
            if (!grouped[kat]) grouped[kat] = [];
            grouped[kat].push(item);
        }

        return {
            unitKerjaId,
            tahun: tahun || new Date().getFullYear(),
            tanggalLaporan: new Date().toISOString().split('T')[0],
            totalArsipTerjaga: results.length,
            dataPerKategori: grouped,
            data: results,
        };
    }
}

export const arsipTerjagaService = new ArsipTerjagaService();
