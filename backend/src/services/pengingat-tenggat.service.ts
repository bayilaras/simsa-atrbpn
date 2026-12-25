import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { db } from '../config/database.js';
import { getEmailConfigurationStatus } from '../config/email.js';
import { env } from '../config/env.js';
import { suratDistributions, suratMasuk } from '../db/schema/index.js';
import { escapeHtml } from '../utils/escape-html.js';
import { jakartaDate, selisihHariKalender } from '../utils/jakarta-date.js';
import { createLogger } from '../utils/logger.js';
import { barisDari, kelasUntukRole, klasifikasiInSql } from './access/visibility-spec.js';
import { emailService, type EmailDeliveryResult, type EmailOptions } from './email.service.js';
import { notDataLamaIncomingCondition } from './notification.service.js';
import { belumDiprosesSql } from './surat-masuk-status-sql.js';

/**
 * Pengingat tenggat harian: satu email ringkasan per admin unit yang
 * menyalakan "Notifikasi email". Isinya hanya jumlah. Nomor, perihal,
 * pengirim, dan isi surat tidak pernah ikut, karena email keluar dari
 * aplikasi dan tidak lagi dilindungi gerbang akses.
 *
 * Mati kecuali SIMSA_DEADLINE_DIGEST_ENABLED=true dan SMTP siap.
 */

const log = createLogger('PengingatTenggat');

/** Sama dengan jendela "mendesak" pada notifikasi disposisi (DEADLINE_WINDOW_DAYS). */
export const JENDELA_JATUH_TEMPO_HARI = 2;
const PERAN_PENERIMA = ['admin_unit', 'admin_dirjen', 'admin_sesditjen'] as const;
const MAKS_PENERIMA = 200;
const KIRIM_BERSAMAAN = 3;
/** Fungsi API dibatasi 300 detik; sisanya untuk kueri dan catatan hasil. */
const BATAS_WAKTU_KIRIM_MS = 240_000;
const AKSI_AUDIT = 'send_deadline_digest';
const ENTITAS_AUDIT = 'deadline_digest';

export interface RingkasanTenggat {
    disposisiMasukTerlambat: number;
    disposisiMasukJatuhTempo: number;
    disposisiKeluarTerlambat: number;
    suratBelumDiproses: number;
    /** Umur surat belum diproses yang paling lama, dalam hari kalender WIB. */
    suratTertuaHari: number | null;
}

export type HasilPengingatTenggat =
    | { status: 'disabled' | 'not_configured' | 'weekend' | 'no_recipients' | 'already_sent' }
    | {
        status: 'sent' | 'incomplete';
        tanggal: string;
        penerima: number;
        terkirim: number;
        gagal: number;
        tanpaTenggat: number;
        belumDikirim: number;
    };

interface Penerima {
    id: string;
    email: string;
    role: string;
    unitKerjaId: string;
    unitNama: string;
}

export function pengingatTenggatAktif(source: NodeJS.ProcessEnv = process.env): boolean {
    return source.SIMSA_DEADLINE_DIGEST_ENABLED?.trim().toLowerCase() === 'true';
}

export function adaTenggat(ringkasan: RingkasanTenggat): boolean {
    return ringkasan.disposisiMasukTerlambat > 0
        || ringkasan.disposisiMasukJatuhTempo > 0
        || ringkasan.disposisiKeluarTerlambat > 0
        || ringkasan.suratBelumDiproses > 0;
}

function akhirPekan(tanggal: string): boolean {
    const hari = new Date(`${tanggal}T00:00:00.000Z`).getUTCDay();
    return hari === 0 || hari === 6;
}

