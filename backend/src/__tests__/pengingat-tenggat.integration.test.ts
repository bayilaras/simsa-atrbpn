import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootRangkaianDatabase } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({ db: null as any, emailReady: true }));
vi.mock('../config/database', () => ({
    db: new Proxy({}, {
        get: (_target, key) => {
            const value = holder.db[key];
            return typeof value === 'function' ? value.bind(holder.db) : value;
        },
    }),
}));
vi.mock('../config/email', () => ({
    getEmailConfigurationStatus: () => ({ ready: holder.emailReady }),
}));
// Hanya syarat data lama yang dipakai dari modul notifikasi; sisanya menarik layanan arsip.
vi.mock('../services/arsip.service', () => ({ arsipService: { getExpiring: async () => [] } }));
vi.mock('../services/email.service', () => ({ emailService: { sendEmail: vi.fn() } }));

const pengguna = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const surat = (n: number) => `71000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const disposisi = (n: number) => `72000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rangkaian = (n: number) => `73000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const anggota = (n: number) => `74000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Rabu 23 Desember 2026 pukul 07.30 WIB.
const RABU = new Date('2026-12-23T00:30:00.000Z');
const KAMIS = new Date('2026-12-24T00:30:00.000Z');
const JUMAT = new Date('2026-12-25T00:30:00.000Z');
const SABTU = new Date('2026-12-26T00:30:00.000Z');
// Senin 28 Desember pukul 06.30 WIB masih hari Minggu menurut UTC.
const SENIN_PAGI = new Date('2026-12-27T23:30:00.000Z');

// Teks yang tidak boleh ada di email mana pun.
const RAHASIA = ['SM-RHS-', 'Perihal uji', 'Kanwil Uji', 'Instruksi uji'];

let database: PGlite;
let layanan: typeof import('../services/pengingat-tenggat.service');
const kirim = vi.fn(async (_email: { to: string; subject: string; text: string; html?: string }) => (
    { sent: true as const, status: 'sent' as const, messageId: 'uji' }
));

async function tambahSurat(n: number, unit: string, isi: {
    sifat?: string; diterima?: string | null; tanggal?: string; status?: string;
    dihapus?: boolean; diarsipkan?: boolean; diimpor?: boolean;
}) {
    await database.query(
        `INSERT INTO surat_masuk (id, unit_kerja_id, no_urut, tahun, sifat_surat, nomor_surat, perihal, dari,
                                  tanggal_surat, tanggal_diterima, status, is_deleted, is_archived, diimpor_at)
         VALUES ($1, $2, $3, 2026, $4, $5, $6, 'Kanwil Uji', $7, $8, $9, $10, $11, $12)`,
        [
            surat(n), unit, n, isi.sifat ?? 'biasa', `SM-RHS-${n}/2026`, `Perihal uji ${n}`,
            isi.tanggal ?? '2026-12-01', isi.diterima ?? null, isi.status ?? 'belum_dibalas',
            isi.dihapus ?? false, isi.diarsipkan ?? false, isi.diimpor ? '2026-12-01T00:00:00Z' : null,
        ],
    );
}

async function tambahDisposisi(n: number, suratKe: number, isi: {
    dari?: string; ke?: string; status?: string; batas?: string | null;
}) {
    // Seperti di aplikasi: setiap disposisi berada di alur surat yang beranggotakan surat induknya.
    const asal = isi.dari ?? 'sesditjen';
    await database.query(
        `INSERT INTO rangkaian_surat (id, kode, asal, status, unit_pencatat_id, judul, tahun)
         VALUES ($1, $2, 'surat_masuk', 'aktif', $3, 'Alur uji', 2026)`,
        [rangkaian(n), `RS-2026-${String(n).padStart(6, '0')}`, asal],
    );
    await database.query(
        `INSERT INTO rangkaian_anggota (id, rangkaian_id, surat_masuk_id, unit_kerja_id, peran, sumber)
         VALUES ($1, $2, $3, $4, 'induk', 'aplikasi')`,
        [anggota(n), rangkaian(n), surat(suratKe), asal],
    );
    await database.query(
        `INSERT INTO surat_distributions (id, surat_masuk_id, source_unit_id, target_unit_id, instruction, status, batas_waktu, rangkaian_id)
         VALUES ($1, $2, $3, $4, 'Instruksi uji', $5, $6, $7)`,
        [disposisi(n), surat(suratKe), asal, isi.ke ?? 'dir_bppt', isi.status ?? 'sent', isi.batas ?? null, rangkaian(n)],
    );
}

