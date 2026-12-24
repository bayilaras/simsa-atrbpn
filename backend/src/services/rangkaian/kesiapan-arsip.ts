import { sql } from 'drizzle-orm';
import { db } from '../../config/database.js';
import type { DbTransaction } from '../../db/transaction.js';
import { anggotaMemblokirSql, disposisiTerbukaSql, type RangkaianStatus } from '../rangkaian.service.js';
import { rowsOf } from './sql-rows.js';

type Executor = DbTransaction | typeof db;
type SuratJenis = 'surat_masuk' | 'surat_keluar';

/**
 * Keadaan rangkaian yang menentukan lewat jalur mana suratnya diarsipkan.
 * Hanya angka dan id; tidak ada isi surat.
 */
export interface KesiapanArsipRangkaian {
    rangkaianId: string;
    kode: string;
    status: RangkaianStatus;
    asal: string;
    /** Disposisi sent/received dalam rangkaian. */
    disposisiTerbuka: number;
    /** Surat keluar anggota yang masih draft/menunggu/ditolak. */
    suratKeluarTertahan: number;
    /** Berkas arsip rangkaian ini, bila sudah ada. */
    berkasArsipId: string | null;
}

interface Baris {
    rangkaian_id: string; kode: string; status: RangkaianStatus; asal: string;
    disposisi_terbuka: number; anggota_blokir: number; berkas_arsip_id: string | null;
}

function keKesiapan(row: Baris): KesiapanArsipRangkaian {
    return {
        rangkaianId: row.rangkaian_id,
        kode: row.kode,
        status: row.status,
        asal: row.asal,
        disposisiTerbuka: Number(row.disposisi_terbuka ?? 0),
        suratKeluarTertahan: Number(row.anggota_blokir ?? 0),
        berkasArsipId: row.berkas_arsip_id,
    };
}

// Alias luar wajib `rs`: builder penghalang memakai a/k/r/d/sm/ma di dalam subkuerinya.
const KOLOM = sql`rs.id::text AS rangkaian_id, rs.kode, rs.status, rs.asal,
    ${disposisiTerbukaSql(sql.raw('rs.id'))} AS disposisi_terbuka,
    ${anggotaMemblokirSql(sql.raw('rs.id'))} AS anggota_blokir,
    (SELECT ar.id::text FROM arsip ar WHERE ar.rangkaian_id = rs.id LIMIT 1) AS berkas_arsip_id`;

export async function kesiapanArsipRangkaian(rangkaianId: string, executor: Executor = db): Promise<KesiapanArsipRangkaian | null> {
    const [row] = rowsOf<Baris>(await executor.execute(sql`
        SELECT ${KOLOM} FROM rangkaian_surat rs WHERE rs.id = ${rangkaianId}`));
    return row ? keKesiapan(row) : null;
}

/** Kesiapan rangkaian tempat surat ini menjadi anggota; null untuk surat tanpa rangkaian. */
export async function kesiapanArsipSurat(jenis: SuratJenis, suratId: string, executor: Executor = db): Promise<KesiapanArsipRangkaian | null> {
    const kolomAnggota = sql.raw(jenis === 'surat_masuk' ? 'ag.surat_masuk_id' : 'ag.surat_keluar_id');
    const [row] = rowsOf<Baris>(await executor.execute(sql`
        SELECT ${KOLOM}
          FROM rangkaian_anggota ag
          JOIN rangkaian_surat rs ON rs.id = ag.rangkaian_id
         WHERE ${kolomAnggota} = ${suratId}
         ORDER BY rs.created_at, rs.id
         LIMIT 1`));
    return row ? keKesiapan(row) : null;
}

/**
 * Surat anggota rangkaian diarsipkan utuh lewat rangkaiannya, bukan per
 * lembar: selama rangkaian masih aktif atau selesai, dan sesudah rangkaian
 * punya berkas arsip. Dikecualikan: rangkaian data lama, dan rangkaian yang
 * diberkaskan sebelum berkas arsip dibuat dari rangkaian (jalur lama tetap
 * berlaku untuk keduanya).
 */
export function arsipMelaluiRangkaian(k: KesiapanArsipRangkaian | null): boolean {
    if (!k || k.asal === 'data_lama') return false;
    if (k.berkasArsipId) return true;
    return k.status === 'aktif' || k.status === 'selesai';
}

/** Alasan surat satuan tidak dapat diarsipkan, untuk ditampilkan apa adanya; null bila boleh. */
export function alasanArsipSatuanDitahan(k: KesiapanArsipRangkaian | null): string | null {
    if (!k || !arsipMelaluiRangkaian(k)) return null;
    if (k.berkasArsipId) {
        return `Surat ini sudah menjadi bagian dari berkas arsip alur surat ${k.kode}, jadi tidak diarsipkan lagi satu per satu.`;
    }
    // Tanpa jumlah disposisi atau surat keluar yang tertahan: teks ini juga dibaca pemilik surat
    // anggota yang bukan pencatat maupun pengolah, dan hitungan itu mencakup surat yang tersamar baginya.
    if (k.status === 'aktif') {
        return `Surat ini masih ditangani dalam alur surat ${k.kode}. `
            + 'Setelah alurnya selesai, arsipkan seluruh alurnya lewat Arsipkan Berkas pada panel Alur Surat.';
    }
    return `Surat ini bagian dari alur surat ${k.kode}. Arsipkan seluruh alurnya lewat Arsipkan Berkas pada panel Alur Surat.`;
}