function tanggalPanjangDariKalender(tanggal: string): string {
    return new Date(`${tanggal}T00:00:00.000Z`).toLocaleDateString('id-ID', {
        timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
}

/** Teks email. Hanya baris yang jumlahnya lebih dari nol yang ditulis. */
export function susunEmailTenggat(data: {
    unitNama: string;
    tanggal: string;
    ringkasan: RingkasanTenggat;
    frontendUrl: string;
}): Pick<EmailOptions, 'subject' | 'text' | 'html'> {
    const { ringkasan } = data;
    const baris: string[] = [];
    if (ringkasan.disposisiMasukTerlambat > 0) {
        baris.push(`Disposisi masuk yang melewati batas waktu: ${ringkasan.disposisiMasukTerlambat}`);
    }
    if (ringkasan.disposisiMasukJatuhTempo > 0) {
        baris.push(`Disposisi masuk yang jatuh tempo dalam ${JENDELA_JATUH_TEMPO_HARI} hari: ${ringkasan.disposisiMasukJatuhTempo}`);
    }
    if (ringkasan.disposisiKeluarTerlambat > 0) {
        baris.push(`Disposisi yang dikirim unit Anda dan melewati batas waktu di unit tujuan: ${ringkasan.disposisiKeluarTerlambat}`);
    }
    if (ringkasan.suratBelumDiproses > 0) {
        const umur = ringkasan.suratTertuaHari === null
            ? ''
            : ringkasan.suratTertuaHari === 0 ? ' (terlama baru hari ini)' : ` (terlama ${ringkasan.suratTertuaHari} hari)`;
        baris.push(`Surat masuk belum diproses: ${ringkasan.suratBelumDiproses}${umur}`);
    }

    const tautanDisposisi = new URL('/distribusi', data.frontendUrl).toString();
    const tautanSurat = new URL('/surat/masuk?status=belum_diproses&urutan=belum_diproses_terlama', data.frontendUrl).toString();
    const tanggalPanjang = tanggalPanjangDariKalender(data.tanggal);
    const pembuka = `Ringkasan tenggat surat ${data.unitNama} per ${tanggalPanjang}:`;
    const penutup = 'Email ini hanya memuat jumlah, tanpa nomor atau isi surat. Anda menerimanya karena menyalakan '
        + '"Notifikasi email" di Pengaturan > Preferensi. Matikan pilihan itu bila tidak ingin menerimanya lagi.';

    const text = [
        'Selamat pagi,',
        '',
        pembuka,
        '',
        ...baris.map(isi => `- ${isi}`),
        '',
        `Buka disposisi: ${tautanDisposisi}`,
        `Buka surat masuk yang belum diproses: ${tautanSurat}`,
        '',
        penutup,
    ].join('\n');
    const html = [
        '<p>Selamat pagi,</p>',
        `<p>${escapeHtml(pembuka)}</p>`,
        `<ul>${baris.map(isi => `<li>${escapeHtml(isi)}</li>`).join('')}</ul>`,
        `<p><a href="${escapeHtml(tautanDisposisi)}">Buka disposisi</a><br>`
            + `<a href="${escapeHtml(tautanSurat)}">Buka surat masuk yang belum diproses</a></p>`,
        `<p style="color:#555;font-size:12px">${escapeHtml(penutup)}</p>`,
    ].join('\n');

    return { subject: `[SIMSA] Ringkasan tenggat surat, ${tanggalPanjang}`, text, html };
}

async function daftarPenerima(): Promise<Penerima[]> {
    return barisDari<Penerima>(await db.execute(sql`
        SELECT u.id, u.email, u.role, u.unit_kerja_id AS "unitKerjaId", k.name AS "unitNama"
          FROM users u
          JOIN user_preferences p ON p.user_id = u.id AND p.email_notifications IS TRUE
          JOIN unit_kerja k ON k.id = u.unit_kerja_id
         WHERE u.is_active IS TRUE
           AND u.role IN (${sql.join(PERAN_PENERIMA.map(peran => sql`${peran}`), sql`, `)})
         ORDER BY u.unit_kerja_id, u.email
         LIMIT ${MAKS_PENERIMA}
    `));
}

/**
 * Jumlah untuk satu unit, dibatasi kelas keamanan yang boleh dibaca peran itu.
 * Surat masuk memakai definisi "Belum Diproses" yang sama dengan daftar Surat
 * Masuk. Disposisi dihitung tanpa saringan kelas, seperti Disposisi Masuk yang
 * menampilkan semua baris unit tujuan (baris terkendali disamarkan, bukan disembunyikan).
 */
export async function hitungRingkasanTenggat(
    unitKerjaId: string,
    role: string,
    tanggal: string,
): Promise<RingkasanTenggat> {
    const [surat] = await db
        .select({
            jumlah: sql<number>`count(*)::int`,
            tertua: sql<string | null>`min(coalesce(${suratMasuk.tanggalDiterima}, ${suratMasuk.tanggalSurat}))::text`,
        })
        .from(suratMasuk)
        .where(and(
            eq(suratMasuk.unitKerjaId, unitKerjaId),
            sql`${suratMasuk.isArchived} IS NOT TRUE`,
            sql`${suratMasuk.isDeleted} IS NOT TRUE`,
            belumDiprosesSql(),
            klasifikasiInSql(suratMasuk.sifatSurat, kelasUntukRole(role)),
            notDataLamaIncomingCondition(),
        ));

    const batasJendela = sql`(${tanggal}::date + ${JENDELA_JATUH_TEMPO_HARI}::int)`;
    const [disposisi] = await db
        .select({
            masukTerlambat: sql<number>`count(*) filter (where ${suratDistributions.targetUnitId} = ${unitKerjaId}
                and ${suratDistributions.batasWaktu} < ${tanggal}::date)::int`,
            masukJatuhTempo: sql<number>`count(*) filter (where ${suratDistributions.targetUnitId} = ${unitKerjaId}
                and ${suratDistributions.batasWaktu} >= ${tanggal}::date
                and ${suratDistributions.batasWaktu} <= ${batasJendela})::int`,
            keluarTerlambat: sql<number>`count(*) filter (where ${suratDistributions.sourceUnitId} = ${unitKerjaId}
                and ${suratDistributions.targetUnitId} <> ${unitKerjaId}
                and ${suratDistributions.batasWaktu} < ${tanggal}::date)::int`,
        })
        .from(suratDistributions)
        .innerJoin(suratMasuk, eq(suratDistributions.suratMasukId, suratMasuk.id))
        .where(and(
            inArray(suratDistributions.status, ['sent', 'received']),
            isNotNull(suratDistributions.batasWaktu),
            sql`${suratMasuk.isDeleted} IS NOT TRUE`,
            or(
                eq(suratDistributions.targetUnitId, unitKerjaId),
                eq(suratDistributions.sourceUnitId, unitKerjaId),
            ),
        ));

    const jumlahSurat = surat?.jumlah ?? 0;
    const tertua = jumlahSurat > 0 && surat?.tertua ? String(surat.tertua).slice(0, 10) : null;
    return {
        disposisiMasukTerlambat: disposisi?.masukTerlambat ?? 0,
        disposisiMasukJatuhTempo: disposisi?.masukJatuhTempo ?? 0,
        disposisiKeluarTerlambat: disposisi?.keluarTerlambat ?? 0,
        suratBelumDiproses: jumlahSurat,
        suratTertuaHari: tertua ? Math.max(0, selisihHariKalender(tertua, tanggal)) : null,
    };
}

/**
 * Paling banyak satu pengiriman per tanggal WIB. Klaim ditulis ke Audit Log
 * sebelum email pertama, di bawah kunci advisory, sehingga panggilan cron yang
 * terulang tidak mengirim dua kali. Bila proses mati setelah klaim, pengingat
 * hari itu tidak diulang; pengingat hari berikutnya memuat keadaan terbaru.
 */
async function klaimTanggal(tanggal: string): Promise<boolean> {
    return db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('simsa:pengingat-tenggat', 0))`);
        const sudahAda = barisDari<{ ada: number }>(await tx.execute(sql`
            SELECT 1 AS ada FROM audit_log
             WHERE entity_type = ${ENTITAS_AUDIT} AND action = ${AKSI_AUDIT}
               AND changes->>'stage' = 'started' AND changes->>'tanggal' = ${tanggal}
             LIMIT 1
        `));
        if (sudahAda.length > 0) return false;
        await tx.execute(sql`
            INSERT INTO audit_log (action, entity_type, changes)
            VALUES (${AKSI_AUDIT}, ${ENTITAS_AUDIT}, ${JSON.stringify({ stage: 'started', tanggal })}::jsonb)
        `);
        return true;
    });
}

async function catatHasil(hasil: Extract<HasilPengingatTenggat, { tanggal: string }>): Promise<void> {
    const { status, ...angka } = hasil;
    // `after` memakai nama isian Indonesia supaya terbaca di Detail Perubahan Audit Log.
    await db.execute(sql`
        INSERT INTO audit_log (action, entity_type, changes)
        VALUES (${AKSI_AUDIT}, ${ENTITAS_AUDIT}, ${JSON.stringify({ stage: 'result', hasil: status, after: angka })}::jsonb)
    `);
}

export async function kirimPengingatTenggat(opsi: {
    now?: Date;
    kirim?: (email: EmailOptions) => Promise<EmailDeliveryResult>;
    batasWaktuMs?: number;
} = {}): Promise<HasilPengingatTenggat> {
    if (!pengingatTenggatAktif()) return { status: 'disabled' };
    if (!getEmailConfigurationStatus().ready) return { status: 'not_configured' };

    const tanggal = jakartaDate(opsi.now ?? new Date());
    if (akhirPekan(tanggal)) return { status: 'weekend' };

    const penerima = await daftarPenerima();
    if (penerima.length === 0) return { status: 'no_recipients' };
    if (!await klaimTanggal(tanggal)) return { status: 'already_sent' };

    const kirim = opsi.kirim ?? ((email: EmailOptions) => emailService.sendEmail(email));
    const tenggatSelesai = Date.now() + (opsi.batasWaktuMs ?? BATAS_WAKTU_KIRIM_MS);
    // Semua admin satu unit dengan peran yang sama menerima angka yang sama.
    const ringkasanPerKelompok = new Map<string, Promise<RingkasanTenggat>>();
    const ringkasanUntuk = (orang: Penerima) => {
        const kunci = `${orang.unitKerjaId}|${orang.role}`;
        let ringkasan = ringkasanPerKelompok.get(kunci);
        if (!ringkasan) {
            ringkasan = hitungRingkasanTenggat(orang.unitKerjaId, orang.role, tanggal);
            ringkasanPerKelompok.set(kunci, ringkasan);
        }
        return ringkasan;
    };

    let terkirim = 0;
    let gagal = 0;
    let tanpaTenggat = 0;
    let belumDikirim = 0;
    const antrean = [...penerima];
    const pekerja = async () => {
        for (let orang = antrean.shift(); orang; orang = antrean.shift()) {
            if (Date.now() >= tenggatSelesai) {
                belumDikirim += 1;
                continue;
            }
            try {
                const ringkasan = await ringkasanUntuk(orang);
                if (!adaTenggat(ringkasan)) {
                    tanpaTenggat += 1;
                    continue;
                }
                const hasil = await kirim({
                    to: orang.email,
                    ...susunEmailTenggat({ unitNama: orang.unitNama, tanggal, ringkasan, frontendUrl: env.FRONTEND_URL }),
                });
                if (hasil.sent) terkirim += 1;
                else gagal += 1;
            } catch (error) {
                gagal += 1;
                log.error({ err: error, userId: orang.id }, 'Pengingat tenggat gagal untuk satu penerima');
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(KIRIM_BERSAMAAN, penerima.length) }, pekerja));

    const hasil = {
        status: gagal > 0 || belumDikirim > 0 ? 'incomplete' as const : 'sent' as const,
        tanggal,
        penerima: penerima.length,
        terkirim,
        gagal,
        tanpaTenggat,
        belumDikirim,
    };
    // Klaim sudah tersimpan; catatan hasil yang gagal ditulis tidak boleh mengubah jawaban.
    await catatHasil(hasil).catch(error => log.error({ err: error }, 'Catatan hasil pengingat tenggat gagal disimpan'));
    log.info(hasil, 'Pengingat tenggat selesai');
    return hasil;
}
