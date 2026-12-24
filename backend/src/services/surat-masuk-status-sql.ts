import { sql, type SQL } from 'drizzle-orm';

/**
 * Fakta tindak lanjut surat masuk sebagai SQL. Satu definisi untuk status alur
 * di halaman detail (rangkaian/aksi.ts) dan untuk penanda "sedang diproses" di
 * daftar, statistik, ekspor, dan laporan.
 */

/** Ada disposisi hidup untuk surat masuk ini; disposisi yang ditolak tidak dihitung. */
export function adaDisposisiSql(suratMasukId: SQL): SQL {
    return sql`EXISTS (SELECT 1 FROM surat_distributions d
                        WHERE d.surat_masuk_id = ${suratMasukId} AND d.status <> 'rejected')`;
}

/**
 * "Sudah ditindaklanjuti" (spec §656, D7): ada relasi aktif `balasan`/`tindak_lanjut`
 * ke anggota `a` dari surat keluar yang masih hidup (GC#29 — soft delete tidak
 * membatalkan relasi, jadi SK terhapus harus disaring di sini). Relasi `menjelaskan`/
 * `merujuk` bukan tindak lanjut. Sengaja tanpa syarat approval_status (spec: "hidup").
 *
 * Untuk surat masuk (`suratMasukId` diisi), `balasan_untuk` lama dari surat keluar
 * hidup juga dihitung (spec:656) — satu definisi dengan cabang D7
 * `sm_belum_ditindaklanjuti` (P4 Task 16 amandemen item 13). Surat keluar tetap
 * hanya memakai relasi. Fakta auto-selesai P1 (hanya balasan approved) sengaja berbeda.
 *
 * Kueri pemanggil harus menyediakan alias `a` (rangkaian_anggota surat itu).
 */
export function adaTindakLanjutSql(suratMasukId?: SQL): SQL {
    const relasi = sql`EXISTS (SELECT 1 FROM rangkaian_relasi r
                          JOIN rangkaian_anggota da ON da.id = r.dari_anggota_id
                          JOIN surat_keluar k ON k.id = da.surat_keluar_id
                         WHERE r.ke_anggota_id = a.id AND r.cancelled_at IS NULL
                           AND r.jenis_relasi IN ('balasan', 'tindak_lanjut')
                           AND k.is_deleted IS NOT TRUE)`;
    if (!suratMasukId) return relasi;
    return sql`(${relasi} OR EXISTS (SELECT 1 FROM surat_keluar bk
                          WHERE bk.balasan_untuk = ${suratMasukId} AND bk.is_deleted IS NOT TRUE))`;
}

// Kolom baris luar ditulis lengkap dengan nama tabelnya: kueri pemakai membaca
// surat_masuk tanpa alias, dan Drizzle menulis kolom di dalam sql`` tanpa nama tabel.
const ID_SURAT_MASUK = sql.raw('surat_masuk.id');
const BELUM_SELESAI = sql.raw(`coalesce(surat_masuk.status, 'belum_dibalas') <> 'sudah_dibalas'`);

/** Sudah ada disposisi hidup atau tindak lanjut; alias `a` disediakan di sini. */
function adaProsesSql(): SQL {
    return sql`(${adaDisposisiSql(ID_SURAT_MASUK)}
        OR EXISTS (SELECT 1 FROM (SELECT 1) AS satu
                     LEFT JOIN rangkaian_anggota a ON a.surat_masuk_id = ${ID_SURAT_MASUK}
                    WHERE ${adaTindakLanjutSql(ID_SURAT_MASUK)}))`;
}

/**
 * Surat masuk "sedang diproses": belum selesai (status bukan sudah_dibalas),
 * tetapi sudah didisposisikan atau sudah ada tindak lanjutnya.
 */
export function sedangDiprosesSql(): SQL {
    return sql`(${BELUM_SELESAI} AND ${adaProsesSql()})`;
}

/**
 * Surat masuk "selesai tanpa balasan": sudah selesai lewat alur surat
 * (Tandai Selesai atau catatan penyelesaian disposisi), bukan data lama, dan
 * tidak ada surat keluar balasan atau tindak lanjutnya. Surat lama yang
 * statusnya diisi dari register tetap "sudah dibalas".
 */
export function selesaiTanpaBalasanSql(): SQL {
    return sql`(NOT ${BELUM_SELESAI} AND EXISTS (SELECT 1 FROM rangkaian_anggota a
                     JOIN rangkaian_surat rs ON rs.id = a.rangkaian_id
                    WHERE a.surat_masuk_id = ${ID_SURAT_MASUK} AND rs.asal <> 'data_lama'
                      AND NOT ${adaTindakLanjutSql(ID_SURAT_MASUK)}))`;
}

/** Surat masuk "belum diproses": belum selesai dan belum ada disposisi maupun tindak lanjut. */
export function belumDiprosesSql(): SQL {
    return sql`(${BELUM_SELESAI} AND NOT ${adaProsesSql()})`;
}

/** Peringkat untuk urutan daftar: 0 belum diproses, 1 sedang diproses, 2 sudah selesai. */
export function peringkatTindakLanjutSql(): SQL {
    return sql`(CASE WHEN NOT ${BELUM_SELESAI} THEN 2 WHEN ${adaProsesSql()} THEN 1 ELSE 0 END)`;
}

/** Nilai filter status daftar yang dihitung dari fakta tindak lanjut, bukan dari kolom status. */
export const STATUS_TINDAK_LANJUT_TERHITUNG = ['belum_diproses', 'sedang_diproses'] as const;

/** Syarat WHERE untuk filter status daftar surat masuk; nilai lain dibandingkan dengan kolom status. */
export function syaratStatusTerhitungSql(status: string): SQL | null {
    if (status === 'sedang_diproses') return sedangDiprosesSql();
    if (status === 'belum_diproses') return belumDiprosesSql();
    return null;
}
