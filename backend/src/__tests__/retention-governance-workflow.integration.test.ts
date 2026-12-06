import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { PENGGUNA, USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));

const {
    retentionGovernanceService,
    canonicalSha256,
} = await import('../services/retention-governance.service');

const REVIEWER_B_ID = '10000000-0000-4000-8000-000000000999';
const IDS = {
    ruleSetKlas: '72000000-0000-4000-8000-000000000001',
    ruleSetJra: '72000000-0000-4000-8000-000000000002',
    arsip1: '72000000-0000-4000-8000-000000000011',
    snapshot1: '72000000-0000-4000-8000-000000000021',
    attachment1: '72000000-0000-4000-8000-000000000031',
    attachmentHandover: '72000000-0000-4000-8000-000000000032',
    attachmentAck: '72000000-0000-4000-8000-000000000033',
};
const SHA = {
    sourceDoc: '1'.repeat(64),
    att1: 'a'.repeat(64),
    handover: 'b'.repeat(64),
    ack: 'c'.repeat(64),
};

const ACTOR = {
    assessor: { id: PENGGUNA.tu.id, email: PENGGUNA.tu.email, role: 'admin_unit', unitKerjaId: 'sesditjen' },
    reviewerA: { id: PENGGUNA.superAdmin.id, email: PENGGUNA.superAdmin.email, role: 'super_admin', unitKerjaId: null },
    reviewerB: { id: REVIEWER_B_ID, email: 'reviewer-b@example.test', role: 'super_admin', unitKerjaId: null },
};

