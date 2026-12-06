// backend/src/services/rangkaian-daftar.service.ts
import { sql, type SQL } from 'drizzle-orm';
import { db } from '../config/database.js';
import {
    aliasAman, barisDari, cocokUnitRekamanSql, dalamCakupanPengawas, dalamCakupanPengawasSql, jangkauanSql, kecocokanUnitRekaman, resolveKonteksBaca,
    type KonteksBaca,
} from './access/visibility-spec.js';
import { readRefKey, recordAccessService, type ReadAccessResult, type ReadExecutor, type ReadRef } from './record-access.service.js';
import { judulRangkaianTampil } from './rangkaian-judul.js';
import { BATAS_NODE_DETAIL } from './rangkaian-read.service.js';
import { uuidArraySql } from './rangkaian/sql-rows.js';

export type DaftarRangkaianFilter = {
    unitPengolahId?: string;
    status?: 'aktif' | 'selesai' | 'diberkaskan';
    asal?: 'surat_masuk' | 'inisiatif' | 'data_lama';
    page: number;
    limit: number;
};
export type PenggunaDaftar = { id: string; role: string; unitKerjaId: string | null; email?: string; name?: string | null };

export type RangkaianRingkas = {
    id: string;
    kode: string;
    status: string;
    asal: string;
    tahun: number;
    judul: string;
    unitPencatat: { id: string; nama: string | null };
    unitPengolah: { id: string; nama: string | null } | null;
    /**
     * B-I1 (A-I3 / P4-D-15): pembaca penuh (owner/pengawas/peserta) = semua anggota;
     * tier 'anggota' = anggota yang terbaca saja (setara getDetail); tidak dapat dibuka = null.
     */
    jumlahAnggota: number | null;
    selesaiAt: string | null;
    diberkaskanAt: string | null;
    /** FR:35: tautan/aksi memakai mode baca — true hanya bila GET /api/rangkaian/:id akan mengembalikan 200. */
    dapatDibuka: boolean;
};

type BarisRangkaian = {
    id: string; kode: string; status: string; asal: string; judul: string; tahun: number;
    unit_pencatat_id: string; unit_pencatat_nama: string | null;
    unit_pengolah_id: string | null; unit_pengolah_nama: string | null;
    selesai_at: string | null; diberkaskan_at: string | null;
    induk_surat_masuk_id: string | null; induk_surat_keluar_id: string | null;
    jumlah_anggota: number;
};

/**
 * Cakupan daftar dirakit dari predikat P2 (satu sumber, §4.3):
 * - pemilik: unit pencatat cocok dengan kecocokan unit rekaman pengguna (super_admin = semua,
 *   staff/auditor = unitnya sendiri, tanpa jangkauan lintas unit — D5);
 * - pengawas: FULL_ADMIN + unit efektif is_unit_pengawas, atas pencatat ditjen/sesditjen/dir_*;
 * - peserta: unit efektif ∈ jangkauan(R) (§4.5; termasuk rangkaian_peserta bila flag data lama menyala).
 *
 * Lingkup rangkaian (pencatat ∨ pengawas ∨ jangkauan §4.5) untuk alias tabel
 * rangkaian_surat; dipakai juga D7 (Task 16).
 *
 * Alias divalidasi dengan `aliasAman` yang diekspor dari `visibility-spec.ts`
 * (bukan regex sendiri) supaya alias ini tunduk pada aturan yang sama dengan
 * `visibleSql`/`jangkauanRekamanSql`/`klasifikasiRekamanSql`: menolak
 * identifier bukan alias sederhana DAN menolak alias berprefiks `jk_` atau
 * bernama `ra`/`g`/`j` (dicadangkan untuk subkueri internal
 * jangkauanUnitsSql/jangkauanSql/grantAktifSql/jangkauanRekamanSql). `alias`
 * di sini SELALU dikualifikasi (`${alias}.unit_pencatat_id`, `${alias}.id`)
 * sebelum disisipkan sebagai SQLWrapper mentah ke `jangkauanSql` — jangan
 * mengubahnya menjadi kolom telanjang, karena `jangkauanSql`/
 * `jangkauanUnitsSql` tidak memvalidasi argumen `rangkaianId` itu sendiri
 * (lihat JSDoc-nya di `visibility-spec.ts`); kolom telanjang berisiko diam-diam
 * terikat ke tabel internal fungsi-fungsi itu.
 */
export function lingkupRangkaianSql(ctx: KonteksBaca, alias = 'r'): SQL {
    const a = aliasAman(alias);
    const bagian: SQL[] = [cocokUnitRekamanSql(kecocokanUnitRekaman(ctx.user), sql.raw(`${a}.unit_pencatat_id`))];
    if (ctx.pengawas) bagian.push(dalamCakupanPengawasSql(sql.raw(`${a}.unit_pencatat_id`)));
    if (ctx.unitJangkauan) bagian.push(jangkauanSql(sql.raw(`${a}.id`), ctx.unitJangkauan, ctx.disposisiLamaRead));
    return sql`(${sql.join(bagian, sql` OR `)})`;
}

