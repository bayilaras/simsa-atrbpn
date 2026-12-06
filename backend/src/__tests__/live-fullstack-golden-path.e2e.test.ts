import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { hashCredentialPassword } from '../config/password-hashing.js';
import { bootRangkaianDatabase } from './helpers/rangkaian-pglite.js';
import { jakartaDate } from '../utils/jakarta-date.js';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) },
}));
vi.mock('../config/database.js', () => ({
    get db() { return holder.db; },
    pool: { query: async () => ({ rows: [{ ok: 1 }] }) },
}));
vi.mock('../config/rate-limits.js', async importOriginal => ({
    ...await importOriginal<typeof import('../config/rate-limits.js')>(),
    createRateLimiterStore: () => undefined,
}));
vi.mock('../services/srikandi-producer.service.js', () => ({
    srikandiBusinessProducer: {
        suratMasukCreated: vi.fn().mockResolvedValue(undefined),
        suratKeluarCreated: vi.fn().mockResolvedValue(undefined),
    },
}));

const ORIGIN = 'https://simsa-e2e.example.test';
const USERS = {
    superAdmin: { id: '10000000-0000-4000-8000-000000000e01', email: 'e2e-super@example.test', password: 'SyntheticSuperE2E#2026!' },
    sesditjen: { id: '10000000-0000-4000-8000-000000000e02', email: 'e2e-ses@example.test', password: 'SyntheticSesE2E#2026!' },
    bppt: { id: '10000000-0000-4000-8000-000000000e03', email: 'e2e-bppt@example.test', password: 'SyntheticBpptE2E#2026!' },
};

/** Klien HTTP mirip browser (menyimpan cookie sesi & csrf-token otomatis + Origin). */
class BrowserSessionClient {
    private cookies = new Map<string, string>();
    private ip: string;

    constructor(private readonly baseUrl: string, ip: string) {
        this.ip = ip;
    }

    private ingestSetCookies(res: Response) {
        const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
        for (const raw of list) {
            const pair = raw.split(';')[0];
            const eq = pair.indexOf('=');
            if (eq > 0) {
                const name = pair.slice(0, eq).trim();
                const value = pair.slice(eq + 1).trim();
                if (!value) this.cookies.delete(name);
                else this.cookies.set(name, value);
            }
        }
    }

    cookieHeader(): string {
        return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }

    csrfToken(): string | undefined {
        return this.cookies.get('csrf-token');
    }

