import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import PDFDocument from 'pdfkit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({
    db: null as any,
    blobs: new Map<string, { buffer: Buffer; mimeType: string; size: number; url: string; generation: string | null }>(),
}));

vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));

vi.mock('../services/blob-storage.service', () => ({
    blobStorageService: {
        getFile: vi.fn(async (url: string) => {
            const entry = holder.blobs.get(url);
            if (!entry) return null;
            return { url: entry.url, mimeType: entry.mimeType, size: entry.size, generation: entry.generation ?? undefined };
        }),
        downloadFile: vi.fn(async (url: string) => {
            const entry = holder.blobs.get(url);
            if (!entry) return null;
            return {
                stream: Readable.from([entry.buffer]),
                mimeType: entry.mimeType,
                size: entry.size,
            };
        }),
        uploadUntrustedFile: vi.fn(),
        deleteFile: vi.fn(),
    },
}));

vi.mock('../services/durable-final-object.service.js', () => ({
    durableFinalObjectService: {
        copy: vi.fn(async (_ownerId: string, opts: { sourceUrl: string; folder: string; fileName: string; mimeType: string }) => {
            const source = holder.blobs.get(opts.sourceUrl);
            if (!source) throw new Error(`Missing source blob: ${opts.sourceUrl}`);
            const targetUrl = `https://teststore.private.blob.vercel-storage.com/${opts.folder}/${opts.fileName}`;
            const copied = {
                url: targetUrl,
                buffer: Buffer.from(source.buffer),
                mimeType: opts.mimeType,
                size: source.buffer.length,
                generation: null,
            };
            holder.blobs.set(targetUrl, copied);
            return {
                stored: { url: targetUrl, size: copied.size, mimeType: copied.mimeType, generation: undefined },
            };
        }),
        compensate: vi.fn(async () => undefined),
    },
}));

const {
    regulatoryRuleSetService,
    deterministicRegulatoryContentHash,
    RegulatoryRuleSetValidationError,
} = await import('../services/regulatory-rule-set.service');

const ACTORS = {
    creator: USER_ID.superAdmin,
    reviewer: '91000000-0000-4000-8000-000000000001',
    approver: '91000000-0000-4000-8000-000000000002',
    publisher: '91000000-0000-4000-8000-000000000003',
};

const IDS = {
    baseJra: '92000000-0000-4000-8000-000000000001',
    baseKlas: '92000000-0000-4000-8000-000000000002',
    arsipRef: '92000000-0000-4000-8000-000000000011',
};

