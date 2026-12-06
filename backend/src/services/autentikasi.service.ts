import { db } from '../config/database.js';
import { autentikasi } from '../db/schema/autentikasi.js';
import { arsipElektronik } from '../db/schema/arsip-elektronik.js';
import { fileAttachments } from '../db/schema/file-attachments.js';
import { eq, desc, and, gte, lte, inArray, isNull, sql } from 'drizzle-orm';
import { memuatTeks } from '../utils/cari-teks.js';
import { ConflictError, ValidationError } from '../utils/errors.js';
import { CreateAutentikasi, QueryAutentikasi } from '../validators/schemas.js';
import crypto from 'node:crypto';
import { blobStorageService } from './blob-storage.service.js';
import { auditLogService, type CriticalAuditContext } from './audit-log.service.js';
import { Readable } from 'node:stream';
import { requireImmutableObjectGeneration } from '../storage/locator.js';
import { loadPdfKit } from '../utils/lazy-libraries.js';
import { jedaTiapBaris } from './export-pdf-tabel.js';
import {
    durableFinalObjectService,
    type FinalObjectWrite,
} from './durable-final-object.service.js';
import recordAccessService, { readRefKey, type RecordUser } from './record-access.service.js';

function withoutPrivateLocator<T extends Record<string, any>>(record: T) {
    const {
        fileLampiran,
        fileLampiranObjectGeneration: _fileLampiranObjectGeneration,
        fileLampiranSha256: _fileLampiranSha256,
        fileLampiranSizeBytes: _fileLampiranSizeBytes,
        ...safe
    } = record;
    return { ...safe, hasPdf: Boolean(fileLampiran) };
}

export class AutentikasiService {
    async findParentArsipIds(itemArsipIds: string[]): Promise<string[]> {
        const rows = await db.select({ arsipId: arsipElektronik.arsipId })
            .from(arsipElektronik)
            .where(inArray(arsipElektronik.id, itemArsipIds));
        return [...new Set(rows.map((row: { arsipId: string }) => row.arsipId))];
    }

    async create(
        data: CreateAutentikasi & { userId: string },
        auditContext: CriticalAuditContext,
    ) {
        const uniqueItemIds = [...new Set(data.itemArsipIds)];
        if (uniqueItemIds.length !== data.itemArsipIds.length) {
            throw new ValidationError('Item arsip autentikasi tidak boleh duplikat');
        }

        let finalWrite: FinalObjectWrite | null = null;
        let claimedAutentikasiId: string | null = null;
        let finalized = false;
        try {
            const newAutentikasi = await db.transaction(async (tx: any) => {
                const [inserted] = await tx.insert(autentikasi).values({
                    nomorBeritaAcara: data.nomorBeritaAcara,
                    tanggalAutentikasi: data.tanggalAutentikasi,
                    kegiatan: data.kegiatan,
                    dilakukanOleh: data.userId,
                    jabatanPenandaTangan: data.jabatanPenandaTangan,
                    tempatDilakukan: data.tempatDilakukan,
                    jumlahArsip: uniqueItemIds.length,
                }).returning();
                if (!inserted) throw new Error('Autentikasi gagal dibuat');

                const eligibleItems = await tx.select({ id: arsipElektronik.id })
                    .from(arsipElektronik)
                    .innerJoin(fileAttachments, eq(fileAttachments.id, arsipElektronik.fileAttachmentId))
                    .where(and(
                        inArray(arsipElektronik.id, uniqueItemIds),
                        isNull(arsipElektronik.autentikasiId),
                        eq(arsipElektronik.statusVerifikasi, 'verified'),
                        eq(arsipElektronik.immutable, true),
                        eq(fileAttachments.storageAccess, 'private'),
                        eq(fileAttachments.integrityStatus, 'verified'),
                        eq(fileAttachments.malwareScanStatus, 'clean'),
                    ))
                    .for('update');
                if (eligibleItems.length !== uniqueItemIds.length) {
                    throw new ConflictError(
                        'Arsip harus terverifikasi, tidak dapat diubah, bersih dari malware, dan lolos pemeriksaan integritas',
                    );
                }

                const linkedItems = await tx.update(arsipElektronik)
                    .set({ autentikasiId: inserted.id, updatedAt: new Date() })
                    .where(and(
                        inArray(arsipElektronik.id, uniqueItemIds),
                        isNull(arsipElektronik.autentikasiId),
                        eq(arsipElektronik.statusVerifikasi, 'verified'),
                        eq(arsipElektronik.immutable, true),
                    ))
                    .returning({ id: arsipElektronik.id });
                if (linkedItems.length !== uniqueItemIds.length) {
                    throw new ConflictError('Sebagian item arsip tidak ditemukan atau sudah diautentikasi');
                }
                return inserted;
            });
            claimedAutentikasiId = newAutentikasi.id;

            const pdfBuffer = await this.generateBeritaAcaraPdfBuffer(newAutentikasi.id, db);
            const fileName = this.pdfFileName(newAutentikasi.nomorBeritaAcara);
            finalWrite = await durableFinalObjectService.upload(newAutentikasi.id, {
                fileName,
                mimeType: 'application/pdf',
                buffer: pdfBuffer,
                folder: 'autentikasi',
            });
            const stored = finalWrite.stored;
            const uploadedObjectGeneration = requireImmutableObjectGeneration(
                stored.url,
                stored.generation,
            );

            return await db.transaction(async (tx: any) => {
                const [updated] = await tx.update(autentikasi)
                    .set({
                        fileLampiran: stored.url,
                        fileLampiranObjectGeneration: uploadedObjectGeneration,
                        fileLampiranSha256: crypto.createHash('sha256').update(pdfBuffer).digest('hex'),
                        fileLampiranSizeBytes: pdfBuffer.length,
                        updatedAt: new Date(),
                    })
                    .where(eq(autentikasi.id, newAutentikasi.id))
                    .returning();
                if (!updated) throw new Error('Locator PDF autentikasi gagal direkam');

                const safeResult = withoutPrivateLocator(updated);
                await auditLogService.logActionOrThrow({
                    ...auditContext,
                    action: 'create',
                    entityType: 'autentikasi',
                    entityId: updated.id,
                    changes: { after: safeResult },
                }, tx);

                finalized = true;
                return safeResult;
            });
        } catch (error) {
            await durableFinalObjectService.compensate(finalWrite, error);
            if (claimedAutentikasiId && !finalized && typeof (db as { execute?: unknown }).execute === 'function') {
                const orphanId = claimedAutentikasiId;
                await db.transaction(async (tx: any) => {
                    await tx.execute(sql`UPDATE arsip_elektronik SET autentikasi_id = NULL, updated_at = now() WHERE autentikasi_id = ${orphanId}`);
                    await tx.execute(sql`DELETE FROM autentikasi WHERE id = ${orphanId} AND file_lampiran IS NULL`);
                }).catch(() => undefined);
            }
            throw error;
        }
    }

