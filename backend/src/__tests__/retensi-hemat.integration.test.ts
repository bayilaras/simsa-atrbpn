import type { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';
import { jakartaDate } from '../utils/jakarta-date.js';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji ini'); } },
}));

// Retention lists evaluate archives from their verified snapshot (fail-closed).
// Archives the lists skip anyway (held, unverified rules, no trigger) and
// report rows outside the requested page must not be loaded and evaluated,
// and the results must stay exactly what a full scan gives.

const { arsipService } = await import('../services/arsip.service');
const { reportService } = await import('../services/report.service');
const assignment = await import('../services/archive-rule-assignment.service');
const { archiveRuleAssignmentService } = assignment;

const id = (n: number) => `6c000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const eventId = (n: number) => `6d000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const snapshotId = (n: number) => `6e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const hariIni = jakartaDate();
const tanggal = (hari: number) => {
    const [year, month, day] = hariIni.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + hari)).toISOString().slice(0, 10);
};
type Evaluasi = ReturnType<typeof archiveRuleAssignmentService.evaluateCanonicalRetention>;
const evaluasi = (status: string, kode: string | null, kadaluarsa: string | null, lain: Partial<Evaluasi> = {}): Evaluasi => ({
    verified: true, blockReason: null, calculationEligible: true, calculationBlockReason: null,
    normalizedRetention: { activeMonths: 12, inactiveMonths: 12, calculationMode: 'duration', dispositionCode: kode ?? 'musnah', triggerGuidance: null },
    dates: { tanggalAktifBerakhir: null, tanggalInaktifBerakhir: kadaluarsa, tanggalKadaluarsa: kadaluarsa },
    status, effectiveDispositionCode: kode, effectiveDecisionSource: kode ? 'jra' : null, effectiveAppraisalDecisionId: null,
    dispositionEligible: status === 'kadaluarsa', dispositionBlockReason: null, ...lain,
} as Evaluasi);
const terblokir = (): Evaluasi => evaluasi('belum_ditentukan', null, null, { verified: false, blockReason: 'snapshot tidak sah', calculationEligible: false });

/** n, unit, kelas, ditahan, ada pemicu, status provenance, hasil evaluasi kanonis (bila dievaluasi). */
const ARSIP: Array<[number, string, string, boolean, boolean, string, Evaluasi | null]> = [
    [1, 'sesditjen', 'biasa', true, true, 'verified', null],
    [2, 'sesditjen', 'biasa', true, false, 'legacy_unverified', null],
    [3, 'sesditjen', 'biasa', false, false, 'verified', null],
    [4, 'sesditjen', 'biasa', false, false, 'legacy_unverified', null],
    [5, 'sesditjen', 'biasa', false, true, 'legacy_unverified', null],
    [6, 'sesditjen', 'biasa', false, true, 'pending_jra', null],
    [7, 'sesditjen', 'biasa', false, true, 'verified', terblokir()],
    [8, 'sesditjen', 'biasa', false, true, 'verified', evaluasi('belum_ditentukan', null, null, { calculationEligible: false })],
    [9, 'sesditjen', 'biasa', false, true, 'verified', evaluasi('aktif', 'musnah', tanggal(900))],
    [10, 'sesditjen', 'biasa', false, true, 'verified', evaluasi('akan_inaktif', 'musnah', tanggal(400))],
    [11, 'sesditjen', 'biasa', false, true, 'verified', evaluasi('inaktif', 'permanen', tanggal(200))],
    [12, 'sesditjen', 'biasa', false, true, 'verified', evaluasi('akan_kadaluarsa', 'musnah', tanggal(10))],
    [13, 'sesditjen', 'biasa', false, true, 'verified', evaluasi('kadaluarsa', 'permanen', tanggal(-5))],
    [14, 'dir_bppt', 'biasa', false, true, 'verified', evaluasi('kadaluarsa', 'musnah', tanggal(-5))],
    [15, 'sesditjen', 'rahasia', false, true, 'verified', evaluasi('inaktif', 'permanen', tanggal(200))],
];
const hasil = new Map(ARSIP.filter(([, , , , , , e]) => e).map(([n, , , , , , e]) => [id(n), e!]));

let database: PGlite;
let barisSnapshot = 0;
const dievaluasi = () => [...new Set(spy.mock.calls.map(([, evidence]) => (evidence as any).arsipId as string))].sort();
const spy = vi.spyOn(archiveRuleAssignmentService, 'evaluateCanonicalRetention');

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    const kueriAsli = database.query.bind(database);
    (database as any).query = async (...args: any[]) => {
        const result = await (kueriAsli as any)(...args);
        if (String(args[0]).includes('"arsip_rule_snapshots"."snapshot"')) barisSnapshot += result.rows.length;
        return result;
    };
    holder.db = drizzle(database, { schema });
    await seedRangkaianFixture(database);
    // Fixture rows only: constraint triggers would demand the full evidence chain.
    await database.exec('RESET ROLE; SET session_replication_role = replica;');
    for (const [n, unit, kelas, ditahan, pemicu, provenance] of ARSIP) {
        await database.query(`INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, klasifikasi_keamanan, legal_hold,
                current_retention_trigger_event_id, rule_provenance_status, retention_trigger_date, current_rule_snapshot_id, created_at,
                legal_hold_reason, legal_hold_placed_at, retention_trigger_type, retention_trigger_label, retention_trigger_evidence)
            VALUES ($1, $2, 'masuk', 2026, $3, $4, $5, $6, $7, $8, now() - make_interval(mins => $9), $10, $11,
                CASE WHEN $7::date IS NULL THEN NULL ELSE 'kegiatan_selesai' END, CASE WHEN $7::date IS NULL THEN NULL ELSE 'Pemicu' END,
                CASE WHEN $7::date IS NULL THEN NULL ELSE 'urn:uji' END)`,
        [id(n), unit, kelas, ditahan, pemicu ? eventId(n) : null, provenance, pemicu ? '2020-01-01' : null, snapshotId(n), n,
            ditahan ? 'Pemeriksaan resmi berjalan' : null, ditahan ? new Date() : null]);
        await database.query(`INSERT INTO arsip_rule_snapshots (id, arsip_id, revision, status, snapshot, snapshot_sha256)
            VALUES ($1, $2, 1, 'verified', $3, $4)`, [snapshotId(n), id(n), JSON.stringify({ n }), 'a'.repeat(64)]);
        if (!pemicu) continue;
        await database.query(`INSERT INTO retention_trigger_events (id, arsip_id, revision, event_type, event_date, label, evidence_uri, evidence_sha256, actor_id)
            VALUES ($1, $2, 1, 'kegiatan_selesai', '2020-01-01', 'Pemicu', 'urn:uji', $3, $4)`, [eventId(n), id(n), 'b'.repeat(64), USER_ID.tu]);
        await database.query(`INSERT INTO retention_trigger_verifications (event_id, verdict, note, verifier_id)
            VALUES ($1, 'verified', 'Terverifikasi', $2)`, [eventId(n), USER_ID.superAdmin]);
    }
    await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');
}, 90_000);
afterAll(async () => {
    spy.mockRestore();
    await database?.close();
});

beforeEach(() => {
    barisSnapshot = 0;
    spy.mockReset();
    // Archives without a listed result evaluate as blocked, as the real evaluator
    // does for unverified rules or a missing trigger; the call list is asserted separately.
    spy.mockImplementation(((_tanggal: unknown, evidence: any) => hasil.get(evidence.arsipId) ?? terblokir()) as any);
});

/** The former single scan: every archive of the scope loaded, skipped in JS. */
async function siklusLama(unitKerjaId: string, kelas: string[] | null) {
    const { arsip, arsipRuleSnapshots, retentionTriggerEvents, retentionTriggerVerifications, jraAppraisalDecisions, jraAppraisalCases } = schema;
    const rows = await holder.db.select({ ...(await import('../services/access/kolom-rekaman')).ARSIP_KOLOM_DAFTAR, ...assignment.RETENTION_GOVERNANCE_EVIDENCE_SELECT,
        ruleSnapshotId: arsipRuleSnapshots.id, ruleSnapshotArsipId: arsipRuleSnapshots.arsipId, ruleSnapshotStatus: arsipRuleSnapshots.status,
        ruleSnapshotJraItemId: arsipRuleSnapshots.jraItemId, ruleSnapshotJraRuleSetId: arsipRuleSnapshots.jraRuleSetId,
        ruleSnapshot: arsipRuleSnapshots.snapshot, ruleSnapshotSha256: arsipRuleSnapshots.snapshotSha256 })
        .from(arsip)
        .leftJoin(arsipRuleSnapshots, and(eq(arsipRuleSnapshots.id, arsip.currentRuleSnapshotId), eq(arsipRuleSnapshots.arsipId, arsip.id)))
        .leftJoin(retentionTriggerEvents, assignment.CURRENT_RETENTION_TRIGGER_JOIN)
        .leftJoin(retentionTriggerVerifications, assignment.CURRENT_RETENTION_VERIFICATION_JOIN)
        .leftJoin(jraAppraisalDecisions, assignment.CURRENT_APPRAISAL_DECISION_JOIN)
        .leftJoin(jraAppraisalCases, assignment.CURRENT_APPRAISAL_CASE_JOIN)
        .where(eq(arsip.unitKerjaId, unitKerjaId));
    const dalamKelas = rows.filter((row: any) => kelas === null || kelas.includes(String(row.klasifikasiKeamanan ?? 'biasa').toLowerCase()));
    const daftar = { willBeInactive: [] as string[], alreadyInactive: [] as string[], willExpire: [] as string[], expired: [] as string[] };
    let held = 0, missingTrigger = 0, unverifiedRules = 0, manualReview = 0;
    for (const row of dalamKelas) {
        if (row.legalHold) { held += 1; continue; }
        if (row.ruleProvenanceStatus !== 'verified') { unverifiedRules += 1; continue; }
        if (!row.currentRetentionTriggerEventId) { missingTrigger += 1; continue; }
        const e = arsipService.evaluateCanonicalRetention(row);
        if (!e.verified) { unverifiedRules += 1; continue; }
        if (!e.calculationEligible) { manualReview += 1; continue; }
        const kunci = { akan_inaktif: 'willBeInactive', inaktif: 'alreadyInactive', akan_kadaluarsa: 'willExpire', kadaluarsa: 'expired' }[e.status as string];
        if (kunci) daftar[kunci as keyof typeof daftar].push(row.id);
    }
    const summary = { willBeInactive: daftar.willBeInactive.length, alreadyInactive: daftar.alreadyInactive.length,
        willExpire: daftar.willExpire.length, expired: daftar.expired.length, held, missingTrigger, unverifiedRules, manualReview, total: dalamKelas.length };
    return { daftar: Object.fromEntries(Object.entries(daftar).map(([k, v]) => [k, v.sort()])), summary };
}

const idDaftar = (r: any) => ({ willBeInactive: r.willBeInactive, alreadyInactive: r.alreadyInactive, willExpire: r.willExpire, expired: r.expired });
const urut = (d: Record<string, any[]>) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.map((a: any) => a.id).sort()]));

describe('notifikasi siklus arsip', () => {
    it.each([
        ['unit dan kelas Biasa', 'sesditjen', ['biasa']],
        ['unit, semua kelas', 'sesditjen', null],
        ['kelas Rahasia saja', 'sesditjen', ['rahasia']],
        ['tanpa kelas yang diizinkan', 'sesditjen', []],
        ['unit tanpa arsip', 'dir_uji', ['biasa']],
    ] as Array<[string, string, string[] | null]>)('sama dengan pemindaian penuh untuk %s', async (_label, unit, kelas) => {
        const lama = await siklusLama(unit, kelas);
        const baru = await arsipService.getLifecycleNotifications(unit, kelas);
        expect(baru.summary).toEqual(lama.summary);
        expect(urut(idDaftar(baru))).toEqual(lama.daftar);
    });

    it('hasil untuk fixture: setiap kategori terhitung di tempatnya', async () => {
        const baru = await arsipService.getLifecycleNotifications('sesditjen', ['biasa']);
        expect(baru.summary).toEqual({ willBeInactive: 1, alreadyInactive: 1, willExpire: 1, expired: 1,
            held: 2, missingTrigger: 1, unverifiedRules: 4, manualReview: 1, total: 13 });
        expect(urut(idDaftar(baru))).toEqual({ willBeInactive: [id(10)], alreadyInactive: [id(11)], willExpire: [id(12)], expired: [id(13)] });
        expect(baru.expired[0]).toMatchObject({ id: id(13), hasilAkhir: 'Permanen', tanggalKadaluarsa: tanggal(-5) });
    });

    it('snapshot hanya dimuat untuk arsip yang dapat dievaluasi', async () => {
        await arsipService.getLifecycleNotifications('sesditjen', ['biasa']);
        expect(dievaluasi()).toEqual([7, 8, 9, 10, 11, 12, 13].map(id).sort());
        // Held, unverified and untriggered archives are counted without loading their snapshot.
        expect(barisSnapshot).toBe(7);
    });
});

describe('laporan arsip', () => {
    const laporan = (type: string, page = 1, limit = 50) =>
        reportService.getArsipReport({ unitKerjaId: 'sesditjen', type, page, limit, securityClassifications: ['biasa'] } as any);
    // Newest first: n = 1 is the most recent archive.
    const semuaUrut = ARSIP.filter(([, unit, kelas]) => unit === 'sesditjen' && kelas === 'biasa').map(([n]) => id(n));

    it('jenis semua: halaman, urutan, dan total sama dengan pemindaian penuh', async () => {
        const halaman2 = await laporan('all', 2, 4);
        expect(halaman2.data.map((r: any) => r.id)).toEqual(semuaUrut.slice(4, 8));
        expect(halaman2.pagination).toEqual({ page: 2, limit: 4, total: 13, totalPages: 4 });
        expect(halaman2.data.find((r: any) => r.id === id(7))).toMatchObject({ retentionEvaluationStatus: 'blocked', tanggalKadaluarsa: null });
        expect(halaman2.data.find((r: any) => r.id === id(5))).toMatchObject({ retentionEvaluationStatus: 'blocked', hasilAkhir: null });
    });

    it('jenis permanen dan kedaluwarsa: hanya arsip yang lolos evaluasi', async () => {
        expect((await laporan('permanent')).data.map((r: any) => r.id).sort()).toEqual([id(11), id(13)].sort());
        expect((await laporan('expiring')).data.map((r: any) => r.id)).toEqual([id(12)]);
        expect((await laporan('all')).stats.summary.permanen).toBe(2);
    });

    it('jenis semua hanya mengevaluasi baris halaman yang diminta (ditambah statistik permanen)', async () => {
        const halaman = await laporan('all', 2, 4);
        const statistik = [1, 7, 8, 9, 10, 11, 12, 13].map(id);
        expect(dievaluasi()).toEqual([...new Set([...halaman.data.map((r: any) => r.id), ...statistik])].sort());
    });

    it('statistik permanen hanya mengevaluasi arsip berpemicu dengan aturan terverifikasi', async () => {
        await reportService.getArsipStats('sesditjen', undefined, ['biasa']);
        expect(dievaluasi()).toEqual([1, 7, 8, 9, 10, 11, 12, 13].map(id).sort());
        expect(barisSnapshot).toBe(8);
    });
});
