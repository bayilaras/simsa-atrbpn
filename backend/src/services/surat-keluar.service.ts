import { db } from '../config/database';
import { suratKeluar, NewSuratKeluar, SuratKeluar, suratMasuk } from '../db/schema';
import { eq, and, desc, sql, gte, lte, or, isNull, inArray, getTableColumns } from 'drizzle-orm';
import { cocokTeksCari, memuatTeks } from '../utils/cari-teks.js';
import { ConflictError, DatabaseError, ValidationError } from '../utils/errors';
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
import { denganRetryDeadlock } from '../utils/deadlock-retry.js';
import { pastikanBelumBerubah } from '../utils/versi-rekaman.js';
import type { TindakLanjutInput } from '../validators/schemas.js';
import { afterSuratKeluarChanged, afterSuratKeluarInsert } from './rangkaian/tindak-lanjut.hook.js';
import {
    guardSuratKeluarMutation,
    identitasSuratKeluarDikunciBerkas,
    recordSuratKeluarMutationAudit,
} from './rangkaian/surat-keluar-mutation.guard.js';
import { ALASAN_NOMOR_PINDAH_TAHUN, kunciTemplatBilaPindahTahun, pindahUrutanTahun, tentukanNomorUrut } from './surat-nomor-urut.js';
import recordAccessService, { readRefKey, type RecordUser } from './record-access.service.js';
import { resolveKonteksBaca, visibleSql, type KonteksBaca } from './access/visibility-spec.js';
import { ARSIP_KOLOM_DAFTAR, SURAT_KELUAR_KOLOM_DAFTAR } from './access/kolom-rekaman.js';
import { urutanDaftarSuratSql } from './urutan-daftar-surat.js';
import type { UrutanDaftarSurat } from './urutan-daftar-surat.constants.js';

export interface SuratKeluarFilters {
    unitKerjaId?: string | null;
    tahun?: number;
    tanggalDari?: string;
    tanggalSampai?: string;
    naskahDinas?: string;
    status?: 'draft' | 'dikirim' | 'arsip';
    klasifikasiFasilitatif?: string;
    klasifikasiSubstantif?: string;
    search?: string;
    /** menunggu_saya: menunggu keputusan pembaca; draft_saya: buatan pembaca yang belum diajukan. */
    persetujuan?: 'menunggu_saya' | 'draft_saya';
    urutan?: UrutanDaftarSurat;
    page?: number;
    limit?: number;
    /** Legacy outgoing rows are treated as Terbatas until reclassified. */
    securityClassifications?: string[] | null;
    /** Bila diisi, balasanUntuk hanya dikirim bila pembaca boleh membaca surat sumber. */
    pembaca?: RecordUser;
}

/**
 * Kolom daftar dan detail surat: semua kolom selain penanda impor (0055), yang
 * hanya dibaca kueri daftar kerja Perlu Dilengkapi. Dihitung saat dipakai.
 */
function kolomBacaSuratKeluar() {
    const { diimporAt: _penandaImpor, ...kolom } = { ...getTableColumns(suratKeluar) };
    return kolom;
}

function kolomDaftarSuratKeluar() {
    return {
        ...SURAT_KELUAR_KOLOM_DAFTAR,
        hasFile: sql<boolean>`(${suratKeluar.filePath} IS NOT NULL AND btrim(${suratKeluar.filePath}) <> '')`,
    };
}

// UUID surat masuk sumber hanya untuk pembaca surat itu, sama dengan detail.
// isBalasan menjaga badge "Balasan" di daftar tanpa membuka UUID.
function kolomDaftarPembaca(ctx: KonteksBaca) {
    const sumberTerbaca = visibleSql(ctx, { type: 'surat_masuk', alias: 'bsm' }, 'read');
    return {
        ...kolomDaftarSuratKeluar(),
        balasanUntuk: sql<string | null>`CASE WHEN EXISTS (
            SELECT 1 FROM surat_masuk bsm WHERE bsm.id = ${suratKeluar.balasanUntuk} AND ${sumberTerbaca}
        ) THEN ${suratKeluar.balasanUntuk} END`,
        isBalasan: sql<boolean>`${suratKeluar.balasanUntuk} IS NOT NULL`,
    };
}