/**
 * Evaluasi tier baca rangkaian & hitungan anggota terbaca secara batch untuk
 * seluruh baris pada halaman daftar (menggantikan kueri N+1 per baris menjadi <=3 kueri).
 */
export type TingkatBacaRangkaian = 'owner' | 'pengawas' | 'peserta' | 'anggota' | null;

export async function evaluasiTierDanAnggotaBatch(
    user: PenggunaDaftar,
    ctx: KonteksBaca,
    rows: Array<{ id: string; unit_pencatat_id: string }>,
    executor: ReadExecutor = db,
): Promise<{
    tingkat: Map<string, TingkatBacaRangkaian>;
    jumlahTerbaca: Map<string, number>;
}> {
    const tingkat = new Map<string, TingkatBacaRangkaian>();
    const jumlahTerbaca = new Map<string, number>();
    if (rows.length === 0) return { tingkat, jumlahTerbaca };

    const belumPenuh: string[] = [];
    for (const row of rows) {
        if (ctx.user?.role === 'super_admin') {
            tingkat.set(row.id, 'owner');
        } else if (ctx.pengawas && dalamCakupanPengawas(row.unit_pencatat_id)) {
            tingkat.set(row.id, 'pengawas');
        } else {
            belumPenuh.push(row.id);
        }
    }

    if (belumPenuh.length > 0 && ctx.unitJangkauan) {
        const pesertaRows = barisDari<{ id: string; peserta: boolean }>(await executor.execute(sql`
            SELECT r.id::text AS id,
                   ${jangkauanSql(sql.raw('r.id'), ctx.unitJangkauan, ctx.disposisiLamaRead)} AS peserta
              FROM rangkaian_surat r
             WHERE r.id = ANY(${uuidArraySql(belumPenuh)})`));
        for (const p of pesertaRows) {
            if (p.peserta === true) tingkat.set(p.id, 'peserta');
        }
    }

    const kandidatAnggota = belumPenuh.filter((id) => !tingkat.has(id));
    if (kandidatAnggota.length > 0) {
        const anggotaRows = barisDari<{
            rangkaian_id: string;
            jenis: 'surat_masuk' | 'surat_keluar';
            surat_id: string;
        }>(await executor.execute(sql`
            SELECT ranked.rangkaian_id, ranked.jenis, ranked.surat_id
              FROM (
                SELECT a.rangkaian_id::text AS rangkaian_id,
                       CASE WHEN a.surat_masuk_id IS NOT NULL THEN 'surat_masuk' ELSE 'surat_keluar' END AS jenis,
                       coalesce(a.surat_masuk_id, a.surat_keluar_id)::text AS surat_id,
                       ROW_NUMBER() OVER (
                           PARTITION BY a.rangkaian_id
                           ORDER BY (a.peran = 'induk') DESC, a.ditambahkan_at, a.id
                       ) AS rn
                  FROM rangkaian_anggota a
                  LEFT JOIN surat_masuk sm ON sm.id = a.surat_masuk_id
                  LEFT JOIN surat_keluar sk ON sk.id = a.surat_keluar_id
                 WHERE a.rangkaian_id = ANY(${uuidArraySql(kandidatAnggota)})
                   AND coalesce(sm.is_deleted, sk.is_deleted) IS NOT TRUE
              ) ranked
             WHERE ranked.rn <= ${BATAS_NODE_DETAIL}`));

        const akses = anggotaRows.length > 0
            ? await recordAccessService.checkMany(
                user,
                anggotaRows.map((row) => ({ type: row.jenis, id: row.surat_id })),
                executor,
                ctx,
            )
            : new Map<string, ReadAccessResult>();

        const perRangkaian = new Map<string, Array<{ jenis: 'surat_masuk' | 'surat_keluar'; surat_id: string }>>();
        for (const row of anggotaRows) {
            const list = perRangkaian.get(row.rangkaian_id) ?? [];
            list.push({ jenis: row.jenis, surat_id: row.surat_id });
            perRangkaian.set(row.rangkaian_id, list);
        }

        for (const id of kandidatAnggota) {
            const anggota = perRangkaian.get(id) ?? [];
            const adaTerbaca = anggota.some((row) => akses.get(readRefKey({ type: row.jenis, id: row.surat_id }))?.allowed === true);
            if (!adaTerbaca) {
                tingkat.set(id, null);
                continue;
            }
            tingkat.set(id, 'anggota');
            jumlahTerbaca.set(id, anggota.filter((row) => {
                const a = akses.get(readRefKey({ type: row.jenis, id: row.surat_id }));
                return a?.allowed === true && Boolean(a.via);
            }).length);
        }
    }

    return { tingkat, jumlahTerbaca };
}