const barisAudit = async () => (await database.query<{ changes: any; user_id: string | null }>(
    `SELECT changes, user_id FROM audit_log WHERE entity_type = 'deadline_digest' ORDER BY created_at, changes->>'stage' DESC`,
)).rows;

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database);
    await database.exec(`
        INSERT INTO unit_kerja (id, name) VALUES
            ('sesditjen', 'Sekretariat <Ditjen>'), ('dir_bppt', 'Dit. BPPT'), ('dir_ptep', 'Dit. PTEP'), ('dir_uji', 'Dit. Uji')
            ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;
        INSERT INTO users (id, email, role, unit_kerja_id, is_active) VALUES
            ('${pengguna(1)}', 'tu@contoh.test', 'admin_unit', 'sesditjen', true),
            ('${pengguna(2)}', 'bppt@contoh.test', 'admin_unit', 'dir_bppt', true),
            ('${pengguna(3)}', 'ptep@contoh.test', 'admin_unit', 'dir_ptep', true),
            ('${pengguna(4)}', 'uji@contoh.test', 'admin_unit', 'dir_uji', true),
            ('${pengguna(5)}', 'staf@contoh.test', 'staff', 'sesditjen', true),
            ('${pengguna(6)}', 'nonaktif@contoh.test', 'admin_unit', 'sesditjen', false),
            ('${pengguna(7)}', 'super@contoh.test', 'super_admin', NULL, true),
            ('${pengguna(8)}', 'tanpa-baris@contoh.test', 'admin_unit', 'dir_bppt', true);
        -- Hanya yang menyalakan "Notifikasi email" yang boleh dikirimi.
        INSERT INTO user_preferences (user_id, email_notifications) VALUES
            ('${pengguna(1)}', true), ('${pengguna(2)}', true), ('${pengguna(3)}', false), ('${pengguna(4)}', true),
            ('${pengguna(5)}', true), ('${pengguna(6)}', true), ('${pengguna(7)}', true);
    `);

    // Sesditjen: tiga surat belum diproses yang boleh dihitung untuk admin unit.
    await tambahSurat(1, 'sesditjen', { diterima: '2026-12-10', tanggal: '2026-11-01' });
    await tambahSurat(2, 'sesditjen', { sifat: 'Terbatas', tanggal: '2026-12-20' });
    await tambahSurat(14, 'sesditjen', { tanggal: '2026-12-22' });
    await tambahDisposisi(14, 14, { status: 'rejected', batas: '2026-12-01' });
    // Tidak dihitung: kelas di atas plafon, sudah selesai, dihapus, diarsipkan, impor data lama.
    await tambahSurat(3, 'sesditjen', { sifat: 'Rahasia', tanggal: '2026-10-01' });
    await tambahSurat(4, 'sesditjen', { status: 'sudah_dibalas', tanggal: '2026-09-01' });
    await tambahSurat(5, 'sesditjen', { dihapus: true, tanggal: '2026-09-01' });
    await tambahSurat(6, 'sesditjen', { diarsipkan: true, tanggal: '2026-09-01' });
    await tambahSurat(13, 'sesditjen', { diimpor: true, tanggal: '2026-09-01' });
    // Sudah didisposisikan ke BPPT (sedang diproses di Sesditjen).
    await tambahSurat(7, 'sesditjen', {});
    await tambahDisposisi(7, 7, { batas: '2026-12-20' });
    await tambahSurat(8, 'sesditjen', {});
    await tambahDisposisi(8, 8, { status: 'received', batas: '2026-12-24' });
    await tambahSurat(9, 'sesditjen', {});
    await tambahDisposisi(9, 9, { batas: '2026-12-23' });
    await tambahSurat(10, 'sesditjen', {});
    await tambahDisposisi(10, 10, { status: 'processed', batas: '2026-12-01' });
    await tambahSurat(11, 'sesditjen', {});
    await tambahDisposisi(11, 11, { batas: '2026-12-30' });
    await tambahSurat(12, 'sesditjen', {});
    await tambahDisposisi(12, 12, { batas: null });
    await tambahSurat(15, 'sesditjen', { dihapus: true });
    await tambahDisposisi(15, 15, { batas: '2026-12-02' });
}, 120_000);