type CreateSuratKeluarInput = Omit<NewSuratKeluar, 'noUrut' | 'tahun'> & {
    tahun?: number;
    /** No. Urut yang diminta; tanpa nilai, nomor tertinggi + 1 di unit dan tahun itu. */
    noUrut?: number | null;
    numberingMode?: 'auto' | 'manual';
    tindakLanjut?: TindakLanjutInput;
    actor?: RecordUser | null;
};

export type UpdateSuratKeluarInput = Partial<SuratKeluar> & {
    alasan?: string;
    /** updatedAt the edit form loaded; a different stored value is a 409. */
    expectedUpdatedAt?: Date;
};

export class SuratKeluarService {
    async findAll(filters: SuratKeluarFilters) {
        const { unitKerjaId, tahun, tanggalDari, tanggalSampai, naskahDinas, status, klasifikasiFasilitatif, klasifikasiSubstantif, search, persetujuan, urutan, page = 1, limit = 20, securityClassifications, pembaca } = filters;
        const offset = (page - 1) * limit;

        const conditions = [
            // Baris lama bisa ber-is_deleted NULL; hanya TRUE yang berarti terhapus.
            sql`${suratKeluar.isDeleted} IS NOT TRUE`,
        ];
        if (securityClassifications !== undefined && securityClassifications !== null) {
            conditions.push(securityClassifications.length > 0
                ? inArray(
                    sql<string>`lower(coalesce(${suratKeluar.klasifikasiKeamanan}, 'terbatas'))`,
                    securityClassifications,
                )
                : sql`false`);
        }

        // Only filter by unitKerjaId when provided (super_admin sees all)
        if (unitKerjaId !== null && unitKerjaId !== undefined) {
            conditions.push(eq(suratKeluar.unitKerjaId, unitKerjaId));
        }

        if (tahun) {
            conditions.push(eq(suratKeluar.tahun, tahun));
        }
        if (tanggalDari) {
            conditions.push(gte(suratKeluar.tanggalSurat, tanggalDari));
        }
        if (tanggalSampai) {
            conditions.push(lte(suratKeluar.tanggalSurat, tanggalSampai));
        }
        if (naskahDinas) {
            conditions.push(eq(suratKeluar.naskahDinas, naskahDinas));
        }
        if (status === 'arsip') {
            conditions.push(eq(suratKeluar.isArchived, true));
        } else if (status === 'dikirim') {
            conditions.push(
                eq(suratKeluar.approvalStatus, 'approved'),
                sql`${suratKeluar.isArchived} IS NOT TRUE`,
            );
        } else if (status === 'draft') {
            conditions.push(
                sql`coalesce(${suratKeluar.approvalStatus}, 'draft') in ('draft', 'pending', 'rejected')`,
                sql`${suratKeluar.isArchived} IS NOT TRUE`,
            );
        }
        if (klasifikasiFasilitatif) {
            conditions.push(memuatTeks(suratKeluar.klasifikasiFasilitatif, klasifikasiFasilitatif, { pekaHuruf: true }));
        }
        if (klasifikasiSubstantif) {
            conditions.push(memuatTeks(suratKeluar.klasifikasiSubstantif, klasifikasiSubstantif, { pekaHuruf: true }));
        }
        if (search && search.trim()) {
            conditions.push(
                or(
                    cocokTeksCari(suratKeluar.perihal, search),
                    cocokTeksCari(suratKeluar.nomorSurat, search),
                    cocokTeksCari(suratKeluar.kepada, search)
                )!
            );
        }
        if (persetujuan) {
            // Tanpa identitas pembaca penyaring ini tidak menghasilkan baris.
            const pembacaId = pembaca?.id;
            if (!pembacaId) {
                conditions.push(sql`false`);
            } else if (persetujuan === 'menunggu_saya') {
                conditions.push(
                    eq(suratKeluar.approvalStatus, 'pending'),
                    eq(suratKeluar.currentApproverId, pembacaId),
                    sql`${suratKeluar.isArchived} IS NOT TRUE`,
                );
            } else {
                conditions.push(
                    sql`coalesce(${suratKeluar.approvalStatus}, 'draft') in ('draft', 'rejected')`,
                    eq(suratKeluar.createdBy, pembacaId),
                    sql`${suratKeluar.isArchived} IS NOT TRUE`,
                );
            }
        }

        const whereClause = and(...conditions);
        const [countResult, konteksBaca] = await Promise.all([
            db
                .select({ count: sql<number>`count(*)::int` })
                .from(suratKeluar)
                .where(whereClause),
            pembaca ? resolveKonteksBaca(pembaca, db) : Promise.resolve(null),
        ]);

        const count = countResult?.[0]?.count ?? 0;

        const kolom = {
            ...(konteksBaca ? kolomDaftarPembaca(konteksBaca) : kolomDaftarSuratKeluar()),
            // Nama unit pemilik untuk kolom Unit Kerja pada tampilan semua unit.
            // Rujukan baris luar ditulis lengkap: kolom di sql pilihan satu tabel ditulis Drizzle tanpa nama tabel.
            unitKerjaNama: sql<string | null>`(SELECT uk.name FROM unit_kerja uk WHERE uk.id = surat_keluar.unit_kerja_id)`,
        };
        const data = await db
            .select(kolom)
            .from(suratKeluar)
            .where(whereClause)
            .orderBy(...urutanDaftarSuratSql(suratKeluar, urutan))
            .limit(limit)
            .offset(offset);

        return {
            data: await hydrateSuratRuleSelections(db, data || [], 'keluar'),
            pagination: {
                page,
                limit,
                total: count,
                totalPages: Math.ceil(count / limit) || 1,
            },
        };
    }

