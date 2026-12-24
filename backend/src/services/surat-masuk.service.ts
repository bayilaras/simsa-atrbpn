import { db } from '../config/database';
import { suratMasuk, NewSuratMasuk, SuratMasuk } from '../db/schema';
import { eq, and, desc, asc, like, sql, gte, lte, or, isNull, getTableColumns } from 'drizzle-orm';
import { cocokTeksCari } from '../utils/cari-teks.js';
import { ConflictError, DatabaseError } from '../utils/errors';
import { pastikanTanggalDiterima } from './tanggal-diterima.js';
import { denganRetryDeadlock } from '../utils/deadlock-retry.js';
import { pastikanBelumBerubah } from '../utils/versi-rekaman.js';
import { createLogger } from '../utils/logger';
import {
    scopedRecordByIdWhere,
    type RecordUnitScope,
} from '../utils/record-unit-scope.js';
import auditLogService, { type CriticalAuditContext } from './audit-log.service.js';
import { srikandiBusinessProducer } from './srikandi-producer.service.js';
import {
    clientBlobUploadService,
    normalizeBlobLocator,
    type ClaimClientBlobUpload,
} from './client-blob-upload.service.js';
import fileAttachmentService, {
    type RegisterSuratAttachmentData,
} from './file-attachment.service.js';
import { settingsService } from './settings.service.js';
import { hasSuratRuleSelection, hydrateSuratRuleSelections, prepareSuratRuleSelection } from './surat-rule-selection.service';
import {
    assertImportConnected, DuplicateSuratImportError, existingSuratImportIdentities, matchSuratImportIdentities, suratImportIdentityKey,
    suratImportIdentityWhere, type SuratImportIdentityKey, type SuratImportMatch, type SuratImportOptions,
} from './surat-import-identity.js';
import {
    resolveSuratCalendar,
    type SuratNumberContext,
    type SuratNumberPreview,
} from '../utils/surat-numbering.js';
import { afterSuratMasukInsert, afterSuratMasukMutation, guardSuratMasukMutation, identitasDikunciBerkas } from './rangkaian/tindak-lanjut.hook.js';
import type { DisposisiRoutingInput } from '../validators/schemas.js';
import type { RecordUser } from './record-access.service.js';
import { klasifikasiInSql, sifatKunciSql } from './access/visibility-spec.js';
import { SURAT_MASUK_KOLOM_DAFTAR, ARSIP_KOLOM_DAFTAR } from './access/kolom-rekaman.js';
import { sedangDiprosesSql, selesaiTanpaBalasanSql, syaratStatusTerhitungSql } from './surat-masuk-status-sql.js';
import { disposisiKeUnitSql, disposisiLabelSql } from './disposisi-filter.js';
import { urutanDaftarSuratSql } from './urutan-daftar-surat.js';
import type { AcuanTanggalSuratMasuk, UrutanDaftarSurat } from './urutan-daftar-surat.constants.js';
import { ALASAN_NOMOR_PINDAH_TAHUN, kunciTemplatBilaPindahTahun, pindahUrutanTahun, tentukanNomorUrut } from './surat-nomor-urut.js';

export type CreateSuratMasukInput = Omit<NewSuratMasuk, 'disposisi' | 'noUrut'> & {
    /** No. Agenda yang diminta; tanpa nilai, nomor tertinggi + 1 di unit dan tahun itu. */
    noUrut?: number | null;
    disposisi?: string[] | DisposisiRoutingInput | null;
    referensi?: { jenis: 'surat_keluar'; id: string };
    actor?: RecordUser | null;
};

/** A source row: its No. Agenda is kept when free, otherwise the next number is given. */
export type ImportedSuratMasuk = Omit<NewSuratMasuk, 'noUrut'> & { noUrut?: number | null };

export type UpdateSuratMasukInput = Partial<SuratMasuk> & {
    alasan?: string;
    /** updatedAt the edit form loaded; a different stored value is a 409. */
    expectedUpdatedAt?: Date;
};