    async findAll(query: QueryAutentikasi) {
        const { page = 1, limit = 20, search, tanggalDari, tanggalSampai } = query;
        const offset = (page - 1) * limit;

        const whereClause = and(
            search ? memuatTeks(autentikasi.nomorBeritaAcara, search) : undefined,
            tanggalDari ? gte(autentikasi.tanggalAutentikasi, tanggalDari) : undefined,
            tanggalSampai ? lte(autentikasi.tanggalAutentikasi, tanggalSampai) : undefined,
        );

        const [data, [countResult]] = await Promise.all([
            db.query.autentikasi.findMany({
                where: whereClause,
                with: {
                    petugas: {
                        columns: {
                            id: true,
                            name: true,
                            nip: true,
                            jabatan: true,
                        }
                    }
                },
                limit,
                offset,
                orderBy: [desc(autentikasi.createdAt)],
            }),
            db.select({ count: sql<number>`count(*)` })
                .from(autentikasi)
                .where(whereClause),
        ]);

        return {
            data: data.map(item => withoutPrivateLocator(item)),
            total: Number(countResult.count),
            page,
            totalPages: Math.ceil(Number(countResult.count) / limit),
        };
    }

    private async checkParentIdsReadable(parentIds: string[], user: RecordUser): Promise<boolean> {
        if (parentIds.length === 0) return true;
        if (typeof recordAccessService.checkOwnerBatch === 'function') {
            const accessMap = await recordAccessService.checkOwnerBatch(
                user,
                parentIds.map((arsipId) => ({ entityType: 'arsip' as const, entityId: arsipId })),
                db,
            );
            return parentIds.every((arsipId) => accessMap.get(`arsip:${arsipId.toLowerCase()}`)?.allowed === true);
        }
        for (const arsipId of parentIds) {
            const access = await recordAccessService.check(user, 'arsip', arsipId, db);
            if (!access.allowed) return false;
        }
        return true;
    }

    private async allParentArchivesReadable(id: string, user?: RecordUser): Promise<boolean> {
        if (!user) return true;
        const rows = await db.select({ arsipId: arsipElektronik.arsipId })
            .from(arsipElektronik)
            .where(eq(arsipElektronik.autentikasiId, id));
        if (rows.length === 0) return true;
        const parentIds = [...new Set(rows.map((row) => row.arsipId))];
        return this.checkParentIdsReadable(parentIds, user);
    }

