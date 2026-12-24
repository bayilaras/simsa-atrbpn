// backend/src/services/dosir-tautan.service.ts
//
// Tautan dosir ke alur surat (rangkaian) dan berkas arsip.
//
// Tautan hanya mengelompokkan; tautan tidak memberi hak baca. Setiap baris
// diperiksa ulang untuk pembacanya: alur surat lewat tingkat akses rangkaian,
// berkas arsip lewat pemeriksaan akses rekaman. Baris yang tidak terbaca tampil
// sebagai "Dikecualikan" tanpa id, kode, judul, atau nomor.
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../config/database.js';
import {
    arsip,
    dosirArsip,
    dosirRangkaian,
    rangkaianAnggota,
    rangkaianSurat,
    storageLocations,
    unitKerja,
} from '../db/schema/index.js';
import { ConflictError } from '../utils/errors.js';
import type { RecordUnitScope } from '../utils/record-unit-scope.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import { resolveKonteksBaca } from './access/visibility-spec.js';
import { findAccessibleDosir } from './dosir.service.js';
import { evaluasiTierDanAnggotaBatch, type PenggunaDaftar, type TingkatBacaRangkaian } from './rangkaian-daftar.service.js';
import { judulRangkaianTampil } from './rangkaian-judul.js';
import { LABEL_DIKECUALIKAN, tingkatAksesRangkaian } from './rangkaian-read.service.js';
import { readRefKey, recordAccessService, type ReadAccessResult, type ReadRef } from './record-access.service.js';

/** Batas baris per daftar tautan satu dosir. */
export const BATAS_TAUTAN_DOSIR = 200;

export const PESAN_DOSIR_TERTUTUP_TAMBAH = 'Dosir yang sudah ditutup atau diarsipkan tidak dapat ditambah tautan.';
export const PESAN_DOSIR_TERTUTUP_LEPAS = 'Dosir yang sudah ditutup atau diarsipkan tidak dapat dilepas tautannya.';
export const PESAN_ALUR_SUDAH_DIGABUNG = 'Alur surat ini sudah digabung ke alur surat lain. Tautkan alur surat tujuannya.';

export interface TautanTersamar {
    masked: true;
    label: typeof LABEL_DIKECUALIKAN;
    addedAt: Date;
}

export interface TautanRangkaianDosir {
    masked: false;
    id: string;
    kode: string;
    judul: string;
    status: string;
    tahun: number;
    unitPengolahId: string | null;
    unitPengolahNama: string | null;
    /** Berkas arsip dari alur surat ini; hanya terisi bila arsipnya boleh dibaca pembaca. */
    arsipId: string | null;
    nomorBerkas: string | null;
    addedAt: Date;
    notes: string | null;
}

export interface TautanArsipDosir {
    masked: false;
    id: string;
    nomorBerkas: string | null;
    uraianBerkas: string | null;
    tahun: number;
    kodeKlasifikasi: string | null;
    unitKerjaId: string;
    storageLocationId: string | null;
    lokasiSimpan: { id: string; kode: string | null; nama: string | null } | null;
    rangkaianId: string | null;
    addedAt: Date;
    notes: string | null;
}

const tersamar = (addedAt: Date): TautanTersamar => ({ masked: true, label: LABEL_DIKECUALIKAN, addedAt });

function dosirTerbuka(status: string | null | undefined): boolean {
    return !status || status === 'open';
}