    async request(
        method: string,
        path: string,
        options: { body?: unknown; includeCsrf?: boolean; rawBinary?: boolean } = {},
    ) {
        const headers: Record<string, string> = {
            Origin: ORIGIN,
            'x-simsa-client-ip': this.ip,
        };
        const cookie = this.cookieHeader();
        if (cookie) headers.Cookie = cookie;
        if (options.body !== undefined) headers['Content-Type'] = 'application/json';
        const includeCsrf = options.includeCsrf ?? !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
        if (includeCsrf && this.csrfToken()) {
            headers['X-CSRF-Token'] = this.csrfToken()!;
        }
        const res = await fetch(`${this.baseUrl}${path}`, {
            method,
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
        this.ingestSetCookies(res);
        if (options.rawBinary) {
            return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
        }
        const text = await res.text();
        let json: any = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = text; }
        return { status: res.status, headers: res.headers, body: json };
    }
}

describe('Live Full-Stack Golden Path E2E (Real Express app.ts + HTTP Server + Better Auth + CSRF + Migrated PGlite)', () => {
    let database: PGlite;
    let server: http.Server;
    let baseUrl = '';

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        await database.query(`
            INSERT INTO unit_kerja (id, name, is_unit_pengawas) VALUES
                ('sesditjen', 'Sekretariat Direktorat Jenderal', true),
                ('dir_bppt', 'Direktorat Bina Pengadaan dan Pencadangan Tanah', false)
            ON CONFLICT (id) DO NOTHING
        `);
        await database.query(
            `INSERT INTO users (id, email, name, role, unit_kerja_id, is_active, email_verified) VALUES
                ($1, $4, 'Super Admin E2E', 'super_admin', NULL, true, true),
                ($2, $5, 'Admin Sesditjen E2E', 'admin_unit', 'sesditjen', true, true),
                ($3, $6, 'Admin BPPT E2E', 'admin_unit', 'dir_bppt', true, true)`,
            [USERS.superAdmin.id, USERS.sesditjen.id, USERS.bppt.id, USERS.superAdmin.email, USERS.sesditjen.email, USERS.bppt.email],
        );
        await database.query(
            `INSERT INTO accounts (user_id, issuer, account_id, provider_id, password) VALUES
                ($1::uuid, 'local:credential', $1::text, 'credential', $4),
                ($2::uuid, 'local:credential', $2::text, 'credential', $5),
                ($3::uuid, 'local:credential', $3::text, 'credential', $6)`,
            [
                USERS.superAdmin.id, USERS.sesditjen.id, USERS.bppt.id,
                await hashCredentialPassword(USERS.superAdmin.password),
                await hashCredentialPassword(USERS.sesditjen.password),
                await hashCredentialPassword(USERS.bppt.password),
            ],
        );

        holder.db = drizzle(database, { schema });

        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('APP_PROFILE', 'internal');
        vi.stubEnv('AUTH_PROVIDER', 'better-auth');
        vi.stubEnv('SIMSA_CLOUD_PLATFORM', 'local');
        vi.stubEnv('STORAGE_PROVIDER', 'vercel-blob');
        vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'vercel_blob_rw_synthetic_test_token_1234567890');
        vi.stubEnv('VERCEL_BLOB_CALLBACK_URL', ORIGIN);
        vi.stubEnv('BETTER_AUTH_URL', ORIGIN);
        vi.stubEnv('FRONTEND_URL', ORIGIN);
        vi.stubEnv('BETTER_AUTH_SECRET', 'synthetic-e2e-golden-path-secret-for-live-server');
        vi.stubEnv('GOOGLE_OAUTH_ENABLED', 'false');
        vi.resetModules();

        const app = (await import('../app.js')).default;
        server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
    }, 90_000);

    afterAll(async () => {
        if (server) {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
        vi.unstubAllEnvs();
        holder.db = null;
        await database?.close();
    });

    it('Alur A–D lengkap: Auth+CSRF+RBAC -> Surat Masuk/Disposisi/Surat Keluar -> Arsip/Peminjaman/Legal Hold -> Ekspor XLSX & Logout', async () => {
        const ses = new BrowserSessionClient(baseUrl, '203.0.113.101');
        const bppt = new BrowserSessionClient(baseUrl, '203.0.113.102');
        const superAdmin = new BrowserSessionClient(baseUrl, '203.0.113.103');

        // ── Journey A: Anonymous 401 -> Login -> CSRF bootstrap -> Role Guard ──
        expect((await ses.request('GET', '/api/surat-masuk')).status).toBe(401);

        const loginSes = await ses.request('POST', '/api/auth/sign-in/email', {
            body: { email: USERS.sesditjen.email, password: USERS.sesditjen.password },
        });
        expect(loginSes.status).toBe(200);

        const cap = await ses.request('GET', '/api/capabilities');
        expect(cap.status).toBe(200);
        expect(ses.csrfToken()).toMatch(/^[0-9a-f]{64}$/);

        // Mutasi tanpa X-CSRF-Token wajib ditolak 403
        const noCsrf = await ses.request('POST', '/api/surat-masuk', {
            includeCsrf: false,
            body: { unitKerjaId: 'sesditjen', tanggalSurat: '2027-05-01', perihal: 'Tanpa CSRF', dari: 'Pengirim' },
        });
        expect(noCsrf.status).toBe(403);
        expect(noCsrf.body.error).toBe('CSRF Validation Failed');

        // admin_unit dilarang mengakses /api/users; super_admin diizinkan
        expect((await ses.request('GET', '/api/users')).status).toBe(403);
        expect((await superAdmin.request('POST', '/api/auth/sign-in/email', {
            body: { email: USERS.superAdmin.email, password: USERS.superAdmin.password },
        })).status).toBe(200);
        expect((await superAdmin.request('GET', '/api/users')).status).toBe(200);

        // ── Journey B: Surat Masuk -> Disposisi -> Terima & Proses -> Surat Keluar ──
        const smCreate = await ses.request('POST', '/api/surat-masuk', {
            body: {
                unitKerjaId: 'sesditjen',
                nomorSurat: 'E2E-SM-001/2027',
                tanggalSurat: '2027-05-02',
                perihal: 'Golden Path Pengadaan Tanah Nasional',
                dari: 'Kanwil ATR/BPN Banten',
                sifatSurat: 'Biasa',
            },
        });
        expect(smCreate.status, JSON.stringify(smCreate.body)).toBe(201);
        const smId = smCreate.body.data.id as string;

        const distCreate = await ses.request('POST', '/api/distributions', {
            body: {
                suratMasukId: smId,
                sourceUnitId: 'sesditjen',
                targetUnitId: 'dir_bppt',
                instruksi: 'Tindak lanjuti dan siapkan nota dinas tanggapan.',
            },
        });
        expect(distCreate.status, JSON.stringify(distCreate.body)).toBe(201);
        const distId = distCreate.body.data.id as string;

        expect((await bppt.request('POST', '/api/auth/sign-in/email', {
            body: { email: USERS.bppt.email, password: USERS.bppt.password },
        })).status).toBe(200);
        await bppt.request('GET', '/api/capabilities');

        expect((await bppt.request('PUT', `/api/distributions/${distId}/receive`)).status).toBe(200);
        const proc = await bppt.request('PUT', `/api/distributions/${distId}/process`, {
            body: { catatanPenyelesaian: 'Disposisi selesai ditindaklanjuti melalui nota dinas balasan.' },
        });
        expect(proc.status).toBe(200);

        const skCreate = await bppt.request('POST', '/api/surat-keluar', {
            body: {
                unitKerjaId: 'dir_bppt',
                naskahDinas: 'Nota Dinas',
                tanggalSurat: '2027-05-03',
                perihal: 'Balasan Golden Path Pengadaan Tanah',
                kepada: 'Sekretaris Direktorat Jenderal',
                klasifikasiKeamanan: 'biasa',
            },
        });
        expect(skCreate.status, JSON.stringify(skCreate.body)).toBe(201);

        // ── Journey C: Arsip Manual -> Peminjaman (+ tolak ganda) -> Kembalikan -> Legal Hold & Release ──
        const arsipCreate = await ses.request('POST', '/api/arsip/manual', {
            body: {
                unitKerjaId: 'sesditjen',
                jenisArsip: 'masuk',
                nomorBerkas: 'E2E-ARSIP-001',
                uraianBerkas: 'Berkas Golden Path E2E',
                tanggalArsip: '2027-05-03',
                lokasiFc: 'FC-01',
                lokasiLaci: 'L-01',
                lokasiFolder: 'F-01',
                klasifikasiKeamanan: 'biasa',
            },
        });
        expect(arsipCreate.status, JSON.stringify(arsipCreate.body)).toBe(201);
        const arsipId = arsipCreate.body.data.id as string;

        const dueDate = jakartaDate(new Date(Date.now() + 7 * 86_400_000));
        const borrow1 = await ses.request('POST', '/api/archive-lending/borrow', {
            body: {
                lendingType: 'arsip',
                arsipId,
                borrowerName: 'Peminjam Golden Path',
                departmentUnit: 'Bagian Hukum',
                dueDate,
                purpose: 'Telaah berkas Golden Path',
            },
        });
        expect(borrow1.status, JSON.stringify(borrow1.body)).toBe(201);
        const lendingId = borrow1.body.data.id as string;

        // Peminjaman ganda pada arsip yang masih dipinjam wajib ditolak
        const borrowDup = await ses.request('POST', '/api/archive-lending/borrow', {
            body: {
                lendingType: 'arsip',
                arsipId,
                borrowerName: 'Peminjam Kedua',
                dueDate,
            },
        });
        expect([400, 409]).toContain(borrowDup.status);

        expect((await ses.request('PUT', `/api/archive-lending/${lendingId}/return`, { body: {} })).status).toBe(200);

        const holdRes = await ses.request('PUT', `/api/retention/${arsipId}/hold`, {
            body: { unitKerjaId: 'sesditjen', reason: 'Penahanan hukum untuk pemeriksaan sengketa pertanahan.' },
        });
        expect(holdRes.status, JSON.stringify(holdRes.body)).toBe(200);
        expect(holdRes.body.data.legalHold).toBe(true);

        const holdsList = await ses.request('GET', '/api/retention/holds?unitKerjaId=sesditjen');
        expect(holdsList.status).toBe(200);
        expect(holdsList.body.data.map((row: any) => row.id)).toContain(arsipId);

        const releaseRes = await ses.request('PUT', `/api/retention/${arsipId}/release`, {
            body: { unitKerjaId: 'sesditjen', reason: 'Pemeriksaan selesai berdasarkan berita acara penutupan.' },
        });
        expect(releaseRes.status).toBe(200);
        expect(releaseRes.body.data.legalHold).toBe(false);

        // ── Journey D: Ekspor XLSX nyata + Logout + Verifikasi Replay Cookie Lama 401 ──
        const xlsx = await ses.request('GET', '/api/export/surat-masuk/excel?tahun=2027', { rawBinary: true });
        expect(xlsx.status).toBe(200);
        expect(xlsx.headers.get('content-type')).toContain('spreadsheetml.sheet');
        // Magic bytes ZIP/XLSX = PK\x03\x04
        expect(xlsx.buffer.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

        const oldCookie = ses.cookieHeader();
        const signOut = await ses.request('POST', '/api/auth/sign-out', { body: {} });
        expect(signOut.status).toBe(200);

        // Replay cookie sesi lama setelah sign-out wajib ditolak 401
        const replay = await fetch(`${baseUrl}/api/surat-masuk`, {
            headers: { Cookie: oldCookie, Origin: ORIGIN },
        });
        expect(replay.status).toBe(401);
    }, 30_000);
});