afterAll(async () => { await database?.close(); });

beforeEach(async () => {
    kirim.mockClear();
    holder.emailReady = true;
    vi.stubEnv('SIMSA_DEADLINE_DIGEST_ENABLED', 'true');
    layanan ??= await import('../services/pengingat-tenggat.service');
});

describe('hitungRingkasanTenggat', () => {
    it('menghitung surat belum diproses dengan plafon kelas peran dan definisi daftar Surat Masuk', async () => {
        expect(await layanan.hitungRingkasanTenggat('sesditjen', 'admin_unit', '2026-12-23')).toEqual({
            suratBelumDiproses: 3,
            suratTertuaHari: 13,
            disposisiKeluarTerlambat: 1,
            disposisiMasukTerlambat: 0,
            disposisiMasukJatuhTempo: 0,
        });
    });

    it('menghitung disposisi masuk yang terlambat dan yang jatuh tempo sampai dua hari ke depan', async () => {
        expect(await layanan.hitungRingkasanTenggat('dir_bppt', 'admin_unit', '2026-12-23')).toEqual({
            suratBelumDiproses: 0,
            suratTertuaHari: null,
            disposisiKeluarTerlambat: 0,
            disposisiMasukTerlambat: 1,
            disposisiMasukJatuhTempo: 2,
        });
        // Sehari kemudian, disposisi berbatas 23 Desember ikut terlambat.
        expect(await layanan.hitungRingkasanTenggat('dir_bppt', 'admin_unit', '2026-12-24')).toMatchObject({
            disposisiMasukTerlambat: 2,
            disposisiMasukJatuhTempo: 1,
        });
    });

    it('tidak menghitung apa pun untuk peran tanpa kelas yang boleh dibaca', async () => {
        expect(await layanan.hitungRingkasanTenggat('sesditjen', 'tamu', '2026-12-23')).toMatchObject({
            suratBelumDiproses: 0,
            suratTertuaHari: null,
        });
    });
});