    async findById(id: string, user?: RecordUser) {
        const result = await db.query.autentikasi.findFirst({
            where: eq(autentikasi.id, id),
            with: {
                petugas: {
                    columns: {
                        id: true,
                        name: true,
                        nip: true,
                        jabatan: true,
                    }
                },
                itemArsip: {
                    with: {
                        arsip: { columns: { extractedText: false } }
                    }
                }
            }
        });
        if (!result) return null;
        if (user) {
            const parentIds = [...new Set((result.itemArsip || []).map((item: any) => item.arsipId).filter(Boolean))] as string[];
            if (!(await this.checkParentIdsReadable(parentIds, user))) {
                return null;
            }
        }
        return withoutPrivateLocator(result);
    }

    async getPdfStream(id: string, auditContext: CriticalAuditContext, user?: RecordUser) {
        if (user && !(await this.allParentArchivesReadable(id, user))) return null;
        const [record] = await db.select({
            locator: autentikasi.fileLampiran,
            objectGeneration: autentikasi.fileLampiranObjectGeneration,
            expectedSha256: autentikasi.fileLampiranSha256,
            expectedSizeBytes: autentikasi.fileLampiranSizeBytes,
            nomorBeritaAcara: autentikasi.nomorBeritaAcara,
        })
            .from(autentikasi)
            .where(eq(autentikasi.id, id))
            .limit(1);
        if (!record?.locator || !record.expectedSha256 || !record.expectedSizeBytes) return null;

        const MAX_AUTENTIKASI_PDF_BYTES = 10 * 1024 * 1024;
        if (record.expectedSizeBytes <= 0 || record.expectedSizeBytes > MAX_AUTENTIKASI_PDF_BYTES) {
            throw new Error('Stored autentikasi PDF size exceeds allowed limit');
        }
        const objectGeneration = requireImmutableObjectGeneration(
            record.locator,
            record.objectGeneration,
        );
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error('Stored autentikasi PDF download timed out')), 30_000);
        timer.unref?.();
        let stream: NodeJS.ReadableStream | undefined;
        try {
            const download = await blobStorageService.downloadFile(record.locator, {
                generation: objectGeneration || undefined,
                abortSignal: controller.signal,
            });
            if (!download) return null;
            stream = download.stream;
            if (download.mimeType !== 'application/pdf') {
                throw new Error('Stored autentikasi object is not a PDF');
            }
            const chunks: Buffer[] = [];
            let total = 0;
            for await (const chunk of download.stream) {
                const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                total += bytes.length;
                if (total > record.expectedSizeBytes || total > MAX_AUTENTIKASI_PDF_BYTES) {
                    throw new Error('Stored autentikasi PDF size mismatch');
                }
                chunks.push(bytes);
            }
            const buffer = Buffer.concat(chunks);
            const actualSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
            if (buffer.length !== record.expectedSizeBytes || actualSha256 !== record.expectedSha256) {
                throw new Error('Stored autentikasi PDF integrity mismatch');
            }

            await auditLogService.logActionOrThrow({
                ...auditContext,
                action: 'download',
                entityType: 'autentikasi',
                entityId: id,
                changes: {
                    sha256: actualSha256,
                    sizeBytes: buffer.length,
                },
            });
            return {
                stream: Readable.from([buffer]),
                mimeType: 'application/pdf',
                fileName: this.pdfFileName(record.nomorBeritaAcara),
            };
        } finally {
            clearTimeout(timer);
            if (stream && typeof (stream as any).destroy === 'function' && !(stream as any).readableEnded) {
                (stream as any).destroy();
            }
        }
    }

    async generateBeritaAcaraPdfBuffer(id: string, tx: any = db): Promise<Buffer> {
        const data = await tx.query.autentikasi.findFirst({
            where: eq(autentikasi.id, id),
            with: {
                petugas: true,
                itemArsip: {
                    with: {
                        arsip: { columns: { nomorBerkas: true, uraianBerkas: true, tahun: true } }
                    }
                }
            }
        });

        if (!data) throw new Error('Autentikasi not found');

        const PDFDocument = await loadPdfKit();
        const doc = new PDFDocument({ size: 'A4', margin: 50 });
        const chunks: Buffer[] = [];
        const completed = new Promise<Buffer>((resolve, reject) => {
            doc.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);
        });

        // --- PDF CONTENT START ---

        // KOP SURAT (Simple Text for now, ideally Image)
        doc.font('Helvetica-Bold').fontSize(14).text('KEMENTERIAN AGRARIA DAN TATA RUANG/', { align: 'center' });
        doc.text('BADAN PERTANAHAN NASIONAL', { align: 'center' });
        doc.fontSize(12).text(data.tempatDilakukan || 'KANTOR PERTANAHAN', { align: 'center' });
        doc.moveDown();
        doc.lineWidth(2).moveTo(50, doc.y).lineTo(545, doc.y).stroke();
        doc.moveDown(2);

        // JUDUL
        doc.font('Helvetica-Bold').fontSize(12).text('BERITA ACARA', { align: 'center' });
        doc.text('AUTENTIKASI ARSIP HASIL ALIH MEDIA', { align: 'center' });
        doc.font('Helvetica').fontSize(10).text(`Nomor: ${data.nomorBeritaAcara}`, { align: 'center' });
        doc.moveDown(2);

        // BODY
        const tanggal = new Date(data.tanggalAutentikasi).toLocaleDateString('id-ID', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        });

        doc.font('Helvetica').fontSize(11).text('Pada hari ini ', { continued: true })
            .font('Helvetica-Bold').text(tanggal)
            .font('Helvetica').text(', bertempat di ')
            .font('Helvetica-Bold').text(data.tempatDilakukan || 'Kantor Pertanahan')
            .font('Helvetica').text(', telah dilakukan autentikasi arsip hasil alih media (digitalisasi) sebagaimana tercantum dalam daftar terlampir.');

        doc.moveDown();
        doc.text('Pelaksanaan autentikasi ini dilakukan untuk menjamin bahwa arsip hasil alih media tersebut sesuai dengan aslinya.');

        doc.moveDown(2);

        // SIGNATURES
        doc.text('Demikian Berita Acara ini dibuat untuk dipergunakan sebagaimana mestinya.', { align: 'justify' });
        doc.moveDown(3);

        const signatureY = doc.y;

        // Left side (Petugas)
        doc.text('Dibuat oleh,', 50, signatureY, { align: 'left', width: 200 });
        doc.text(data.petugas?.jabatan || 'Arsiparis', 50, signatureY + 15, { align: 'left', width: 200 });
        doc.moveDown(4);
        doc.text(`(${data.petugas?.name || '.........................'})`, 50, doc.y, { align: 'left', width: 200 });
        doc.text(`NIP. ${data.petugas?.nip || '.........................'}`, 50, doc.y + 15, { align: 'left', width: 200 });

        // Right side (Pejabat - Manual/Placeholder for now as we only have one user in schema)
        // Usually, known via 'jabatanPenandaTangan' or similar
        doc.text('Mengetahui,', 300, signatureY, { align: 'center', width: 240 });
        doc.text(data.jabatanPenandaTangan || 'Kepala Kantor', 300, signatureY + 15, { align: 'center', width: 240 });
        doc.moveDown(4);
        doc.text('( ....................................... )', 300, doc.y, { align: 'center', width: 240 });

        // --- LAMPIRAN (LIST ARSIP) ---
        doc.addPage();
        doc.font('Helvetica-Bold').fontSize(12).text('DAFTAR ARSIP HASIL ALIH MEDIA', { align: 'center' });
        doc.fontSize(10).text(`Lampiran Berita Acara Nomor: ${data.nomorBeritaAcara}`, { align: 'center' });
        doc.moveDown(2);

        // Table Header
        const tableTop = doc.y;
        const colNo = 40;
        const colKode = 80; // Kode Klasifikasi / No Berkas
        const colUraian = 200;
        const colTahun = 450;
        const colKet = 500;

        doc.fontSize(10).text('No', 50, tableTop);
        doc.text('Nomor Berkas', 80, tableTop);
        doc.text('Uraian Arsip', 200, tableTop);
        doc.text('Tahun', 450, tableTop);
        doc.lineWidth(1).moveTo(50, tableTop + 15).lineTo(545, tableTop + 15).stroke();

        let y = tableTop + 20;
        for (const [index, item] of data.itemArsip.entries()) {
            await jedaTiapBaris(index);
            if (y > 750) {
                doc.addPage();
                y = 50;
            }
            const arsip = item.arsip; // joined data

            doc.font('Helvetica').fontSize(10);
            doc.text(`${index + 1}`, 50, y);
            doc.text(arsip?.nomorBerkas || '-', 80, y);
            doc.text((arsip?.uraianBerkas || '-').substring(0, 50), 200, y, { width: 240 });
            doc.text(`${arsip?.tahun || '-'}`, 450, y);

            y += 20;
        }

        doc.end();
        return completed;
    }

    private pdfFileName(nomorBeritaAcara: string): string {
        const safeNumber = nomorBeritaAcara
            .normalize('NFKC')
            .replace(/[^a-zA-Z0-9._-]/g, '_')
            .replace(/_+/g, '_')
            .slice(0, 160);
        return `BA_Autentikasi_${safeNumber || 'arsip'}.pdf`;
    }
}

export const autentikasiService = new AutentikasiService();
