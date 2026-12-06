import { sql } from 'drizzle-orm';
import { ConflictError, ValidationError } from '../../utils/errors.js';
import { PESAN_KONFLIK_BERSAMAAN } from '../../utils/deadlock-retry.js';
import { sanitizeSatuBaris } from '../../middlewares/sanitize.middleware.js';
import auditLogService, { type CriticalAuditContext } from '../audit-log.service.js';
import { lockRangkaian, type Tx } from './deps.js';
import { rowsOf } from './sql-rows.js';

const teks = (nilai: unknown): string => sanitizeSatuBaris(nilai == null ? '' : String(nilai));

const KOLOM_SENSITIF_KELUAR = ['nomorSurat', 'perihal', 'klasifikasiKeamanan'] as const;
type KolomSensitifKeluar = (typeof KOLOM_SENSITIF_KELUAR)[number];

const NORMALISASI_KELUAR: Record<KolomSensitifKeluar, (nilai: unknown) => string> = {
    nomorSurat: teks,
    perihal: teks,
    klasifikasiKeamanan: (nilai) => {
        const t = teks(nilai);
        return (t === '' ? 'terbatas' : t).toLowerCase().replace(/[\s-]+/g, '_');
    },
};

export interface GuardSuratKeluarHasil {
    rangkaianId: string;
    auditTertunda: { kolom: string[]; alasan: string; before: Record<KolomSensitifKeluar, string | null> } | null;
}

export async function identitasSuratKeluarDikunciBerkas(tx: Tx, suratKeluarId: string): Promise<boolean> {
    if (typeof (tx as { execute?: unknown })?.execute !== 'function') return false;
    const [baris] = rowsOf<{ dikunci: boolean }>(await tx.execute(sql`
        SELECT EXISTS (
            SELECT 1 FROM rangkaian_anggota a JOIN rangkaian_surat rs ON rs.id = a.rangkaian_id
            WHERE a.surat_keluar_id = ${suratKeluarId} AND rs.status = 'diberkaskan'
        ) AS dikunci`));
    return baris?.dikunci === true;
}

export async function guardSuratKeluarMutation(tx: Tx, ctx: {
    suratKeluarId: string;
    perubahan: Record<string, unknown> | 'hapus';
    alasan?: string | null;
    audit?: CriticalAuditContext;
    perubahanOtomatis?: Partial<Record<KolomSensitifKeluar, string>>;
    alasanOtomatis?: string;
}): Promise<GuardSuratKeluarHasil | null> {
    if (typeof (tx as { execute?: unknown })?.execute !== 'function') return null;
    const [sk] = rowsOf<{ nomor_surat: string | null; perihal: string | null; klasifikasi_keamanan: string | null }>(
        await tx.execute(sql`
            SELECT nomor_surat, perihal, klasifikasi_keamanan FROM surat_keluar WHERE id = ${ctx.suratKeluarId} FOR UPDATE`),
    );
    if (!sk) return null;
    const lama: Record<KolomSensitifKeluar, string | null> = {
        nomorSurat: sk.nomor_surat,
        perihal: sk.perihal,
        klasifikasiKeamanan: sk.klasifikasi_keamanan,
    };
    const perubahan = ctx.perubahan;
    const berubah = (sumber: Record<string, unknown>) => KOLOM_SENSITIF_KELUAR.filter((nama) => sumber[nama] !== undefined
        && NORMALISASI_KELUAR[nama](sumber[nama]) !== NORMALISASI_KELUAR[nama](lama[nama]));
    const kolomPengguna: string[] = perubahan === 'hapus' ? ['hapus'] : berubah(perubahan);
    const kolomOtomatis = perubahan === 'hapus' || !ctx.perubahanOtomatis ? []
        : berubah(ctx.perubahanOtomatis).filter((nama) => !kolomPengguna.includes(nama));
    const kolom = [...kolomPengguna, ...kolomOtomatis];
    if (kolom.length === 0) return null;

    const bacaKeanggotaan = async () => rowsOf<{ rangkaian_id: string }>(await tx.execute(sql`
        SELECT rangkaian_id FROM rangkaian_anggota WHERE surat_keluar_id = ${ctx.suratKeluarId}`))[0]?.rangkaian_id ?? null;
    let rangkaianId = await bacaKeanggotaan();
    if (!rangkaianId) return null;
    let rangkaian: Awaited<ReturnType<typeof lockRangkaian>>[number] | undefined;
    for (let percobaan = 1; ; percobaan += 1) {
        [rangkaian] = await lockRangkaian(tx, [rangkaianId]);
        const ulang = await bacaKeanggotaan();
        if (rangkaian && ulang === rangkaianId) break;
        if (!ulang || percobaan >= 2) throw new ConflictError(PESAN_KONFLIK_BERSAMAAN);
        rangkaianId = ulang;
    }

    if (rangkaian.status === 'diberkaskan') {
        throw new ConflictError('Surat ini bagian dari berkas rangkaian yang sudah diberkaskan; nomor, perihal, klasifikasi keamanan, dan penghapusan dikunci.');
    }
    const alasan = (kolomPengguna.length > 0 ? ctx.alasan : ctx.alasan?.trim() || ctx.alasanOtomatis)?.trim() ?? '';
    if (rangkaian.status === 'selesai' && alasan.length < 10) {
        throw new ValidationError('Perubahan nomor/perihal/klasifikasi atau penghapusan surat keluar dalam rangkaian selesai wajib disertai alasan (minimal 10 karakter).');
    }
    const auditTertunda = ctx.audit && alasan.length >= 10 ? { kolom, alasan, before: lama } : null;
    return { rangkaianId, auditTertunda };
}

export async function recordSuratKeluarMutationAudit(
    tx: Tx,
    guard: GuardSuratKeluarHasil | null,
    suratKeluarId: string,
    audit?: CriticalAuditContext,
): Promise<void> {
    if (!guard?.auditTertunda || !audit) return;
    await auditLogService.logActionOrThrow({
        ...audit,
        action: 'update',
        entityType: 'rangkaian_surat',
        entityId: guard.rangkaianId,
        changes: { koreksiAnggota: true, suratKeluarId, ...guard.auditTertunda },
    }, tx);
}