describe('kirimPengingatTenggat', () => {
    it('diam selama sakelar mati, SMTP belum siap, atau akhir pekan', async () => {
        for (const nilai of ['', 'false', '1', 'yes']) {
            vi.stubEnv('SIMSA_DEADLINE_DIGEST_ENABLED', nilai);
            expect(await layanan.kirimPengingatTenggat({ now: RABU, kirim })).toEqual({ status: 'disabled' });
        }
        vi.stubEnv('SIMSA_DEADLINE_DIGEST_ENABLED', ' TRUE ');
        holder.emailReady = false;
        expect(await layanan.kirimPengingatTenggat({ now: RABU, kirim })).toEqual({ status: 'not_configured' });
        holder.emailReady = true;
        expect(await layanan.kirimPengingatTenggat({ now: SABTU, kirim })).toEqual({ status: 'weekend' });

        expect(kirim).not.toHaveBeenCalled();
        expect(await barisAudit()).toEqual([]);
    });

    it('mengirim satu email berisi jumlah saja kepada admin unit yang menyalakan notifikasi email', async () => {
        const hasil = await layanan.kirimPengingatTenggat({ now: RABU, kirim });
        expect(hasil).toEqual({
            status: 'sent', tanggal: '2026-12-23', penerima: 3, terkirim: 2, gagal: 0, tanpaTenggat: 1, belumDikirim: 0,
        });

        const email = Object.fromEntries(kirim.mock.calls.map(([isi]) => [isi.to, isi]));
        expect(Object.keys(email).sort()).toEqual(['bppt@contoh.test', 'tu@contoh.test']);

        const tu = email['tu@contoh.test'];
        expect(tu.subject).toBe('[SIMSA] Ringkasan tenggat surat, Rabu, 23 Desember 2026');
        expect(tu.text).toContain('Ringkasan tenggat surat Sekretariat <Ditjen> per Rabu, 23 Desember 2026:');
        expect(tu.text).toContain('- Surat masuk belum diproses: 3 (terlama 13 hari)');
        expect(tu.text).toContain('- Disposisi yang dikirim unit Anda dan melewati batas waktu di unit tujuan: 1');
        expect(tu.text).not.toContain('Disposisi masuk');
        expect(tu.html).toContain('Sekretariat &lt;Ditjen&gt;');
        expect(tu.html).not.toContain('<Ditjen>');

        const bppt = email['bppt@contoh.test'];
        expect(bppt.text).toContain('- Disposisi masuk yang melewati batas waktu: 1');
        expect(bppt.text).toContain('- Disposisi masuk yang jatuh tempo dalam 2 hari: 2');
        expect(bppt.text).not.toContain('Surat masuk belum diproses:');

        for (const isi of [tu, bppt]) {
            for (const teks of RAHASIA) {
                expect(isi.text).not.toContain(teks);
                expect(isi.html).not.toContain(teks);
            }
            expect(isi.text).toContain('/distribusi');
            expect(isi.text).toContain('/surat/masuk?status=belum_diproses&urutan=belum_diproses_terlama');
        }
    });

    it('mencatat klaim dan hasil di Audit Log sebagai tindakan sistem, tanpa alamat penerima', async () => {
        const baris = await barisAudit();
        expect(baris.map(b => b.changes)).toEqual([
            { stage: 'started', tanggal: '2026-12-23' },
            {
                stage: 'result', hasil: 'sent',
                after: { tanggal: '2026-12-23', penerima: 3, terkirim: 2, gagal: 0, tanpaTenggat: 1, belumDikirim: 0 },
            },
        ]);
        expect(baris.every(b => b.user_id === null)).toBe(true);
        expect(JSON.stringify(baris)).not.toContain('@');
    });

    it('tidak mengirim dua kali pada tanggal WIB yang sama', async () => {
        expect(await layanan.kirimPengingatTenggat({ now: RABU, kirim })).toEqual({ status: 'already_sent' });
        expect(await layanan.kirimPengingatTenggat({ now: new Date('2026-12-23T09:00:00.000Z'), kirim })).toEqual({ status: 'already_sent' });
        expect(kirim).not.toHaveBeenCalled();
        expect(await barisAudit()).toHaveLength(2);
    });

    it('melaporkan pengiriman yang gagal tanpa menghentikan penerima lain', async () => {
        kirim.mockImplementation(async (isi) => {
            if (isi.to === 'tu@contoh.test') return { sent: false as const, status: 'failed' as const, error: 'ditolak' } as any;
            if (isi.to === 'bppt@contoh.test') throw new Error('sambungan putus');
            return { sent: true as const, status: 'sent' as const, messageId: 'uji' };
        });
        expect(await layanan.kirimPengingatTenggat({ now: KAMIS, kirim })).toEqual({
            status: 'incomplete', tanggal: '2026-12-24', penerima: 3, terkirim: 0, gagal: 2, tanpaTenggat: 1, belumDikirim: 0,
        });
        kirim.mockImplementation(async () => ({ sent: true as const, status: 'sent' as const, messageId: 'uji' }));
        // Hari itu sudah diklaim: kegagalan tidak memicu kiriman ulang.
        expect(await layanan.kirimPengingatTenggat({ now: KAMIS, kirim })).toEqual({ status: 'already_sent' });
    });

    it('berhenti mengirim saat batas waktu habis dan menyebut jumlah yang belum dikirim', async () => {
        expect(await layanan.kirimPengingatTenggat({ now: JUMAT, kirim, batasWaktuMs: 0 })).toEqual({
            status: 'incomplete', tanggal: '2026-12-25', penerima: 3, terkirim: 0, gagal: 0, tanpaTenggat: 0, belumDikirim: 3,
        });
        expect(kirim).not.toHaveBeenCalled();
    });

    it('memakai tanggal WIB, bukan UTC, untuk hari kerja dan tenggat', async () => {
        const hasil = await layanan.kirimPengingatTenggat({ now: SENIN_PAGI, kirim });
        expect(hasil).toMatchObject({ status: 'sent', tanggal: '2026-12-28', terkirim: 2 });
    });

    it('tidak mengklaim hari bila tidak ada penerima', async () => {
        await database.exec(`UPDATE user_preferences SET email_notifications = false`);
        expect(await layanan.kirimPengingatTenggat({ now: new Date('2026-12-29T00:30:00.000Z'), kirim })).toEqual({ status: 'no_recipients' });
        expect((await barisAudit()).some(b => b.changes.tanggal === '2026-12-29')).toBe(false);
    });
});