export interface SuratMasukFilters {
    unitKerjaId?: string | null;
    tahun?: number;
    tanggalDari?: string;
    tanggalSampai?: string;
    jenisSurat?: string;
    sifatSurat?: string;
    status?: string;
    /** Label disposisi tanpa unit (mis. label Kabag). */
    disposisi?: string;
    /** Unit tujuan disposisi; lihat disposisiKeUnitSql. */
    disposisiUnitId?: string;
    search?: string;
    urutan?: UrutanDaftarSurat;
    /** tanggalDari/tanggalSampai menurut tanggal surat (bawaan) atau tanggal diterima. */
    acuanTanggal?: AcuanTanggalSuratMasuk;
    page?: number;
    limit?: number;
    /** null means all classes (super_admin); [] fails closed. */
    securityClassifications?: string[] | null;
}

const log = createLogger('SuratMasukService');

function securityClassificationCondition(classes: string[] | null | undefined) {
    return klasifikasiInSql(suratMasuk.sifatSurat, classes);
}

/**
 * Kolom daftar dan detail surat: semua kolom selain penanda impor (0055), yang
 * hanya dibaca kueri daftar kerja Perlu Dilengkapi. Dihitung saat dipakai.
 */
function kolomBacaSuratMasuk() {
    const { diimporAt: _penandaImpor, ...kolom } = { ...getTableColumns(suratMasuk) };
    return kolom;
}