async function createValidOnePagePdf(): Promise<Buffer> {
    const doc = new PDFDocument({ size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    const done = new Promise<Buffer>((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });
    doc.text('Naskah Peraturan JRA ATR/BPN — Uji Integrasi Database PGlite');
    doc.end();
    return done;
}

describe('RegulatoryRuleSetService (PGlite migrasi penuh 0000–0059)', () => {
    let database: PGlite;
    let pdfBuffer: Buffer;
    let pdfSha256: string;
    let activatedV2Id = '';

    beforeAll(async () => {
        pdfBuffer = await createValidOnePagePdf();
        pdfSha256 = createHash('sha256').update(pdfBuffer).digest('hex');

        database = await bootRangkaianDatabase();
        holder.db = drizzle(database, { schema });
        await seedRangkaianFixture(database);

        await database.query(
            `INSERT INTO users (id, email, name, role, unit_kerja_id, is_active, email_verified) VALUES
                ($1, 'reg-reviewer@example.test', 'Penelaah Regulasi', 'super_admin', NULL, true, true),
                ($2, 'reg-approver@example.test', 'Penyetuju Regulasi', 'super_admin', NULL, true, true),
                ($3, 'reg-publisher@example.test', 'Pengesah Regulasi', 'super_admin', NULL, true, true)`,
            [ACTORS.reviewer, ACTORS.approver, ACTORS.publisher],
        );

        const baseJraBlobUrl = `https://teststore.private.blob.vercel-storage.com/regulatory-sources/${IDS.baseJra}/jra-2020.pdf`;
        holder.blobs.set(baseJraBlobUrl, {
            url: baseJraBlobUrl,
            buffer: pdfBuffer,
            mimeType: 'application/pdf',
            size: pdfBuffer.length,
            generation: null,
        });

        const baseKlasBlobUrl = `https://teststore.private.blob.vercel-storage.com/regulatory-sources/${IDS.baseKlas}/klas-2018.pdf`;
        holder.blobs.set(baseKlasBlobUrl, {
            url: baseKlasBlobUrl,
            buffer: pdfBuffer,
            mimeType: 'application/pdf',
            size: pdfBuffer.length,
            generation: null,
        });

        const jraRootItem = {
            kode: 'OT.01',
            uraian: 'Organisasi dan Tata Laksana',
            retensiAktif: null,
            retensiInaktif: null,
            keterangan: null,
            kategori: 'ORGANISASI',
            parentKode: null,
            tipe: 'fasilitatif',
            level: 0,
            isActive: true,
            isSelectable: false,
            activeMonths: null,
            inactiveMonths: null,
            calculationMode: 'manual',
            dispositionCode: 'dinilai_kembali',
            triggerGuidance: null,
            sourcePage: 1,
        };
        const jraLeafItem = {
            kode: 'OT.01.01',
            uraian: 'Penyusunan Struktur Organisasi',
            retensiAktif: '2 Tahun',
            retensiInaktif: '3 Tahun',
            keterangan: 'Permanen',
            kategori: 'ORGANISASI',
            parentKode: 'OT.01',
            tipe: 'fasilitatif',
            level: 1,
            isActive: true,
            isSelectable: true,
            activeMonths: 24,
            inactiveMonths: 36,
            calculationMode: 'duration',
            dispositionCode: 'permanen',
            triggerGuidance: 'Setelah peraturan ditetapkan',
            sourcePage: 1,
        };

        // Seed baseline active rule sets & dependent archive with legal hold
        await database.exec('RESET ROLE; SET session_replication_role = replica;');
        await database.query(
            `INSERT INTO regulatory_rule_sets (
                id, instrument_type, version, name, legal_basis, regulation_number,
                source_document_name, source_document_sha256, source_document_blob_url,
                source_document_mime_type, source_document_size_bytes, source_document_page_count,
                source_document_verified_at, source_document_verified_by,
                status, effective_from, created_by
            ) VALUES
                ($1, 'jra', '2020.1', 'JRA Baseline 2020', 'Permen ATR/BPN 2020', '8/2020',
                 'jra-2020.pdf', $3, $4, 'application/pdf', $5, 1, now(), $6, 'active', '2020-01-01', $6),
                ($2, 'klasifikasi', '2018.1', 'Klasifikasi Baseline 2018', 'Permen ATR/BPN 2018', '10/2018',
                 'klas-2018.pdf', $3, $7, 'application/pdf', $5, 1, now(), $6, 'active', '2018-01-01', $6)`,
            [IDS.baseJra, IDS.baseKlas, pdfSha256, baseJraBlobUrl, pdfBuffer.length, ACTORS.creator, baseKlasBlobUrl],
        );

        await database.query(
            `INSERT INTO jadwal_retensi_arsip (
                rule_set_id, kode, uraian, retensi_aktif, retensi_inaktif, keterangan, kategori,
                parent_kode, tipe, level, is_active, is_selectable, active_months, inactive_months,
                calculation_mode, disposition_code, trigger_guidance, source_page, content_hash
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
            [
                IDS.baseJra, jraRootItem.kode, jraRootItem.uraian, jraRootItem.retensiAktif,
                jraRootItem.retensiInaktif, jraRootItem.keterangan, jraRootItem.kategori,
                jraRootItem.parentKode, jraRootItem.tipe, jraRootItem.level, jraRootItem.isActive,
                jraRootItem.isSelectable, jraRootItem.activeMonths, jraRootItem.inactiveMonths,
                jraRootItem.calculationMode, jraRootItem.dispositionCode, jraRootItem.triggerGuidance,
                jraRootItem.sourcePage, deterministicRegulatoryContentHash('jra', [jraRootItem]),
            ],
        );

        const leafInsert = await database.query<{ id: number }>(
            `INSERT INTO jadwal_retensi_arsip (
                rule_set_id, kode, uraian, retensi_aktif, retensi_inaktif, keterangan, kategori,
                parent_kode, tipe, level, is_active, is_selectable, active_months, inactive_months,
                calculation_mode, disposition_code, trigger_guidance, source_page, content_hash
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
            RETURNING id`,
            [
                IDS.baseJra, jraLeafItem.kode, jraLeafItem.uraian, jraLeafItem.retensiAktif,
                jraLeafItem.retensiInaktif, jraLeafItem.keterangan, jraLeafItem.kategori,
                jraLeafItem.parentKode, jraLeafItem.tipe, jraLeafItem.level, jraLeafItem.isActive,
                jraLeafItem.isSelectable, jraLeafItem.activeMonths, jraLeafItem.inactiveMonths,
                jraLeafItem.calculationMode, jraLeafItem.dispositionCode, jraLeafItem.triggerGuidance,
                jraLeafItem.sourcePage, deterministicRegulatoryContentHash('jra', [jraLeafItem]),
            ],
        );
        const baseLeafId = leafInsert.rows[0].id;

        await database.query(
            `INSERT INTO arsip (
                id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, kode_klasifikasi, uraian_berkas, kurun_waktu,
                jra_rule_set_id, jra_item_id, disposal_status, legal_hold, legal_hold_reason, legal_hold_placed_at, legal_hold_placed_by, created_by
            ) VALUES (
                $1, 'sesditjen', 'masuk', 2024, 'REG-IMP-001', 'OT.01.01', 'Berkas terdampak revisi JRA', '2024',
                $2, $3, 'active', true, 'Audit kepatuhan regulasi', now(), $4, $4
            )`,
            [IDS.arsipRef, IDS.baseJra, baseLeafId, ACTORS.creator],
        );

        await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');
    }, 60_000);

    afterAll(async () => {
        await database?.close();
    });

    it('menjalankan siklus penuh clone -> edit -> manifest -> impact -> submit -> freeze trigger -> SoD review/approve -> atomic activate + audit chain immutability', async () => {
        // 1. Clone active JRA with explicit reuseVerifiedSource (copies blob & parses real PDF)
        const cloned = await regulatoryRuleSetService.cloneActive(
            'jra',
            {
                version: '2026.2',
                effectiveFrom: '2026-01-01',
                changeSummary: 'Pembaruan masa retensi aktif OT.01.01 menjadi 3 tahun dan penambahan OT.01.02',
                reuseVerifiedSource: true,
            },
            ACTORS.creator,
        );
        expect(cloned.ruleSet.status).toBe('draft');
        expect(cloned.itemCount).toBe(2);
        const draftId = cloned.ruleSet.id;

        // 2. Replace draft items (modify OT.01.01 + add OT.01.02)
        const updatedItems = [
            {
                kode: 'OT.01',
                uraian: 'Organisasi dan Tata Laksana',
                retensiAktif: null,
                retensiInaktif: null,
                keterangan: null,
                kategori: 'ORGANISASI',
                parentKode: null,
                tipe: 'fasilitatif' as const,
                level: 0,
                isActive: true,
                isSelectable: false,
                activeMonths: null,
                inactiveMonths: null,
                calculationMode: 'manual' as const,
                dispositionCode: 'dinilai_kembali' as const,
                triggerGuidance: null,
                sourcePage: 1,
            },
            {
                kode: 'OT.01.01',
                uraian: 'Penyusunan Struktur Organisasi (Revisi 2026)',
                retensiAktif: '3 Tahun',
                retensiInaktif: '3 Tahun',
                keterangan: 'Permanen',
                kategori: 'ORGANISASI',
                parentKode: 'OT.01',
                tipe: 'fasilitatif' as const,
                level: 1,
                isActive: true,
                isSelectable: true,
                activeMonths: 36,
                inactiveMonths: 36,
                calculationMode: 'duration' as const,
                dispositionCode: 'permanen' as const,
                triggerGuidance: 'Setelah peraturan ditetapkan',
                sourcePage: 1,
            },
            {
                kode: 'OT.01.02',
                uraian: 'Evaluasi Kelembagaan Tahunan',
                retensiAktif: '2 Tahun',
                retensiInaktif: '2 Tahun',
                keterangan: 'Musnah',
                kategori: 'ORGANISASI',
                parentKode: 'OT.01',
                tipe: 'fasilitatif' as const,
                level: 1,
                isActive: true,
                isSelectable: true,
                activeMonths: 24,
                inactiveMonths: 24,
                calculationMode: 'duration' as const,
                dispositionCode: 'musnah' as const,
                triggerGuidance: 'Setelah laporan evaluasi disahkan',
                sourcePage: 1,
            },
        ];

        const imported = await regulatoryRuleSetService.replaceDraftItems(
            draftId,
            { items: updatedItems },
            ACTORS.creator,
        );
        expect(imported.imported).toBe(3);
        expect(imported.validation.valid).toBe(true);

        // 3. Completeness manifest rejects mismatched count and accepts exact manifest
        await expect(
            regulatoryRuleSetService.verifyCompletenessManifest(
                draftId,
                {
                    expectedItemCount: 99,
                    expectedSelectableCount: 2,
                    sourcePageCount: 1,
                    coveredPageRanges: [{ start: 1, end: 1 }],
                    verificationStatement: 'Pernyataan kelengkapan uji tidak cocok jumlah butir.',
                },
                ACTORS.creator,
            ),
        ).rejects.toBeInstanceOf(RegulatoryRuleSetValidationError);

        const manifested = await regulatoryRuleSetService.verifyCompletenessManifest(
            draftId,
            {
                expectedItemCount: 3,
                expectedSelectableCount: 2,
                sourcePageCount: 1,
                coveredPageRanges: [{ start: 1, end: 1 }],
                verificationStatement: 'Seluruh halaman naskah sumber telah dicocokkan baris demi baris.',
            },
            ACTORS.creator,
        );
        expect(manifested.validation.valid).toBe(true);

        // 4. Impact report aggregates real DB arsip counts (including legalHoldAffected)
        const impact = await regulatoryRuleSetService.generateImpactReport(draftId, ACTORS.creator);
        expect(impact.report.diff.added.map((d) => d.kode)).toEqual(['OT.01.02']);
        expect(impact.report.diff.changed.map((d) => d.kode)).toEqual(['OT.01.01']);
        expect(impact.report.archiveImpact).toMatchObject({
            usingPredecessor: 1,
            affectedByChangedOrRemovedRules: 1,
            operationalAffected: 1,
            legalHoldAffected: 1,
        });

        // 5. Submit freezes draft & activates PostgreSQL item-immutability trigger
        const submitted = await regulatoryRuleSetService.submit(
            draftId,
            ACTORS.creator,
            'Mengajukan JRA 2026.2 untuk penelaahan independen.',
        );
        expect(submitted.ruleSet.status).toBe('submitted');

        // Direct SQL mutation on frozen rule_set items must be blocked by Postgres trigger
        await expect(
            database.query(
                `UPDATE jadwal_retensi_arsip SET uraian = 'Tampered' WHERE rule_set_id = $1 AND kode = 'OT.01.01'`,
                [draftId],
            ),
        ).rejects.toThrow();

        // 6. Maker-checker SoD on review: creator cannot self-review; independent reviewer succeeds
        await expect(
            regulatoryRuleSetService.review(draftId, ACTORS.creator, 'Self review harus ditolak.'),
        ).rejects.toThrow(/tidak boleh menelaah versinya sendiri/i);

        const reviewed = await regulatoryRuleSetService.review(
            draftId,
            ACTORS.reviewer,
            'Butir dan dampak arsip telah diverifikasi sesuai naskah.',
        );
        expect(reviewed.status).toBe('reviewed');

        // 7. 3-actor SoD on approve: neither creator nor reviewer can approve; distinct approver succeeds
        await expect(
            regulatoryRuleSetService.approve(draftId, ACTORS.creator, 'Self approve harus ditolak.'),
        ).rejects.toThrow(/tidak boleh menyetujui versi yang sama/i);
        await expect(
            regulatoryRuleSetService.approve(draftId, ACTORS.reviewer, 'Reviewer approve harus ditolak.'),
        ).rejects.toThrow(/tidak boleh menyetujui versi yang sama/i);

        const approved = await regulatoryRuleSetService.approve(
            draftId,
            ACTORS.approver,
            'Disetujui untuk pengesahan dan publikasi.',
        );
        expect(approved.status).toBe('approved');

        // 8. Atomic activation supersedes predecessor (effectiveTo = day before 2026-01-01) and activates v2026.2
        const activated = await regulatoryRuleSetService.activate(draftId, ACTORS.publisher);
        expect(activated.ruleSet.status).toBe('active');
        expect(activated.supersededRuleSet?.id).toBe(IDS.baseJra);
        expect(activated.supersededRuleSet?.status).toBe('superseded');
        expect(activated.supersededRuleSet?.effectiveTo).toBe('2025-12-31');
        activatedV2Id = draftId;

        const currentActive = await regulatoryRuleSetService.getActive('jra');
        expect(currentActive.id).toBe(draftId);
        expect(currentActive.version).toBe('2026.2');

        // 9. Verify SHA-256 event hash chain across all transitions
        const chain = await regulatoryRuleSetService.verifyEventIntegrity(draftId);
        expect(chain.valid).toBe(true);
        expect(chain.checkedEvents).toBeGreaterThanOrEqual(7);

        // 10. PostgreSQL trigger forbids tampering or deleting regulatory_rule_events
        await expect(
            database.query(`DELETE FROM regulatory_rule_events WHERE rule_set_id = $1`, [draftId]),
        ).rejects.toThrow();
    });

    it('mendukung returnToDraft dari submitted ke draft serta menjaga integritas rantai audit', async () => {
        const cloned = await regulatoryRuleSetService.cloneActive(
            'jra',
            {
                version: '2026.3-draft',
                effectiveFrom: '2026-06-01',
                changeSummary: 'Uji pengembalian draft dari status submitted',
                reuseVerifiedSource: true,
            },
            ACTORS.creator,
        );
        const draftId = cloned.ruleSet.id;

        await regulatoryRuleSetService.verifyCompletenessManifest(
            draftId,
            {
                expectedItemCount: 3,
                expectedSelectableCount: 2,
                sourcePageCount: 1,
                coveredPageRanges: [{ start: 1, end: 1 }],
                verificationStatement: 'Manifest lengkap untuk uji return-to-draft.',
            },
            ACTORS.creator,
        );
        await regulatoryRuleSetService.generateImpactReport(draftId, ACTORS.creator);
        await regulatoryRuleSetService.submit(draftId, ACTORS.creator, 'Pengajuan awal');

        const returned = await regulatoryRuleSetService.returnToDraft(
            draftId,
            ACTORS.reviewer,
            'Perlu perbaikan redaksional pada keterangan OT.01.02.',
        );
        expect(returned.status).toBe('draft');
        expect(returned.submittedBy).toBeNull();
        expect(returned.reviewedBy).toBeNull();

        const chain = await regulatoryRuleSetService.verifyEventIntegrity(draftId);
        expect(chain.valid).toBe(true);
        expect(chain.checkedEvents).toBeGreaterThanOrEqual(5);

        // Verify predecessor active rule set remained unchanged
        const stillActive = await regulatoryRuleSetService.getActive('jra');
        expect(stillActive.id).toBe(activatedV2Id);
    });
});