describe('RetentionGovernanceService (PGlite migrasi penuh 0000–0059)', () => {
    let database: PGlite;
    let approvedDecisionId = '';

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        holder.db = drizzle(database, { schema });
        await seedRangkaianFixture(database);

        await database.query(
            `INSERT INTO users (id, email, name, role, unit_kerja_id, is_active, email_verified)
             VALUES ($1, 'reviewer-b@example.test', 'Super Admin Penelaah B', 'super_admin', NULL, true, true)`,
            [REVIEWER_B_ID],
        );

        // Seed fixture awal (rule set aktif & arsip terverifikasi) dilakukan dengan replica role;
        // segera dikembalikan ke origin + simsa_migrator sebelum layanan diuji sehingga seluruh
        // trigger tata kelola berjalan penuh selama pengujian.
        await database.exec('RESET ROLE; SET session_replication_role = replica;');
        await database.query(
            `INSERT INTO regulatory_rule_sets (
                id, instrument_type, version, name, legal_basis, regulation_number, status, effective_from,
                source_document_name, source_document_sha256, created_by
            ) VALUES
                ($1, 'klasifikasi', '2026-test', 'Klasifikasi Uji', 'Permen ATR/BPN Uji', '1/2026', 'active', '2026-01-01', 'klas.pdf', $3, $4),
                ($2, 'jra', '2026-test', 'JRA Uji', 'Permen ATR/BPN Uji', '2/2026', 'active', '2026-01-01', 'jra.pdf', $3, $4)`,
            [IDS.ruleSetKlas, IDS.ruleSetJra, SHA.sourceDoc, USER_ID.superAdmin],
        );

        const jraRow = await database.query<{ id: number }>(
            `INSERT INTO jadwal_retensi_arsip (
                rule_set_id, kode, uraian, retensi_aktif, retensi_inaktif, keterangan,
                tipe, active_months, inactive_months, calculation_mode, disposition_code,
                content_hash
            ) VALUES (
                $1, 'PT.01.01', 'Penataan Pertanahan Uji', '1 tahun', '1 tahun', 'Dinilai kembali',
                'substantif', 12, 12, 'duration', 'dinilai_kembali',
                $2
            ) RETURNING id`,
            [IDS.ruleSetJra, '2'.repeat(64)],
        );
        const jraItemId = jraRow.rows[0].id;

        const klasRow = await database.query<{ id: number }>(
            `INSERT INTO klasifikasi_arsip (
                rule_set_id, kode, jenis, tipe, source_record_key, content_hash
            ) VALUES (
                $1, 'PT.01', 'Pertanahan Uji', 'substantif', 'klas:PT.01', $2
            ) RETURNING id`,
            [IDS.ruleSetKlas, '3'.repeat(64)],
        );
        const klasItemId = klasRow.rows[0].id;

        const snapshot = {
            schemaVersion: 1,
            mapping: null,
            classification: {
                itemId: klasItemId,
                ruleSetId: IDS.ruleSetKlas,
                version: '2026-test',
                legalBasis: 'Permen ATR/BPN Uji',
                sourceDocumentSha256: SHA.sourceDoc,
                code: 'PT.01',
                title: 'Pertanahan Uji',
            },
            retention: {
                itemId: jraItemId,
                ruleSetId: IDS.ruleSetJra,
                version: '2026-test',
                legalBasis: 'Permen ATR/BPN Uji',
                sourceDocumentSha256: SHA.sourceDoc,
                code: 'PT.01.01',
                title: 'Penataan Pertanahan Uji',
                activeText: '1 tahun',
                inactiveText: '1 tahun',
                activeMonths: 12,
                inactiveMonths: 12,
                calculationMode: 'duration',
                dispositionCode: 'dinilai_kembali',
                dispositionText: 'Dinilai kembali',
                triggerGuidance: null,
            },
        };
        const snapshotSha256 = canonicalSha256(snapshot);
        const retentionDecisionHash = canonicalSha256(snapshot.retention);

        await database.query(
            `INSERT INTO arsip (
                id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas,
                klasifikasi_keamanan, kode_klasifikasi, klasifikasi_arsip_id, klasifikasi_rule_set_id,
                jra_kode, jra_item_id, jra_rule_set_id, jra_uraian,
                retensi_aktif, retensi_inaktif, hasil_akhir,
                rule_provenance_status, retention_decision_hash, disposal_status, legal_hold
            ) VALUES (
                $1, 'sesditjen', 'masuk', 2020, 'RG-001', 'Berkas tata kelola retensi penuh',
                'biasa', 'PT.01', $2, $3,
                'PT.01.01', $4, $5, 'Penataan Pertanahan Uji',
                '1 tahun', '1 tahun', 'Dinilai Kembali',
                'verified', $6, 'active', false
            )`,
            [IDS.arsip1, klasItemId, IDS.ruleSetKlas, jraItemId, IDS.ruleSetJra, retentionDecisionHash],
        );

        await database.query(
            `INSERT INTO arsip_rule_snapshots (
                id, arsip_id, revision, status, klasifikasi_item_id, klasifikasi_rule_set_id,
                jra_item_id, jra_rule_set_id, snapshot, snapshot_sha256, created_by
            ) VALUES (
                $1, $2, 1, 'verified', $3, $4, $5, $6, $7::jsonb, $8, $9
            )`,
            [
                IDS.snapshot1, IDS.arsip1, klasItemId, IDS.ruleSetKlas,
                jraItemId, IDS.ruleSetJra, JSON.stringify(snapshot), snapshotSha256, USER_ID.superAdmin,
            ],
        );

        await database.query(
            `UPDATE arsip SET current_rule_snapshot_id = $1 WHERE id = $2`,
            [IDS.snapshot1, IDS.arsip1],
        );

        await database.query(
            `INSERT INTO file_attachments (
                id, entity_type, entity_id, file_name, file_url, storage_access,
                sha256, size_bytes, malware_scan_status, integrity_status, last_fixity_check_at
            ) VALUES
                ($1, 'arsip', $4, 'bukti-arsip.pdf', 'https://store.private.blob.vercel-storage.com/arsip/bukti.pdf', 'private', $5, 2048, 'clean', 'verified', now()),
                ($2, 'arsip', $4, 'ba-serah.pdf', 'https://store.private.blob.vercel-storage.com/arsip/serah.pdf', 'private', $6, 2048, 'clean', 'verified', now()),
                ($3, 'arsip', $4, 'ba-terima.pdf', 'https://store.private.blob.vercel-storage.com/arsip/terima.pdf', 'private', $7, 2048, 'clean', 'verified', now())`,
            [IDS.attachment1, IDS.attachmentHandover, IDS.attachmentAck, IDS.arsip1, SHA.att1, SHA.handover, SHA.ack],
        );
        await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');
    }, 90_000);

    afterAll(async () => {
        holder.db = null;
        await database?.close();
    });

    it('menjalankan siklus pemicu retensi + maker-checker SoD dan memperbarui pointer & tanggal kadaluarsa secara atomik', async () => {
        const event = await retentionGovernanceService.createRetentionEvent(ACTOR.assessor, {
            arsipId: IDS.arsip1,
            eventType: 'kegiatan_selesai',
            eventDate: '2020-01-01',
            label: 'Berita Acara Penyelesaian Kegiatan 2020',
            evidenceUri: `attachment:${IDS.attachment1}`,
            evidenceSha256: SHA.att1,
        });
        expect(event.revision).toBe(1);

        // Separation of Duties: pencatat tidak boleh memverifikasi buktinya sendiri (403)
        await expect(
            retentionGovernanceService.verifyRetentionEvent(ACTOR.assessor, event.id, {
                verdict: 'verified',
                note: 'Coba verifikasi diri sendiri',
            }),
        ).rejects.toMatchObject({ statusCode: 403 });

        // Verifikator independen menyetujui -> pointer current_retention_trigger_event_id & tanggal_kadaluarsa terpublikasi
        const verified = await retentionGovernanceService.verifyRetentionEvent(ACTOR.reviewerA, event.id, {
            verdict: 'verified',
            note: 'Bukti penyelesaian kegiatan cocok dengan lampiran.',
        });
        expect(verified.verdict).toBe('verified');

        const arsipAfter = await database.query<{
            current_retention_trigger_event_id: string | null;
            tanggal_kadaluarsa: string | null;
        }>(
            'SELECT current_retention_trigger_event_id, tanggal_kadaluarsa::text FROM arsip WHERE id = $1',
            [IDS.arsip1],
        );
        expect(arsipAfter.rows[0].current_retention_trigger_event_id).toBe(event.id);
        expect(arsipAfter.rows[0].tanggal_kadaluarsa).toBe('2022-01-01');
    });

    it('menjalankan siklus penuh appraisal (create -> tolak submit tanpa bukti -> tambah bukti -> submit -> blokir self-approve -> approve independen)', async () => {
        const appraisal = await retentionGovernanceService.createAppraisal(ACTOR.assessor, {
            arsipId: IDS.arsip1,
            caseType: 'dinilai_kembali',
            reason: 'Arsip telah melewati masa retensi inaktif dan memiliki nilai guna berkelanjutan.',
            proposedOutcome: 'permanen',
            proposedRationale: 'Diusulkan menjadi arsip permanen untuk diserahkan ke ANRI.',
            itemDecisions: [],
        });
        expect(appraisal.status).toBe('open');

        // Pengajuan tanpa bukti ditolak
        await expect(
            retentionGovernanceService.submitAppraisal(ACTOR.assessor, appraisal.id),
        ).rejects.toMatchObject({ statusCode: 400 });

        const evidence = await retentionGovernanceService.addAppraisalEvidence(ACTOR.assessor, appraisal.id, {
            label: 'Kajian Nilai Guna Arsip',
            evidenceUri: `attachment:${IDS.attachment1}`,
            evidenceSha256: SHA.att1,
            mediaType: 'application/pdf',
        });
        expect(evidence.evidenceSha256).toBe(SHA.att1);

        const submitted = await retentionGovernanceService.submitAppraisal(ACTOR.assessor, appraisal.id);
        expect(submitted.status).toBe('in_review');
        expect(submitted.submissionSha256).toMatch(/^[0-9a-f]{64}$/);

        // SoD: assessor tidak boleh menyetujui kasusnya sendiri
        await expect(
            retentionGovernanceService.approveAppraisal(
                ACTOR.assessor,
                appraisal.id,
                'Mencoba menyetujui usulan sendiri.',
            ),
        ).rejects.toMatchObject({ statusCode: 403 });

        // Penelaah independen menyetujui -> keputusan dicatat dan pointer arsip diperbarui
        const finalized = await retentionGovernanceService.approveAppraisal(
            ACTOR.reviewerA,
            appraisal.id,
            'Disetujui sebagai arsip statis permanen sesuai kajian nilai guna.',
        );
        expect(finalized.case.status).toBe('approved');
        expect(finalized.decision.outcome).toBe('permanen');
        approvedDecisionId = finalized.decision.id;

        const arsipAfter = await database.query<{ current_appraisal_decision_id: string | null }>(
            'SELECT current_appraisal_decision_id FROM arsip WHERE id = $1',
            [IDS.arsip1],
        );
        expect(arsipAfter.rows[0].current_appraisal_decision_id).toBe(approvedDecisionId);
    });

    it('menjalankan manifest penyerahan permanen: pembatalan SoD membebaskan reservasi, lalu manifest baru menyelesaikan handover -> acknowledgement SoD dan mengunci pembatalan', async () => {
        // 1. Buat manifest pertama -> arsip otomatis tereservasi ('proposed_serah')
        const manifest1 = await retentionGovernanceService.createPermanentTransferManifest(ACTOR.reviewerA, {
            manifestNumber: 'BA-SERAH-001/2026',
            destination: 'Arsip Nasional Republik Indonesia (ANRI)',
            description: 'Uji pembatalan manifest sebelum serah terima',
            items: [{
                arsipId: IDS.arsip1,
                appraisalDecisionId: approvedDecisionId,
                objectUri: `attachment:${IDS.attachment1}`,
                objectSha256: SHA.att1,
            }],
        });
        expect(manifest1.status).toBe('draft');

        const reserved1 = await database.query<{ disposal_status: string; disposal_batch_id: string }>(
            'SELECT disposal_status, disposal_batch_id FROM arsip WHERE id = $1',
            [IDS.arsip1],
        );
        expect(reserved1.rows[0]).toEqual({ disposal_status: 'proposed_serah', disposal_batch_id: manifest1.id });

        // 2. Ajukan pembatalan -> tolak self-review (403) -> penelaah kedua menyetujui pembatalan
        const cancelReq = await retentionGovernanceService.requestPermanentTransferCancellation(
            ACTOR.reviewerA,
            manifest1.id,
            { reason: 'Koreksi nomor daftar berkas sebelum pengiriman fisik.' },
        );
        await expect(
            retentionGovernanceService.reviewPermanentTransferCancellation(
                ACTOR.reviewerA,
                manifest1.id,
                cancelReq.id,
                { verdict: 'approved', note: 'Coba menyetujui pembatalan sendiri.' },
            ),
        ).rejects.toMatchObject({ statusCode: 403 });

        const cancelApproved = await retentionGovernanceService.reviewPermanentTransferCancellation(
            ACTOR.reviewerB,
            manifest1.id,
            cancelReq.id,
            { verdict: 'approved', note: 'Pembatalan disetujui oleh pejabat kedua.' },
        );
        expect(cancelApproved.status).toBe('approved');
        const manifest1State = await retentionGovernanceService.getPermanentTransfer(ACTOR.reviewerA, manifest1.id);
        expect(manifest1State.status).toBe('cancelled');

        // 3. Buat manifest pengganti -> handover -> tolak self-acknowledgement -> acknowledgement oleh pejabat kedua
        const manifest2 = await retentionGovernanceService.createPermanentTransferManifest(ACTOR.reviewerA, {
            manifestNumber: 'BA-SERAH-002/2026',
            destination: 'Arsip Nasional Republik Indonesia (ANRI)',
            description: 'Manifest pengganti final',
            supersedesManifestId: manifest1.id,
            items: [{
                arsipId: IDS.arsip1,
                appraisalDecisionId: approvedDecisionId,
                objectUri: `attachment:${IDS.attachment1}`,
                objectSha256: SHA.att1,
            }],
        });

        await retentionGovernanceService.recordPermanentTransferEvent(ACTOR.reviewerA, manifest2.id, 'handover', {
            eventAt: '2026-04-01T08:00:00.000Z',
            referenceNumber: 'BAST-002/2026',
            counterparty: 'Direktorat Akuisisi ANRI',
            documentUri: `attachment:${IDS.attachmentHandover}`,
            documentSha256: SHA.handover,
            notes: 'Penyerahan fisik dan digital arsip permanen',
        });

        // SoD: pejabat pencatat serah terima tidak boleh mengakui penerimaannya sendiri
        await expect(
            retentionGovernanceService.recordPermanentTransferEvent(ACTOR.reviewerA, manifest2.id, 'acknowledgement', {
                eventAt: '2026-04-02T09:00:00.000Z',
                referenceNumber: 'TANDA-TERIMA-002/2026',
                counterparty: 'Direktorat Akuisisi ANRI',
                documentUri: `attachment:${IDS.attachmentAck}`,
                documentSha256: SHA.ack,
            }),
        ).rejects.toMatchObject({ statusCode: 403 });

        // Pembatalan setelah handover wajib ditolak (409)
        await expect(
            retentionGovernanceService.requestPermanentTransferCancellation(ACTOR.reviewerB, manifest2.id, {
                reason: 'Mencoba membatalkan manifest yang sudah diserahterimakan.',
            }),
        ).rejects.toMatchObject({ statusCode: 409 });

        // Pengakuan independen oleh reviewerB -> status akhir 'acknowledged'
        await retentionGovernanceService.recordPermanentTransferEvent(ACTOR.reviewerB, manifest2.id, 'acknowledgement', {
            eventAt: '2026-04-02T09:00:00.000Z',
            referenceNumber: 'TANDA-TERIMA-002/2026',
            counterparty: 'Direktorat Akuisisi ANRI',
            documentUri: `attachment:${IDS.attachmentAck}`,
            documentSha256: SHA.ack,
            notes: 'Tanda terima resmi ANRI telah diverifikasi.',
        });

        const finalState = await retentionGovernanceService.getPermanentTransfer(ACTOR.reviewerA, manifest2.id);
        expect(finalState.status).toBe('acknowledged');
        expect(finalState.events).toHaveLength(2);
    });
});