export class SuratMasukService {
    async findAll(filters: SuratMasukFilters) {
        const { unitKerjaId, tahun, tanggalDari, tanggalSampai, jenisSurat, sifatSurat, status, disposisi, disposisiUnitId, search, urutan, acuanTanggal, page = 1, limit = 20, securityClassifications } = filters;
        const offset = (page - 1) * limit;

        // Build where conditions
        const conditions = [
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,  // Exclude soft-deleted records (NULL-safe)
        ];

        // Only filter by unitKerjaId when provided (super_admin sees all)
        if (unitKerjaId !== null && unitKerjaId !== undefined) {
            conditions.push(eq(suratMasuk.unitKerjaId, unitKerjaId));
        }
        const classificationCondition = securityClassificationCondition(securityClassifications);
        if (classificationCondition) conditions.push(classificationCondition);

        if (tahun) {
            conditions.push(eq(suratMasuk.tahun, tahun));
        }
        const kolomTanggal = acuanTanggal === 'diterima' ? suratMasuk.tanggalDiterima : suratMasuk.tanggalSurat;
        if (tanggalDari) {
            conditions.push(gte(kolomTanggal, tanggalDari));
        }
        if (tanggalSampai) {
            conditions.push(lte(kolomTanggal, tanggalSampai));
        }
        if (jenisSurat) {
            conditions.push(eq(suratMasuk.jenisSurat, jenisSurat));
        }
        if (sifatSurat) {
            // Nilai filter berupa kunci formulir ('sangat_segera'); sifat hasil
            // impor tersimpan seperti di sumber ('Sangat Segera', ' Biasa').
            conditions.push(eq(sifatKunciSql(suratMasuk.sifatSurat), sifatSurat));
        }
        if (status) {
            // belum_diproses dan sedang_diproses dihitung dari disposisi dan tindak lanjut.
            conditions.push(syaratStatusTerhitungSql(status) ?? eq(suratMasuk.status, status));
        }
        if (disposisi) {
            conditions.push(disposisiLabelSql(disposisi));
        }
        if (disposisiUnitId) {
            conditions.push(disposisiKeUnitSql(disposisiUnitId));
        }

        // Search across multiple fields using ILIKE (case-insensitive)
        if (search && search.trim()) {
            conditions.push(
                or(
                    cocokTeksCari(suratMasuk.perihal, search),
                    cocokTeksCari(suratMasuk.nomorSurat, search),
                    cocokTeksCari(suratMasuk.dari, search)
                )!
            );
        }

        // Get total count and data concurrently; proyeksi daftar membuang kolom isi.
        const whereClause = and(...conditions);
        const [countResult, data] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(suratMasuk)
                .where(whereClause),
            db
                .select({
                    ...SURAT_MASUK_KOLOM_DAFTAR,
                    hasFile: sql<boolean>`(${suratMasuk.filePath} IS NOT NULL AND btrim(${suratMasuk.filePath}) <> '')`,
                    // Penanda kuning di daftar: belum selesai, tetapi sudah didisposisikan atau ditindaklanjuti.
                    sedangDiproses: sql<boolean>`${sedangDiprosesSql()}`,
                    selesaiTanpaBalasan: sql<boolean>`${selesaiTanpaBalasanSql()}`,
                    // Rujukan baris luar ditulis lengkap: kolom di sql pilihan satu tabel ditulis Drizzle tanpa nama tabel.
                    unitKerjaNama: sql<string | null>`(SELECT uk.name FROM unit_kerja uk WHERE uk.id = surat_masuk.unit_kerja_id)`,
                })
                .from(suratMasuk)
                .where(whereClause)
                .orderBy(...urutanDaftarSuratSql(suratMasuk, urutan))
                .limit(limit)
                .offset(offset),
        ]);

        const count = countResult?.[0]?.count ?? 0;

        return {
            data: await hydrateSuratRuleSelections(db, data || [], 'masuk'),
            pagination: {
                page,
                limit,
                total: count,
                totalPages: Math.ceil(count / limit) || 1,
            },
        };
    }

    async findById(id: string, unitScope: RecordUnitScope) {
        const conditions = [
            scopedRecordByIdWhere(
                suratMasuk.id,
                id,
                suratMasuk.unitKerjaId,
                unitScope,
            ),
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,  // Exclude soft-deleted records (NULL-safe)
        ];

        const [result] = await db
            .select(kolomBacaSuratMasuk())
            .from(suratMasuk)
            .where(and(...conditions))
            .limit(1);

        return result ? (await hydrateSuratRuleSelections(db, [result], 'masuk'))[0] : null;
    }

    async createImported(data: ImportedSuratMasuk, auditContext: CriticalAuditContext, options: SuratImportOptions = {}) {
        return this.create(data as CreateSuratMasukInput, auditContext, undefined, undefined, options);
    }

    /** The identity createImported checks under the unit lock; throws when the row cannot have one. */
    importIdentityKey(data: Pick<NewSuratMasuk, 'unitKerjaId' | 'tahun' | 'nomorSurat' | 'tanggalSurat' | 'perihal' | 'dari'>): SuratImportIdentityKey {
        const { tahun } = resolveSuratCalendar({ tahun: data.tahun, tanggalSurat: data.tanggalSurat });
        return suratImportIdentityKey('masuk', { ...data, tahun });
    }

    /** Advisory bulk lookup; createImported stays the authority. */
    async existingImportIdentities(keys: SuratImportIdentityKey[]): Promise<boolean[]> {
        return existingSuratImportIdentities(db, 'masuk', keys);
    }

    /**
     * Sinkron import: the letters each identity matches, with the source fields it may change. update() stays the
     * authority. The sifat of a surat masuk is its security classification and is never changed by an import.
     */
    async importMatches(keys: SuratImportIdentityKey[]): Promise<SuratImportMatch[][]> {
        return matchSuratImportIdentities(db, 'masuk', keys, {
            perihal: suratMasuk.perihal, tanggalSurat: suratMasuk.tanggalSurat, jenisSurat: suratMasuk.jenisSurat,
            tanggalDiterima: suratMasuk.tanggalDiterima,
            // Compared with the source, never written by an import.
            dari: suratMasuk.dari,
        });
    }

    async create(
        input: CreateSuratMasukInput,
        auditContext?: CriticalAuditContext,
        clientBlobClaim?: ClaimClientBlobUpload,
        attachment?: RegisterSuratAttachmentData,
        importOptions?: SuratImportOptions,
    ) {
        const { disposisi: disposisiInput, referensi, actor, noUrut: noUrutDiminta, ...rest } = input;
        const routing = disposisiInput && !Array.isArray(disposisiInput) ? disposisiInput : undefined;
        // Label text[] hanya berisi label lama/Kabag; nama unit ditambahkan oleh distribute().
        const labels = Array.isArray(disposisiInput) ? disposisiInput : routing?.labelTambahan;
        const data = { ...rest, ...(labels ? { disposisi: labels } : {}) } as Omit<NewSuratMasuk, 'noUrut'>;
        const calendar = resolveSuratCalendar({
            tahun: data.tahun,
            tanggalSurat: data.tanggalSurat,
        });
        const tahun = calendar.tahun;
        pastikanTanggalDiterima(data.tanggalSurat, data.tanggalDiterima);
        const importIdentity = importOptions ? suratImportIdentityWhere('masuk', this.importIdentityKey(data)) : undefined;
        if (
            attachment
            && (
                !data.filePath
                || normalizeBlobLocator(data.filePath) !== normalizeBlobLocator(attachment.locator)
            )
        ) {
            throw new DatabaseError('Registrasi lampiran tidak sesuai dengan bitstream surat masuk.');
        }
        if (clientBlobClaim && !attachment) {
            throw new ConflictError('Lease unggahan Blob harus disertai registrasi lampiran.');
        }
        const preparedAttachment = attachment
            ? await fileAttachmentService.prepareExisting(attachment, {
                clientBlobClaim,
                expectedPurpose: 'surat_masuk',
            })
            : undefined;

        try {
            // C-4: seluruh transaksi diulang pada 40P01/40001; prepareExisting di atas
            // tetap di luar agar percobaan ulang tidak mengulang efek eksternal.
            const result = await denganRetryDeadlock(() => db.transaction(async (tx: any) => {
                // The unit template row is the numbering mutex. Unlike locking
                // the last surat row, this also serializes an empty sequence.
                const templates = await settingsService.lockSuratTemplates(tx, data.unitKerjaId);
                if (importIdentity) {
                    assertImportConnected(importOptions);
                    const [existing] = await tx.select({ id: suratMasuk.id }).from(suratMasuk).where(importIdentity).limit(1);
                    assertImportConnected(importOptions);
                    if (existing) throw new DuplicateSuratImportError();
                }
                // No. Agenda yang diminta (formulir atau sumber impor) diperiksa
                // di bawah kunci templat yang sama dengan max+1.
                const noUrut = await tentukanNomorUrut(tx, 'masuk', data.unitKerjaId, tahun, noUrutDiminta, {
                    lanjutBilaTerpakai: Boolean(importOptions),
                });
                const generatedNomorSurat = settingsService.generateSuratNumber(
                    templates.masukFormat,
                    {
                        noUrut,
                        tahun,
                        bulan: calendar.bulan,
                        unitKerja: data.unitKerjaId,
                    },
                );
                // Incoming letters usually carry an external identifier. Keep
                // an explicit number; the configured template is the durable
                // fallback for numberless registrations/imports.
                const nomorSurat = data.nomorSurat?.trim() || generatedNomorSurat;

                assertImportConnected(importOptions);
                const ruleSelection = await prepareSuratRuleSelection(tx, 'masuk', data);
                const [inserted] = await tx
                    .insert(suratMasuk)
                    // 0055 & §8: hanya impor yang mengisi penanda dan status lampau; formulir selalu memulai dari belum_dibalas.
                    .values({
                        ...data,
                        ...ruleSelection,
                        status: importOptions ? (data.status ?? 'belum_dibalas') : 'belum_dibalas',
                        nomorSurat,
                        noUrut,
                        tahun,
                        diimporAt: importOptions ? sql`now()` : null,
                    })
                    .returning();

                if (clientBlobClaim) {
                    await clientBlobUploadService.claimWithExecutor(
                        tx,
                        clientBlobClaim,
                        'surat_masuk',
                        inserted.id,
                    );
                }

                if (preparedAttachment) {
                    await fileAttachmentService.insertPrepared({
                        ...preparedAttachment,
                        entityId: inserted.id,
                        entityType: 'surat_masuk',
                    }, tx);
                }

                const registrasi = await afterSuratMasukInsert(tx, {
                    user: actor ?? null,
                    inserted: { id: inserted.id, unitKerjaId: inserted.unitKerjaId },
                    disposisi: routing,
                    referensi,
                    audit: auditContext,
                });
                const tersimpan = registrasi
                    ? (await tx.select().from(suratMasuk).where(eq(suratMasuk.id, inserted.id)).limit(1))[0]
                    : inserted;

                if (auditContext) {
                    await auditLogService.logActionOrThrow({
                        ...auditContext,
                        action: 'create',
                        entityType: 'surat_masuk',
                        entityId: inserted.id,
                        changes: {
                            after: {
                                nomorSurat: inserted.nomorSurat,
                                perihal: inserted.perihal,
                                unitKerjaId: inserted.unitKerjaId,
                                klasifikasiItemId: inserted.klasifikasiItemId,
                                jraItemId: inserted.jraItemId,
                                disposisiUnitIds: routing?.targets.map((t) => t.unitKerjaId) ?? null,
                                referensiSuratKeluarId: referensi?.id ?? null,
                            },
                        },
                    }, tx);
                }

                await srikandiBusinessProducer.suratMasukCreated(tx, {
                    id: inserted.id,
                    unitKerjaId: inserted.unitKerjaId,
                    nomorSurat: inserted.nomorSurat,
                    tanggalSurat: inserted.tanggalSurat,
                    perihal: inserted.perihal,
                    counterpart: inserted.dari,
                    createdAt: inserted.createdAt,
                }, auditContext?.userId || data.createdBy || undefined);

                return (await hydrateSuratRuleSelections(tx, [tersimpan], 'masuk'))[0];
            }));

            return result;
        } catch (error: any) {
            // Handle serialization/deadlock errors with a retry
            if (error.code === '40001' || error.code === '40P01') {
                throw new DatabaseError('Terjadi konflik saat membuat nomor urut surat. Silakan coba lagi.');
            }
            throw error;
        }
    }

    async update(
        id: string,
        data: UpdateSuratMasukInput,
        unitScope: RecordUnitScope,
        clientBlobClaim?: ClaimClientBlobUpload,
        auditContext?: CriticalAuditContext,
        attachment?: RegisterSuratAttachmentData,
        /** Extra audit detail, such as the values before a sinkron import. */
        auditDetails?: Record<string, unknown>,
    ) {
        const conditions = [
            scopedRecordByIdWhere(
                suratMasuk.id,
                id,
                suratMasuk.unitKerjaId,
                unitScope,
            ),
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,  // Never mutate soft-deleted records (NULL-safe)
            or(eq(suratMasuk.isArchived, false), isNull(suratMasuk.isArchived))!,
        ];
        if (
            attachment
            && (
                !data.filePath
                || normalizeBlobLocator(data.filePath) !== normalizeBlobLocator(attachment.locator)
            )
        ) {
            throw new DatabaseError('Registrasi lampiran tidak sesuai dengan bitstream surat masuk.');
        }
        if (clientBlobClaim && !attachment) {
            throw new ConflictError('Lease unggahan Blob harus disertai registrasi lampiran.');
        }
        const preparedAttachment = attachment
            ? await fileAttachmentService.prepareExisting(attachment, {
                clientBlobClaim,
                expectedPurpose: 'surat_masuk',
            })
            : undefined;

        // C-4: hanya transaksi yang diulang; prepareExisting dan unggahan rute tetap di luar.
        return denganRetryDeadlock(() => db.transaction(async (tx) => {
            const { alasan, expectedUpdatedAt, ...patch } = data;
            // Tanggal ke tahun lain memindahkan surat ke urutan tahun itu; kunci
            // templat unit lebih dulu, urutan kunci yang sama dengan create().
            const templatTerkunci = await kunciTemplatBilaPindahTahun(tx, 'masuk', and(...conditions)!, patch.tanggalSurat);
            // Baris dikunci sebelum guard (urutan tetap surat_masuk → rangkaian)
            // bila versi, tahun urutan, atau pilihan klasifikasi perlu dibaca.
            const tanggalBerubah = patch.tanggalSurat !== undefined || patch.tanggalDiterima !== undefined;
            const perluBaris = expectedUpdatedAt !== undefined || tanggalBerubah || hasSuratRuleSelection(patch);
            const current = perluBaris
                ? (await tx.select().from(suratMasuk).where(and(...conditions)).limit(1).for('update'))[0]
                : undefined;
            if (perluBaris && !current) return undefined;
            if (current) pastikanBelumBerubah(current.updatedAt, expectedUpdatedAt);
            if (current && tanggalBerubah) {
                pastikanTanggalDiterima(
                    patch.tanggalSurat ?? current.tanggalSurat,
                    patch.tanggalDiterima !== undefined ? patch.tanggalDiterima : current.tanggalDiterima,
                );
            }
            // Pindah tahun: No. Agenda berikutnya di tahun baru; nomor surat buatan
            // template ikut dibuat ulang, kecuali surat dalam berkas yang sudah
            // diberkaskan (nomornya dikunci, §5).
            const pindah = current ? await pindahUrutanTahun(tx, 'masuk', current, patch, templatTerkunci) : null;
            if (pindah?.sesudah.nomorSurat && await identitasDikunciBerkas(tx, id)) {
                delete pindah.sesudah.nomorSurat;
                delete pindah.sebelum.nomorSurat;
            }
            // G-LOCK: kunci surat_masuk → rangkaian sebelum UPDATE (T13-1). Nomor
            // surat yang dibuat ulang mengikuti aturan rangkaian yang sama.
            const guard = await guardSuratMasukMutation(tx, {
                suratMasukId: id, perubahan: patch, alasan, audit: auditContext,
                ...(pindah?.sesudah.nomorSurat
                    ? { perubahanOtomatis: { nomorSurat: pindah.sesudah.nomorSurat }, alasanOtomatis: ALASAN_NOMOR_PINDAH_TAHUN }
                    : {}),
            });
            const ruleSelection = await prepareSuratRuleSelection(tx, 'masuk', patch, current);
            const [result] = await tx
                .update(suratMasuk)
                .set({ ...patch, ...ruleSelection, ...pindah?.sesudah, updatedAt: new Date() })
                .where(and(...conditions))
                .returning();

            if (result && clientBlobClaim) {
                await clientBlobUploadService.claimWithExecutor(
                    tx,
                    clientBlobClaim,
                    'surat_masuk',
                    result.id,
                );
            }
            if (result && preparedAttachment) {
                await fileAttachmentService.insertPrepared({
                    ...preparedAttachment,
                    entityId: result.id,
                    entityType: 'surat_masuk',
                }, tx);
            }
            if (result && auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'surat_masuk',
                    entityId: id,
                    changes: {
                        ...auditDetails,
                        // Pindah tahun: No. Agenda dan tahun lama di samping yang baru.
                        ...(pindah ? { before: { ...(auditDetails?.before as Record<string, unknown> | undefined), ...pindah.sebelum } } : {}),
                        after: {
                            nomorSurat: result.nomorSurat,
                            tanggalSurat: result.tanggalSurat,
                            tanggalDiterima: result.tanggalDiterima,
                            perihal: result.perihal,
                            dari: result.dari,
                            sifatSurat: result.sifatSurat,
                            status: result.status,
                            disposisi: result.disposisi,
                            unitKerjaId: result.unitKerjaId,
                            fileOriginalName: result.fileOriginalName,
                            hasFile: Boolean(result.filePath),
                            ...(pindah ? { tahun: result.tahun, noUrut: result.noUrut } : {}),
                        },
                        fields: [...new Set([...Object.keys(patch), ...(pindah ? Object.keys(pindah.sesudah) : [])])],
                        ruleSelection,
                    },
                }, tx);
            }
            if (result) await afterSuratMasukMutation(tx, guard, id, auditContext);
            return result ? (await hydrateSuratRuleSelections(tx, [result], 'masuk'))[0] : result;
        }));
    }

    async delete(
        id: string,
        deletedByUserId: string | undefined,
        unitScope: RecordUnitScope,
        auditContext?: CriticalAuditContext,
        options: { alasan?: string } = {},
    ) {
        // Soft delete - mark as deleted instead of permanently removing
        const conditions = [
            scopedRecordByIdWhere(
                suratMasuk.id,
                id,
                suratMasuk.unitKerjaId,
                unitScope,
            ),
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,  // Keep deletedAt/deletedBy of an already deleted record intact
            or(eq(suratMasuk.isArchived, false), isNull(suratMasuk.isArchived))!,
        ];

        return denganRetryDeadlock(() => db.transaction(async (tx) => {
            // G-LOCK: kunci surat_masuk → rangkaian sebelum soft delete (T13-1).
            const guard = await guardSuratMasukMutation(tx, { suratMasukId: id, perubahan: 'hapus', alasan: options.alasan, audit: auditContext });
            const [result] = await tx
                .update(suratMasuk)
                .set({
                    isDeleted: true,
                    deletedAt: new Date(),
                    deletedBy: deletedByUserId || null,
                    updatedAt: new Date(),
                })
                .where(and(...conditions))
                .returning();

            if (result && auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'delete',
                    entityType: 'surat_masuk',
                    entityId: id,
                    changes: {
                        before: { isDeleted: false, nomorSurat: result.nomorSurat, perihal: result.perihal },
                        after: { isDeleted: true, deletedBy: deletedByUserId || null, alasan: options.alasan ?? null },
                    },
                }, tx);
            }
            if (result) await afterSuratMasukMutation(tx, guard, id, auditContext);
            return result;
        }));
    }

    async getNextNumber(
        unitKerjaId: string,
        context: SuratNumberContext | number = {},
    ): Promise<SuratNumberPreview> {
        const normalized = typeof context === 'number' ? { tahun: context } : context;
        const calendar = resolveSuratCalendar(normalized);

        const [lastSurat] = await db
            .select({ noUrut: suratMasuk.noUrut })
            .from(suratMasuk)
            .where(and(
                eq(suratMasuk.unitKerjaId, unitKerjaId),
                eq(suratMasuk.tahun, calendar.tahun)
            ))
            .orderBy(desc(suratMasuk.noUrut))
            .limit(1);

        const nextNumber = (lastSurat?.noUrut || 0) + 1;
        const templates = await settingsService.getSuratTemplates(unitKerjaId);
        return {
            nextNumber,
            // A No. Agenda typed on the form is the number the template will use.
            nomorSurat: settingsService.generateSuratNumber(templates.masukFormat, {
                noUrut: normalized.noUrut ?? nextNumber,
                tahun: calendar.tahun,
                bulan: calendar.bulan,
                unitKerja: unitKerjaId,
            }),
            template: templates.masukFormat,
            tahun: calendar.tahun,
            bulan: calendar.bulan,
            preview: true,
        };
    }

    async getStats(
        unitKerjaId: string | null,
        tahun?: number,
        securityClassifications?: string[] | null,
    ) {
        try {
            const classificationCondition = securityClassificationCondition(securityClassifications);
            const baseConditions = [
                or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!,
                ...(unitKerjaId !== null ? [eq(suratMasuk.unitKerjaId, unitKerjaId)] : []),
                ...(tahun ? [eq(suratMasuk.tahun, tahun)] : []),
                ...(classificationCondition ? [classificationCondition] : []),
            ];

            // One statement shares the visibility predicate and database
            // snapshot across every counter, using one connection/round trip.
            const [counts] = await db.select({
                total: sql<number>`count(*)::int`,
                belumDibalas: sql<number>`count(*) filter (where ${suratMasuk.status} = 'belum_dibalas')::int`,
                sudahDibalas: sql<number>`count(*) filter (where ${suratMasuk.status} = 'sudah_dibalas')::int`,
                // Bagian dari belumDibalas (syarat status yang sama), sehingga rinciannya selalu berjumlah sama.
                sedangDiproses: sql<number>`count(*) filter (where ${suratMasuk.status} = 'belum_dibalas' and ${sedangDiprosesSql()})::int`,
                diarsipkan: sql<number>`count(*) filter (where ${suratMasuk.isArchived} = true)::int`,
            }).from(suratMasuk).where(and(...baseConditions));

            const result = {
                total: counts?.total ?? 0,
                belumDibalas: counts?.belumDibalas ?? 0,
                sudahDibalas: counts?.sudahDibalas ?? 0,
                sedangDiproses: counts?.sedangDiproses ?? 0,
                diarsipkan: counts?.diarsipkan ?? 0,
            };

            return result;
        } catch (error) {
            log.error({ err: error }, 'Failed to fetch incoming letter statistics');
            throw error;
        }
    }

    // Get surat keluar yang merupakan balasan dari surat masuk ini
    async getBalasan(suratMasukId: string, unitKerjaId: string) {
        const { suratKeluar } = await import('../db/schema');

        const balasan = await db
            .select()
            .from(suratKeluar)
            .where(and(
                eq(suratKeluar.balasanUntuk, suratMasukId),
                eq(suratKeluar.unitKerjaId, unitKerjaId),
                or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted))!  // Exclude soft-deleted records (NULL-safe)
            ))
            .orderBy(desc(suratKeluar.createdAt))
            .limit(200);

        return balasan;
    }

    // Get all pending surat masuk (belum dibalas) for reply selection dropdown
    async getPendingForReply(
        unitKerjaId: string,
        securityClassifications?: string[] | null,
    ) {
        const classificationCondition = securityClassificationCondition(securityClassifications);
        const pending = await db
            .select({
                id: suratMasuk.id,
                nomorSurat: suratMasuk.nomorSurat,
                perihal: suratMasuk.perihal,
                tanggalSurat: suratMasuk.tanggalSurat,
                dari: suratMasuk.dari,
            })
            .from(suratMasuk)
            .where(and(
                eq(suratMasuk.unitKerjaId, unitKerjaId),
                ...(classificationCondition ? [classificationCondition] : []),
                eq(suratMasuk.status, 'belum_dibalas'),
                or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted))!  // Exclude soft-deleted records (NULL-safe)
            ))
            .orderBy(desc(suratMasuk.tanggalSurat))
            .limit(200);

        return pending;
    }

    // Get full detail with linked arsip info
    async findByIdWithLinks(id: string, unitScope: RecordUnitScope) {
        const surat = await this.findById(id, unitScope);
        if (!surat) return null;

        const { arsip } = await import('../db/schema');
        const [balasan, arsipRows] = await Promise.all([
            this.getBalasan(id, surat.unitKerjaId),
            db
                .select(ARSIP_KOLOM_DAFTAR)
                .from(arsip)
                .where(and(
                    eq(arsip.sourceSuratId, id),
                    eq(arsip.jenisArsip, 'masuk'),
                    eq(arsip.unitKerjaId, surat.unitKerjaId),
                ))
                .limit(1),
        ]);
        const [arsipEntry] = arsipRows;

        return {
            ...surat,
            balasan,
            arsipEntry: arsipEntry || null,
        };
    }

    /** Id arsip hasil pengarsipan surat ini; hak baca arsip diperiksa pemanggil. */
    async findArsipId(id: string): Promise<string | null> {
        const { arsip } = await import('../db/schema');
        const [row] = await db
            .select({ id: arsip.id })
            .from(arsip)
            .where(and(eq(arsip.sourceSuratId, id), eq(arsip.jenisArsip, 'masuk')))
            .limit(1);
        return row?.id ?? null;
    }
}

export const suratMasukService = new SuratMasukService();