export const rangkaianDaftarService = {
    async list(user: PenggunaDaftar, filter: DaftarRangkaianFilter) {
        // Satu konteks baca untuk lingkup, setiap checkMany, dan tier per baris di halaman ini.
        const ctx = await resolveKonteksBaca(user, db);
        const where: SQL[] = [sql`r.status <> 'digabung'`, lingkupRangkaianSql(ctx)];
        where.push(filter.asal ? sql`r.asal = ${filter.asal}` : sql`r.asal <> 'data_lama'`);
        if (filter.status) where.push(sql`r.status = ${filter.status}`);
        if (filter.unitPengolahId) where.push(sql`r.unit_pengolah_id = ${filter.unitPengolahId}`);
        const kondisi = sql.join(where, sql` AND `);

        const offset = (filter.page - 1) * filter.limit;
        // P4-C-9: total dihitung terpisah agar halaman di luar rentang tetap melaporkan total yang benar.
        const [countResult, result] = await Promise.all([
            db.execute(sql`SELECT count(*)::int AS total FROM rangkaian_surat r WHERE ${kondisi}`),
            db.execute(sql`
                SELECT r.id, r.kode, r.status, r.asal, r.judul, r.tahun,
                       r.unit_pencatat_id, up.name AS unit_pencatat_nama,
                       r.unit_pengolah_id, uo.name AS unit_pengolah_nama,
                       r.selesai_at, r.diberkaskan_at,
                       ai.surat_masuk_id AS induk_surat_masuk_id, ai.surat_keluar_id AS induk_surat_keluar_id,
                       (SELECT count(*)::int FROM rangkaian_anggota a
                            LEFT JOIN surat_masuk xm ON xm.id = a.surat_masuk_id
                            LEFT JOIN surat_keluar xk ON xk.id = a.surat_keluar_id
                        WHERE a.rangkaian_id = r.id AND coalesce(xm.is_deleted, xk.is_deleted) IS NOT TRUE) AS jumlah_anggota
                FROM rangkaian_surat r
                LEFT JOIN unit_kerja up ON up.id = r.unit_pencatat_id
                LEFT JOIN unit_kerja uo ON uo.id = r.unit_pengolah_id
                LEFT JOIN rangkaian_anggota ai ON ai.rangkaian_id = r.id AND ai.peran = 'induk'
                WHERE ${kondisi}
                ORDER BY coalesce(r.diberkaskan_at, r.selesai_at, r.updated_at) DESC, r.id
                LIMIT ${filter.limit} OFFSET ${offset}`),
        ]);
        const [hitung] = barisDari<{ total: number }>(countResult);
        const total = hitung?.total ?? 0;
        const rows = barisDari<BarisRangkaian>(result);

        const indukRef = new Map<string, ReadRef>();
        for (const row of rows) {
            if (row.induk_surat_masuk_id) indukRef.set(row.id, { type: 'surat_masuk', id: row.induk_surat_masuk_id });
            else if (row.induk_surat_keluar_id) indukRef.set(row.id, { type: 'surat_keluar', id: row.induk_surat_keluar_id });
        }
        const akses: Map<string, ReadAccessResult> = indukRef.size
            ? await recordAccessService.checkMany(user, [...indukRef.values()], db, ctx)
            : new Map();
        const indukTerbaca = (rowId: string) => {
            const ref = indukRef.get(rowId);
            const hasil = ref ? akses.get(readRefKey(ref)) : undefined;
            return Boolean(hasil?.allowed) && !hasil?.masked;
        };

        const { tingkat, jumlahTerbaca } = await evaluasiTierDanAnggotaBatch(user, ctx, rows);
        const jumlahAnggota = (row: BarisRangkaian): number | null => {
            const t = tingkat.get(row.id) ?? null;
            if (t === null) return null;
            if (t === 'anggota') return jumlahTerbaca.get(row.id) ?? 0;
            return row.jumlah_anggota;
        };

        const data: RangkaianRingkas[] = rows.map(row => ({
            id: row.id,
            kode: row.kode,
            status: row.status,
            asal: row.asal,
            tahun: row.tahun,
            judul: judulRangkaianTampil(row.kode, row.judul, !indukTerbaca(row.id)),
            unitPencatat: { id: row.unit_pencatat_id, nama: row.unit_pencatat_nama },
            unitPengolah: row.unit_pengolah_id ? { id: row.unit_pengolah_id, nama: row.unit_pengolah_nama } : null,
            jumlahAnggota: jumlahAnggota(row),
            selesaiAt: row.selesai_at,
            diberkaskanAt: row.diberkaskan_at,
            dapatDibuka: (tingkat.get(row.id) ?? null) !== null,
        }));
        return {
            data,
            pagination: { page: filter.page, limit: filter.limit, total, totalPages: Math.max(1, Math.ceil(total / filter.limit)) },
            meta: { aksiDiizinkan: [] as string[] },
        };
    },
};