export const dosirTautanService = {
    /**
     * Alur surat yang tertaut ke dosir. null: dosir tidak ada atau di luar
     * cakupan unit pemanggil.
     */
    async listRangkaian(
        dosirId: string,
        unitScope: RecordUnitScope,
        user: PenggunaDaftar,
    ): Promise<Array<TautanRangkaianDosir | TautanTersamar> | null> {
        const dosir = await findAccessibleDosir(dosirId, unitScope);
        if (!dosir) return null;

        const barisMentah = await db
            .select({
                id: dosirRangkaian.rangkaianId,
                addedAt: dosirRangkaian.addedAt,
                notes: dosirRangkaian.notes,
                kode: rangkaianSurat.kode,
                judul: rangkaianSurat.judul,
                status: rangkaianSurat.status,
                tahun: rangkaianSurat.tahun,
                unitPencatatId: rangkaianSurat.unitPencatatId,
                unitPengolahId: rangkaianSurat.unitPengolahId,
                unitPengolahNama: unitKerja.name,
                indukSuratMasukId: rangkaianAnggota.suratMasukId,
                indukSuratKeluarId: rangkaianAnggota.suratKeluarId,
                arsipId: arsip.id,
                nomorBerkas: arsip.nomorBerkas,
            })
            .from(dosirRangkaian)
            .innerJoin(rangkaianSurat, eq(rangkaianSurat.id, dosirRangkaian.rangkaianId))
            .leftJoin(unitKerja, eq(unitKerja.id, rangkaianSurat.unitPengolahId))
            .leftJoin(rangkaianAnggota, and(
                eq(rangkaianAnggota.rangkaianId, rangkaianSurat.id),
                eq(rangkaianAnggota.peran, 'induk'),
            ))
            .leftJoin(arsip, eq(arsip.rangkaianId, rangkaianSurat.id))
            .where(eq(dosirRangkaian.dosirId, dosirId))
            .orderBy(desc(dosirRangkaian.addedAt), dosirRangkaian.rangkaianId)
            .limit(BATAS_TAUTAN_DOSIR);
        // Satu baris per alur surat, walau join induk mengembalikan lebih dari satu baris.
        const baris = [...new Map(barisMentah.map((row) => [row.id, row])).values()];
        if (baris.length === 0) return [];

        // Satu konteks baca untuk tingkat akses, induk, dan setiap pemeriksaan di daftar ini.
        const ctx = await resolveKonteksBaca(user, db);
        const { tingkat } = await evaluasiTierDanAnggotaBatch(
            user,
            ctx,
            baris.filter((row) => row.status !== 'digabung').map((row) => ({ id: row.id, unit_pencatat_id: row.unitPencatatId })),
            db,
        );
        // Alur yang sudah digabung dinilai pada ujung rantai gabungnya, sama dengan halaman detailnya.
        for (const row of baris) {
            if (row.status !== 'digabung') continue;
            tingkat.set(row.id, (await tingkatAksesRangkaian(user, row.id, db, ctx)) as TingkatBacaRangkaian);
        }
        const terbuka = baris.filter((row) => (tingkat.get(row.id) ?? null) !== null);

        const indukRef = new Map<string, ReadRef>();
        for (const row of terbuka) {
            if (row.indukSuratMasukId) indukRef.set(row.id, { type: 'surat_masuk', id: row.indukSuratMasukId });
            else if (row.indukSuratKeluarId) indukRef.set(row.id, { type: 'surat_keluar', id: row.indukSuratKeluarId });
        }
        const aksesInduk: Map<string, ReadAccessResult> = indukRef.size
            ? await recordAccessService.checkMany(user, [...indukRef.values()], db, ctx)
            : new Map();
        const indukTerbaca = (rangkaianId: string) => {
            const ref = indukRef.get(rangkaianId);
            const hasil = ref ? aksesInduk.get(readRefKey(ref)) : undefined;
            return Boolean(hasil?.allowed) && !hasil?.masked;
        };

        const arsipIds = terbuka.map((row) => row.arsipId).filter((id): id is string => Boolean(id));
        const aksesArsip = await recordAccessService.checkOwnerBatch(
            user,
            arsipIds.map((entityId) => ({ entityType: 'arsip' as const, entityId })),
        );
        const arsipTerbaca = (arsipId: string | null) => {
            if (!arsipId) return false;
            const hasil = aksesArsip.get(`arsip:${arsipId}`);
            return Boolean(hasil?.exists && hasil.allowed);
        };

        return baris.map((row) => {
            if ((tingkat.get(row.id) ?? null) === null) return tersamar(row.addedAt);
            const arsipBoleh = arsipTerbaca(row.arsipId);
            return {
                masked: false,
                id: row.id,
                kode: row.kode,
                judul: judulRangkaianTampil(row.kode, row.judul, !indukTerbaca(row.id)),
                status: row.status,
                tahun: row.tahun,
                unitPengolahId: row.unitPengolahId,
                unitPengolahNama: row.unitPengolahNama,
                arsipId: arsipBoleh ? row.arsipId : null,
                nomorBerkas: arsipBoleh ? row.nomorBerkas : null,
                addedAt: row.addedAt,
                notes: row.notes,
            };
        });
    },

    /**
     * Tautkan alur surat ke dosir. null: dosir tidak terjangkau, atau alur
     * surat tidak ada atau tidak terbaca pemanggil (dijawab sama).
     */
    async addRangkaian(
        dosirId: string,
        rangkaianId: string,
        notes: string | undefined,
        unitScope: RecordUnitScope,
        user: PenggunaDaftar,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
            const dosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
            if (!dosir) return null;
            if (!dosirTerbuka(dosir.status)) throw new ConflictError(PESAN_DOSIR_TERTUTUP_TAMBAH);

            const [rangkaian] = await tx
                .select({ id: rangkaianSurat.id, status: rangkaianSurat.status })
                .from(rangkaianSurat)
                .where(eq(rangkaianSurat.id, rangkaianId))
                .limit(1);
            if (!rangkaian) return null;
            if (!(await tingkatAksesRangkaian(user, rangkaianId, tx))) return null;
            // Diperiksa setelah akses, agar status tidak terbaca oleh yang tidak berhak.
            if (rangkaian.status === 'digabung') throw new ConflictError(PESAN_ALUR_SUDAH_DIGABUNG);

            const [link] = await tx.insert(dosirRangkaian).values({
                dosirId,
                rangkaianId,
                addedBy: user.id || null,
                notes: notes || null,
            }).returning();
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'dosir',
                    entityId: dosirId,
                    changes: { rangkaianLinked: { rangkaianId, notes: notes || null } },
                }, tx);
            }
            return link;
        });
    },

    /** Lepas alur surat dari dosir. Tautan ke alur surat yang tidak terbaca pemanggil dijawab sama dengan "tidak tertaut". */
    async removeRangkaian(
        dosirId: string,
        rangkaianId: string,
        unitScope: RecordUnitScope,
        user: PenggunaDaftar,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
            const dosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
            if (!dosir) return null;
            if (!dosirTerbuka(dosir.status)) throw new ConflictError(PESAN_DOSIR_TERTUTUP_LEPAS);
            if (!(await tingkatAksesRangkaian(user, rangkaianId, tx))) return null;

            const [deleted] = await tx
                .delete(dosirRangkaian)
                .where(and(eq(dosirRangkaian.dosirId, dosirId), eq(dosirRangkaian.rangkaianId, rangkaianId)))
                .returning({ dosirId: dosirRangkaian.dosirId });
            if (!deleted) return null;
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'dosir',
                    entityId: dosirId,
                    changes: { rangkaianUnlinked: { rangkaianId } },
                }, tx);
            }
            return { success: true };
        });
    },

    /** Berkas arsip yang tertaut ke dosir. null: dosir tidak ada atau di luar cakupan unit pemanggil. */
    async listArsip(
        dosirId: string,
        unitScope: RecordUnitScope,
        user: PenggunaDaftar,
    ): Promise<Array<TautanArsipDosir | TautanTersamar> | null> {
        const dosir = await findAccessibleDosir(dosirId, unitScope);
        if (!dosir) return null;

        const baris = await db
            .select({
                id: dosirArsip.arsipId,
                addedAt: dosirArsip.addedAt,
                notes: dosirArsip.notes,
                nomorBerkas: arsip.nomorBerkas,
                uraianBerkas: arsip.uraianBerkas,
                tahun: arsip.tahun,
                kodeKlasifikasi: arsip.kodeKlasifikasi,
                unitKerjaId: arsip.unitKerjaId,
                storageLocationId: arsip.storageLocationId,
                lokasiKode: storageLocations.code,
                lokasiNama: storageLocations.name,
                rangkaianId: arsip.rangkaianId,
            })
            .from(dosirArsip)
            .innerJoin(arsip, eq(arsip.id, dosirArsip.arsipId))
            .leftJoin(storageLocations, eq(storageLocations.id, arsip.storageLocationId))
            .where(eq(dosirArsip.dosirId, dosirId))
            .orderBy(desc(dosirArsip.addedAt), dosirArsip.arsipId)
            .limit(BATAS_TAUTAN_DOSIR);
        if (baris.length === 0) return [];

        const akses = await recordAccessService.checkOwnerBatch(
            user,
            baris.map((row) => ({ entityType: 'arsip' as const, entityId: row.id })),
        );

        return baris.map((row) => {
            const hasil = akses.get(`arsip:${row.id}`);
            if (!hasil?.exists || !hasil.allowed) return tersamar(row.addedAt);
            return {
                masked: false,
                id: row.id,
                nomorBerkas: row.nomorBerkas,
                uraianBerkas: row.uraianBerkas,
                tahun: row.tahun,
                kodeKlasifikasi: row.kodeKlasifikasi,
                unitKerjaId: row.unitKerjaId,
                storageLocationId: row.storageLocationId,
                lokasiSimpan: row.storageLocationId
                    ? { id: row.storageLocationId, kode: row.lokasiKode, nama: row.lokasiNama }
                    : null,
                rangkaianId: row.rangkaianId,
                addedAt: row.addedAt,
                notes: row.notes,
            };
        });
    },

    /**
     * Tautkan berkas arsip ke dosir. null: dosir tidak terjangkau, atau arsip
     * tidak ada atau tidak boleh dibaca pemanggil (dijawab sama).
     */
    async addArsip(
        dosirId: string,
        arsipId: string,
        notes: string | undefined,
        unitScope: RecordUnitScope,
        user: PenggunaDaftar,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
            const dosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
            if (!dosir) return null;
            if (!dosirTerbuka(dosir.status)) throw new ConflictError(PESAN_DOSIR_TERTUTUP_TAMBAH);

            const akses = await recordAccessService.check(user, 'arsip', arsipId, tx);
            if (!akses.exists || !akses.allowed) return null;

            const [link] = await tx.insert(dosirArsip).values({
                dosirId,
                arsipId,
                addedBy: user.id || null,
                notes: notes || null,
            }).returning();
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'dosir',
                    entityId: dosirId,
                    changes: { arsipLinked: { arsipId, notes: notes || null } },
                }, tx);
            }
            return link;
        });
    },

    /** Lepas berkas arsip dari dosir. Tautan ke arsip yang tidak terbaca pemanggil dijawab sama dengan "tidak tertaut". */
    async removeArsip(
        dosirId: string,
        arsipId: string,
        unitScope: RecordUnitScope,
        user: PenggunaDaftar,
        auditContext?: CriticalAuditContext,
    ) {
        return db.transaction(async (tx) => {
            const dosir = await findAccessibleDosir(dosirId, unitScope, tx, true);
            if (!dosir) return null;
            if (!dosirTerbuka(dosir.status)) throw new ConflictError(PESAN_DOSIR_TERTUTUP_LEPAS);

            const akses = await recordAccessService.check(user, 'arsip', arsipId, tx);
            if (!akses.exists || !akses.allowed) return null;

            const [deleted] = await tx
                .delete(dosirArsip)
                .where(and(eq(dosirArsip.dosirId, dosirId), eq(dosirArsip.arsipId, arsipId)))
                .returning({ dosirId: dosirArsip.dosirId });
            if (!deleted) return null;
            if (auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'dosir',
                    entityId: dosirId,
                    changes: { arsipUnlinked: { arsipId } },
                }, tx);
            }
            return { success: true };
        });
    },
};
