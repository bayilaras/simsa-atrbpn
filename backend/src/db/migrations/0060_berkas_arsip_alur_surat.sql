-- Berkas arsip yang berasal dari satu alur surat (rangkaian).
--
-- Sampai migrasi ini, "diberkaskan" hanya menandai rangkaian: tidak ada baris
-- arsip, lokasi simpan, atau retensi yang terhubung dengannya. Arsip dari
-- surat dibuat satu per satu lewat source_surat_id. Dua kolom berikut
-- menghubungkan keduanya tanpa mengubah arsip yang sudah ada:
--
--   arsip.rangkaian_id            satu rangkaian paling banyak punya satu
--                                 berkas arsip (indeks unik parsial).
--   arsip_items.source_surat_*    surat anggota rangkaian yang menjadi butir
--                                 berkas; paling banyak satu yang terisi.
--
-- Kompatibilitas:
-- - Pengaman 0021 hanya bekerja untuk arsip ber-source_surat_id. Berkas dari
--   rangkaian tidak memakai source_surat_id (dijaga CHECK di bawah), jadi
--   pengaman itu tidak tersentuh dan is_archived surat anggota tidak berubah:
--   kepemilikan surat tetap pada unit pencatatnya, berkasnya pada unit
--   pengolah. Surat anggota tetap terkunci oleh status rangkaian (0046).
-- - Kolom baru nullable tanpa default: ADD COLUMN hanya mengubah katalog.
--   Arsip lama, arsip manual, dan arsip impor tidak ditulis ulang.
-- - Hak akses: kolom baru mengikuti hak tabelnya; tidak ada tabel baru, jadi
--   tidak ada GRANT tambahan (lihat grants/0002).
-- - Snapshot aturan (arsip_rule_snapshots) tidak berubah: berkas dari
--   rangkaian didaftarkan dengan snapshot awal yang sama seperti arsip surat.
--
-- Pengaman baru (pola 0021): berkas dari rangkaian tidak dapat dihapus atau
-- dipindahkan ke rangkaian lain, dan hanya rangkaian yang sudah diberkaskan
-- yang dapat memiliki berkas arsip.
--
-- Pembatalan (setelah backend yang membaca kolom ini tidak lagi berjalan dan
-- tidak ada baris yang memakainya):
--   DROP TRIGGER arsip_rangkaian_integrity_guard ON arsip;
--   DROP FUNCTION enforce_arsip_rangkaian_integrity();
--   ALTER TABLE arsip_items DROP COLUMN source_surat_masuk_id, DROP COLUMN source_surat_keluar_id;
--   ALTER TABLE arsip DROP COLUMN rangkaian_id;

ALTER TABLE "arsip"
    ADD COLUMN IF NOT EXISTS "rangkaian_id" uuid;--> statement-breakpoint

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arsip_rangkaian_id_fk') THEN
        ALTER TABLE "arsip"
            ADD CONSTRAINT "arsip_rangkaian_id_fk"
            FOREIGN KEY ("rangkaian_id") REFERENCES "rangkaian_surat"("id") ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arsip_rangkaian_bukan_surat_tunggal_check') THEN
        ALTER TABLE "arsip"
            ADD CONSTRAINT "arsip_rangkaian_bukan_surat_tunggal_check"
            CHECK ("rangkaian_id" IS NULL OR "source_surat_id" IS NULL);
    END IF;
END $$;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "arsip_rangkaian_uidx"
    ON "arsip" ("rangkaian_id") WHERE "rangkaian_id" IS NOT NULL;--> statement-breakpoint

ALTER TABLE "arsip_items"
    ADD COLUMN IF NOT EXISTS "source_surat_masuk_id" uuid;--> statement-breakpoint

ALTER TABLE "arsip_items"
    ADD COLUMN IF NOT EXISTS "source_surat_keluar_id" uuid;--> statement-breakpoint

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arsip_items_source_surat_masuk_fk') THEN
        ALTER TABLE "arsip_items"
            ADD CONSTRAINT "arsip_items_source_surat_masuk_fk"
            FOREIGN KEY ("source_surat_masuk_id") REFERENCES "surat_masuk"("id") ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arsip_items_source_surat_keluar_fk') THEN
        ALTER TABLE "arsip_items"
            ADD CONSTRAINT "arsip_items_source_surat_keluar_fk"
            FOREIGN KEY ("source_surat_keluar_id") REFERENCES "surat_keluar"("id") ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'arsip_items_satu_surat_sumber_check') THEN
        ALTER TABLE "arsip_items"
            ADD CONSTRAINT "arsip_items_satu_surat_sumber_check"
            CHECK (num_nonnulls("source_surat_masuk_id", "source_surat_keluar_id") <= 1);
    END IF;
END $$;--> statement-breakpoint

-- Satu surat paling banyak satu butir dalam satu berkas.
CREATE UNIQUE INDEX IF NOT EXISTS "arsip_items_arsip_surat_masuk_uidx"
    ON "arsip_items" ("arsip_id", "source_surat_masuk_id") WHERE "source_surat_masuk_id" IS NOT NULL;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "arsip_items_arsip_surat_keluar_uidx"
    ON "arsip_items" ("arsip_id", "source_surat_keluar_id") WHERE "source_surat_keluar_id" IS NOT NULL;--> statement-breakpoint

-- Pencarian balik: surat ini menjadi butir berkas arsip yang mana.
CREATE INDEX IF NOT EXISTS "arsip_items_source_surat_masuk_idx"
    ON "arsip_items" ("source_surat_masuk_id") WHERE "source_surat_masuk_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "arsip_items_source_surat_keluar_idx"
    ON "arsip_items" ("source_surat_keluar_id") WHERE "source_surat_keluar_id" IS NOT NULL;--> statement-breakpoint

CREATE OR REPLACE FUNCTION enforce_arsip_rangkaian_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.rangkaian_id IS NOT NULL THEN
            RAISE EXCEPTION 'Berkas arsip dari rangkaian tidak dapat dihapus; gunakan alur penyusutan'
                USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.rangkaian_id IS NOT NULL
       AND NEW.rangkaian_id IS DISTINCT FROM OLD.rangkaian_id THEN
        RAISE EXCEPTION 'Tautan berkas arsip ke rangkaian tidak dapat diubah'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.rangkaian_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR OLD.rangkaian_id IS NULL)
       AND NOT EXISTS (
           SELECT 1 FROM rangkaian_surat
           WHERE id = NEW.rangkaian_id AND status = 'diberkaskan'
       ) THEN
        RAISE EXCEPTION 'Berkas arsip hanya dapat dibuat untuk rangkaian yang sudah diberkaskan'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END $$;--> statement-breakpoint

DROP TRIGGER IF EXISTS arsip_rangkaian_integrity_guard ON arsip;--> statement-breakpoint

CREATE TRIGGER arsip_rangkaian_integrity_guard
BEFORE INSERT OR UPDATE OR DELETE ON arsip
FOR EACH ROW EXECUTE FUNCTION enforce_arsip_rangkaian_integrity();