    /**
     * Ambil kolom 'isi' `linkDokumen` hanya bagi baris surat keluar yang lolos
     * pemeriksaan akses baca per-rekaman (`checkMany`).
     */
    async tautanDokumenTerbaca(ids: string[], pembaca?: RecordUser): Promise<Map<string, string>> {
        const hasil = new Map<string, string>();
        if (!pembaca || ids.length === 0) return hasil;
        const akses = await recordAccessService.checkMany(
            pembaca,
            ids.map((id) => ({ type: 'surat_keluar' as const, id })),
            db,
        );
        const diizinkan = ids.filter((id) => akses.get(readRefKey({ type: 'surat_keluar', id }))?.allowed === true);
        if (diizinkan.length === 0) return hasil;
        const rows = await db
            .select({ id: suratKeluar.id, linkDokumen: suratKeluar.linkDokumen })
            .from(suratKeluar)
            .where(and(inArray(suratKeluar.id, diizinkan), sql`${suratKeluar.isDeleted} IS NOT TRUE`));
        for (const row of rows) {
            if (row.linkDokumen) hasil.set(row.id, row.linkDokumen);
        }
        return hasil;
    }

    async findById(id: string, unitScope: RecordUnitScope) {
        const [result] = await db
            .select(kolomBacaSuratKeluar())
            .from(suratKeluar)
            .where(and(
                scopedRecordByIdWhere(
                    suratKeluar.id,
                    id,
                    suratKeluar.unitKerjaId,
                    unitScope,
                ),
                or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted)),
            ))
            .limit(1);

        return result ? (await hydrateSuratRuleSelections(db, [result], 'keluar'))[0] : null;
    }

    async createImported(data: CreateSuratKeluarInput, auditContext: CriticalAuditContext, options: SuratImportOptions = {}) {
        return this.create(data, auditContext, undefined, undefined, options);
    }

    /** The identity createImported checks under the unit lock; throws when the row cannot have one. */
    importIdentityKey(data: CreateSuratKeluarInput): SuratImportIdentityKey {
        const { tahun } = resolveSuratCalendar({ tahun: data.tahun, tanggalSurat: data.tanggalSurat, naskahDinas: data.naskahDinas });
        return suratImportIdentityKey('keluar', { ...data, tahun });
    }

    /** Advisory bulk lookup; createImported stays the authority. */
    async existingImportIdentities(keys: SuratImportIdentityKey[]): Promise<boolean[]> {
        return existingSuratImportIdentities(db, 'keluar', keys);
    }

    /** Sinkron import: the letters each identity matches, with the source fields it may change. update() stays the authority. */
    async importMatches(keys: SuratImportIdentityKey[]): Promise<SuratImportMatch[][]> {
        return matchSuratImportIdentities(db, 'keluar', keys, {
            perihal: suratKeluar.perihal, tanggalSurat: suratKeluar.tanggalSurat, sifatSurat: suratKeluar.sifatSurat,
            linkDokumen: suratKeluar.linkDokumen, naskahDinas: suratKeluar.naskahDinas,
            // Compared with the source, never written by an import.
            kepada: suratKeluar.kepada,
        });
    }

    async create(
        data: CreateSuratKeluarInput,
        auditContext?: CriticalAuditContext,
        clientBlobClaim?: ClaimClientBlobUpload,
        attachment?: RegisterSuratAttachmentData,
        importOptions?: SuratImportOptions,
    ) {
        const { numberingMode: requestedNumberingMode, tindakLanjut: tindakLanjutInput, actor, noUrut: noUrutDiminta, ...recordData } = data;
        // Pemanggil layanan langsung yang masih memakai balasanUntuk dipetakan ke relasi 'balasan'.
        const tindakLanjut: TindakLanjutInput | undefined = tindakLanjutInput
            ?? (recordData.balasanUntuk
                ? { jenis: 'surat_masuk', suratId: recordData.balasanUntuk, jenisRelasi: 'balasan' }
                : undefined);
        const requestedNomorSurat = recordData.nomorSurat?.trim() || '';
        // Missing intent fails safe as automatic. Only an explicit `manual` flag
        // may make a client-provided number authoritative, so stale previews from
        // older clients can never be silently persisted as legal numbers.
        const numberingMode = requestedNumberingMode || 'auto';
        if (numberingMode === 'auto' && requestedNomorSurat) {
            throw new ValidationError(
                'Nomor preview tidak boleh dikirim pada mode penomoran otomatis.',
            );
        }
        if (numberingMode === 'manual' && !requestedNomorSurat) {
            throw new ValidationError('Nomor surat wajib diisi pada mode manual.');
        }

        const calendar = resolveSuratCalendar({
            tahun: recordData.tahun,
            tanggalSurat: recordData.tanggalSurat,
            naskahDinas: recordData.naskahDinas,
        });
        const tahun = calendar.tahun;
        const importIdentity = importOptions ? suratImportIdentityWhere('keluar', this.importIdentityKey(recordData)) : undefined;
        if (
            attachment
            && (
                !recordData.filePath
                || normalizeBlobLocator(recordData.filePath) !== normalizeBlobLocator(attachment.locator)
            )
        ) {
            throw new ValidationError('Registrasi lampiran tidak sesuai dengan bitstream surat keluar.');
        }
        if (clientBlobClaim && !attachment) {
            throw new ConflictError('Lease unggahan Blob harus disertai registrasi lampiran.');
        }
        const preparedAttachment = attachment
            ? await fileAttachmentService.prepareExisting(attachment, {
                clientBlobClaim,
                expectedPurpose: 'surat_keluar',
            })
            : undefined;

        try {
            // C-4: seluruh transaksi diulang pada 40P01/40001; prepareExisting di atas
            // tetap di luar agar percobaan ulang tidak mengulang efek eksternal.
            const result = await denganRetryDeadlock(() => db.transaction(async (tx) => {
                // The unit template row is the numbering mutex. Unlike locking
                // the last surat row, this also serializes an empty sequence.
                const templates = await settingsService.lockSuratTemplates(tx, recordData.unitKerjaId);
                if (importIdentity) {
                    assertImportConnected(importOptions);
                    const [existing] = await tx.select({ id: suratKeluar.id }).from(suratKeluar).where(importIdentity).limit(1);
                    assertImportConnected(importOptions);
                    if (existing) throw new DuplicateSuratImportError();
                }
                // No. Urut yang diminta (formulir atau sumber impor) diperiksa
                // di bawah kunci templat yang sama dengan max+1.
                const noUrut = await tentukanNomorUrut(tx, 'keluar', recordData.unitKerjaId, tahun, noUrutDiminta, {
                    lanjutBilaTerpakai: Boolean(importOptions),
                });
                const generatedNomorSurat = settingsService.generateSuratNumber(
                    templates.keluarFormat,
                    {
                        noUrut,
                        tahun,
                        bulan: calendar.bulan,
                        unitKerja: recordData.unitKerjaId,
                        naskahDinas: recordData.naskahDinas || undefined,
                    },
                );
                const nomorSurat = numberingMode === 'manual'
                    ? requestedNomorSurat
                    : generatedNomorSurat;

                assertImportConnected(importOptions);
                const ruleSelection = await prepareSuratRuleSelection(tx, 'keluar', recordData);
                const [inserted] = await tx
                    .insert(suratKeluar)
                    .values({
                        ...recordData,
                        ...ruleSelection,
                        // balasan_untuk diisi layanan tindak lanjut (hanya balasan same-unit).
                        balasanUntuk: null,
                        asalNaskah: tindakLanjut ? 'tindak_lanjut' : (recordData.asalNaskah ?? null),
                        // Direct service callers and older API clients receive
                        // the same safe, explicit default as the current form.
                        klasifikasiKeamanan: recordData.klasifikasiKeamanan || 'biasa',
                        nomorSurat,
                        noUrut,
                        tahun,
                        // 0055: hanya impor yang mengisi penanda; formulir selalu NULL, apa pun isi input.
                        diimporAt: importOptions ? sql`now()` : null,
                    })
                    .returning();

                if (clientBlobClaim) {
                    await clientBlobUploadService.claimWithExecutor(
                        tx,
                        clientBlobClaim,
                        'surat_keluar',
                        inserted.id,
                    );
                }

                if (preparedAttachment) {
                    await fileAttachmentService.insertPrepared({
                        ...preparedAttachment,
                        entityId: inserted.id,
                        entityType: 'surat_keluar',
                    }, tx);
                }

                // Rangkaian: anggota + relasi + terima implisit. Status surat masuk
                // TIDAK lagi di-flip saat draft; diturunkan saat approve (§8).
                const tindakLanjutHasil = await afterSuratKeluarInsert(tx, {
                    user: actor ?? null,
                    inserted: { id: inserted.id, unitKerjaId: inserted.unitKerjaId },
                    tindakLanjut,
                    audit: auditContext,
                });
                const tersimpan = { ...inserted, balasanUntuk: tindakLanjutHasil?.balasanUntuk ?? null };

                if (auditContext) {
                    await auditLogService.logActionOrThrow({
                        ...auditContext,
                        action: 'create',
                        entityType: 'surat_keluar',
                        entityId: inserted.id,
                        changes: {
                            after: {
                                nomorSurat: inserted.nomorSurat,
                                perihal: inserted.perihal,
                                sifatSurat: inserted.sifatSurat,
                                unitKerjaId: inserted.unitKerjaId,
                                klasifikasiItemId: inserted.klasifikasiItemId,
                                jraItemId: inserted.jraItemId,
                                balasanUntuk: tersimpan.balasanUntuk,
                                asalNaskah: tersimpan.asalNaskah,
                                tindakLanjut: tindakLanjut ?? null,
                            },
                        },
                    }, tx);
                }

                await srikandiBusinessProducer.suratKeluarCreated(tx, {
                    id: inserted.id,
                    unitKerjaId: inserted.unitKerjaId,
                    nomorSurat: inserted.nomorSurat,
                    tanggalSurat: inserted.tanggalSurat,
                    perihal: inserted.perihal,
                    counterpart: inserted.kepada,
                    createdAt: inserted.createdAt,
                }, auditContext?.userId || recordData.createdBy || undefined);

                return (await hydrateSuratRuleSelections(tx, [tersimpan], 'keluar'))[0];
            }));

            return result;
        } catch (error: any) {
            if (error.code === '40001' || error.code === '40P01') {
                throw new DatabaseError('Terjadi konflik saat membuat nomor urut surat. Silakan coba lagi.');
            }
            throw error;
        }
    }

    async update(
        id: string,
        data: UpdateSuratKeluarInput,
        unitScope: RecordUnitScope,
        clientBlobClaim?: ClaimClientBlobUpload,
        auditContext?: CriticalAuditContext,
        attachment?: RegisterSuratAttachmentData,
        /** Extra audit detail, such as the values before a sinkron import. */
        auditDetails?: Record<string, unknown>,
    ) {
        const conditions = [
            scopedRecordByIdWhere(
                suratKeluar.id,
                id,
                suratKeluar.unitKerjaId,
                unitScope,
            ),
            or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted))!,
            or(eq(suratKeluar.isArchived, false), isNull(suratKeluar.isArchived))!,
            inArray(suratKeluar.approvalStatus, ['draft', 'rejected']),
        ];
        if (
            attachment
            && (
                !data.filePath
                || normalizeBlobLocator(data.filePath) !== normalizeBlobLocator(attachment.locator)
            )
        ) {
            throw new ValidationError('Registrasi lampiran tidak sesuai dengan bitstream surat keluar.');
        }
        if (clientBlobClaim && !attachment) {
            throw new ConflictError('Lease unggahan Blob harus disertai registrasi lampiran.');
        }
        const preparedAttachment = attachment
            ? await fileAttachmentService.prepareExisting(attachment, {
                clientBlobClaim,
                expectedPurpose: 'surat_keluar',
            })
            : undefined;
        return denganRetryDeadlock(() => db.transaction(async (tx) => {
            const { alasan, expectedUpdatedAt, ...patch } = data;
            // Tanggal ke tahun lain memindahkan surat ke urutan tahun itu; kunci
            // templat unit lebih dulu, urutan kunci yang sama dengan create().
            const templatTerkunci = await kunciTemplatBilaPindahTahun(tx, 'keluar', and(...conditions)!, patch.tanggalSurat);
            const perluBaris = expectedUpdatedAt !== undefined || patch.tanggalSurat !== undefined || hasSuratRuleSelection(patch);
            const current = perluBaris
                ? (await tx.select().from(suratKeluar).where(and(...conditions)).limit(1).for('update'))[0]
                : undefined;
            if (perluBaris && !current) return undefined;
            if (current) pastikanBelumBerubah(current.updatedAt, expectedUpdatedAt);
            const ruleSelection = await prepareSuratRuleSelection(tx, 'keluar', patch, current);
            // Pindah tahun: No. Urut berikutnya di tahun baru; nomor surat buatan template ikut dibuat ulang.
            const pindah = current ? await pindahUrutanTahun(tx, 'keluar', current, patch, templatTerkunci) : null;
            if (pindah?.sesudah.nomorSurat && await identitasSuratKeluarDikunciBerkas(tx, id)) {
                delete pindah.sesudah.nomorSurat;
                delete pindah.sebelum.nomorSurat;
            }
            const guard = await guardSuratKeluarMutation(tx, {
                suratKeluarId: id,
                perubahan: patch,
                alasan,
                audit: auditContext,
                ...(pindah?.sesudah.nomorSurat
                    ? { perubahanOtomatis: { nomorSurat: pindah.sesudah.nomorSurat }, alasanOtomatis: ALASAN_NOMOR_PINDAH_TAHUN }
                    : {}),
            });
            const [result] = await tx
                .update(suratKeluar)
                .set({ ...patch, ...ruleSelection, ...pindah?.sesudah, updatedAt: new Date() })
                .where(and(...conditions))
                .returning();

            if (result && clientBlobClaim) {
                await clientBlobUploadService.claimWithExecutor(
                    tx,
                    clientBlobClaim,
                    'surat_keluar',
                    result.id,
                );
            }
            if (result && preparedAttachment) {
                await fileAttachmentService.insertPrepared({
                    ...preparedAttachment,
                    entityId: result.id,
                    entityType: 'surat_keluar',
                }, tx);
            }
            if (result && auditContext) {
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'update',
                    entityType: 'surat_keluar',
                    entityId: id,
                    changes: {
                        ...auditDetails,
                        // Pindah tahun: No. Urut dan tahun lama di samping yang baru.
                        ...(pindah ? { before: { ...(auditDetails?.before as Record<string, unknown> | undefined), ...pindah.sebelum } } : {}),
                        after: {
                            nomorSurat: result.nomorSurat,
                            tanggalSurat: result.tanggalSurat,
                            perihal: result.perihal,
                            kepada: result.kepada,
                            naskahDinas: result.naskahDinas,
                            sifatSurat: result.sifatSurat,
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
            if (result) {
                await recordSuratKeluarMutationAudit(tx, guard, id, auditContext);
                await afterSuratKeluarChanged(tx, id, auditContext);
            }
            return result ? (await hydrateSuratRuleSelections(tx, [result], 'keluar'))[0] : result;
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
                suratKeluar.id,
                id,
                suratKeluar.unitKerjaId,
                unitScope,
            ),
            or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted))!,
            or(eq(suratKeluar.isArchived, false), isNull(suratKeluar.isArchived))!,
            inArray(suratKeluar.approvalStatus, ['draft', 'rejected']),
        ];
        return denganRetryDeadlock(() => db.transaction(async (tx) => {
            const guard = await guardSuratKeluarMutation(tx, {
                suratKeluarId: id,
                perubahan: 'hapus',
                alasan: options.alasan,
                audit: auditContext,
            });
            const [result] = await tx
                .update(suratKeluar)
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
                    entityType: 'surat_keluar',
                    entityId: id,
                    changes: {
                        before: { isDeleted: false, nomorSurat: result.nomorSurat, perihal: result.perihal },
                        after: { isDeleted: true, deletedBy: deletedByUserId || null, alasan: options.alasan ?? null },
                    },
                }, tx);
            }
            if (result) {
                await recordSuratKeluarMutationAudit(tx, guard, id, auditContext);
                await afterSuratKeluarChanged(tx, id, auditContext);
            }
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
            .select({ noUrut: suratKeluar.noUrut })
            .from(suratKeluar)
            .where(and(
                eq(suratKeluar.unitKerjaId, unitKerjaId),
                eq(suratKeluar.tahun, calendar.tahun)
            ))
            .orderBy(desc(suratKeluar.noUrut))
            .limit(1);

        const nextNumber = (lastSurat?.noUrut || 0) + 1;
        const templates = await settingsService.getSuratTemplates(unitKerjaId);
        return {
            nextNumber,
            // A No. Urut typed on the form is the number the template will use.
            nomorSurat: settingsService.generateSuratNumber(templates.keluarFormat, {
                noUrut: normalized.noUrut ?? nextNumber,
                tahun: calendar.tahun,
                bulan: calendar.bulan,
                unitKerja: unitKerjaId,
                naskahDinas: normalized.naskahDinas || undefined,
            }),
            template: templates.keluarFormat,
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
        // Mirror dashboard pattern: conditionally apply unitKerjaId filter
        const conditions = [
            sql`${suratKeluar.isDeleted} IS NOT TRUE`,
            ...(unitKerjaId !== null ? [eq(suratKeluar.unitKerjaId, unitKerjaId)] : []),
            ...(tahun ? [eq(suratKeluar.tahun, tahun)] : []),
            ...(securityClassifications !== undefined && securityClassifications !== null
                ? [securityClassifications.length > 0
                    ? inArray(
                        sql<string>`lower(coalesce(${suratKeluar.klasifikasiKeamanan}, 'terbatas'))`,
                        securityClassifications,
                    )
                    : sql`false`]
                : []),
        ];

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const stats = await db
            .select({
                total: sql<number>`count(*)::int`,
                diarsipkan: sql<number>`count(*) filter (where ${suratKeluar.isArchived} = true)::int`,
            })
            .from(suratKeluar)
            .where(whereClause);

        return stats[0];
    }

    // Get source surat masuk yang dibalas oleh surat keluar ini
    async getSourceSuratMasuk(suratKeluarId: string, unitScope: RecordUnitScope) {
        const sk = await this.findById(suratKeluarId, unitScope);
        if (!sk || !sk.balasanUntuk) return null;

        const [sourceSurat] = await db
            .select()
            .from(suratMasuk)
            .where(and(
                eq(suratMasuk.id, sk.balasanUntuk),
                eq(suratMasuk.unitKerjaId, sk.unitKerjaId),
                or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted)),
            ))
            .limit(1);

        return sourceSurat || null;
    }

    // Get full detail with linked data
    async findByIdWithLinks(id: string, unitScope: RecordUnitScope) {
        const surat = await this.findById(id, unitScope);
        if (!surat) return null;

        const { arsip } = await import('../db/schema');
        const [sourceRows, arsipRows] = await Promise.all([
            surat.balasanUntuk
                ? db
                    .select()
                    .from(suratMasuk)
                    .where(and(
                        eq(suratMasuk.id, surat.balasanUntuk),
                        eq(suratMasuk.unitKerjaId, surat.unitKerjaId),
                        or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted)),
                    ))
                    .limit(1)
                : Promise.resolve([]),
            db
                .select(ARSIP_KOLOM_DAFTAR)
                .from(arsip)
                .where(and(
                    eq(arsip.sourceSuratId, id),
                    eq(arsip.jenisArsip, 'keluar'),
                    eq(arsip.unitKerjaId, surat.unitKerjaId),
                ))
                .limit(1),
        ]);

        return {
            ...surat,
            sourceSuratMasuk: sourceRows[0] || null,
            arsipEntry: arsipRows[0] || null,
        };
    }

    /** Id arsip hasil pengarsipan surat ini; hak baca arsip diperiksa pemanggil. */
    async findArsipId(id: string): Promise<string | null> {
        const { arsip } = await import('../db/schema');
        const [row] = await db
            .select({ id: arsip.id })
            .from(arsip)
            .where(and(eq(arsip.sourceSuratId, id), eq(arsip.jenisArsip, 'keluar')))
            .limit(1);
        return row?.id ?? null;
    }
}

export const suratKeluarService = new SuratKeluarService();

