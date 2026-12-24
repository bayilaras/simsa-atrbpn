import type { PGlite } from '@electric-sql/pglite';

/**
 * Reproduce the protected grant-admin bootstrap boundary for PGlite tests.
 * `pgTrgm: true` juga memasang pg_trgm sebagai administrator (seperti grants
 * 0001/0003) — wajib untuk rantai yang menjalankan 0049_lacak_trgm; PGlite
 * harus dibuat dengan `extensions: { pgcrypto, pg_trgm }`.
 */
export async function enterTestMigratorRole(database: PGlite, options: { pgTrgm?: boolean } = {}): Promise<void> {
    if (options.pgTrgm) await database.exec('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await database.exec(`
        CREATE EXTENSION IF NOT EXISTS pgcrypto;
        CREATE ROLE simsa_api_runtime NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        CREATE ROLE simsa_event_runtime NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        CREATE ROLE simsa_worker_runtime NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        CREATE ROLE simsa_final_cleanup NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        CREATE ROLE simsa_maintenance NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        CREATE ROLE simsa_migrator NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        CREATE ROLE simsa_backup_reader NOLOGIN
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT NOBYPASSRLS;
        GRANT simsa_migrator TO postgres;
        ALTER SCHEMA public OWNER TO simsa_migrator;
        SET ROLE simsa_migrator;
    `);
}

/**
 * Uji dengan rantai migrasi terpotong tetap membaca tabel lewat skema Drizzle
 * terbaru. Kolom yang ditambahkan migrasi 0060 dipasang di sini tanpa kunci
 * asing dan pengamannya, karena tabel rangkaian belum tentu ada pada rantai itu.
 */
export async function tambahKolomArsip0060(database: PGlite): Promise<void> {
    await database.exec(`
        ALTER TABLE arsip ADD COLUMN IF NOT EXISTS rangkaian_id uuid;
        ALTER TABLE arsip_items ADD COLUMN IF NOT EXISTS source_surat_masuk_id uuid;
        ALTER TABLE arsip_items ADD COLUMN IF NOT EXISTS source_surat_keluar_id uuid;
    `);
}
