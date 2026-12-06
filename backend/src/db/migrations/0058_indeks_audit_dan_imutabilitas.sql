-- Indeks kueri panas hasil audit, keunikan peminjaman aktif & surel pengguna,
-- serta imutabilitas rekaman final (autentikasi & penyusutan_items).
--
-- 1. Peminjaman ganda pada arsip atau boks yang masih dipinjam/terlambat dan
--    duplikasi surel pengguna (tanpa beda huruf besar/kecil) dicegah lewat
--    indeks unik parsial/ekspresi setelah pemeriksaan duplikat data.
-- 2. Indeks pendukung kueri daftar, join kunci asing, dan antrean pemindaian
--    lampiran menutup full table scan pada tabel operasional.
-- 3. Trigger imutabilitas melindungi baris penyusutan_items pada batch yang
--    sudah berstatus 'executed' serta baris autentikasi yang sudah memiliki
--    bukti PDF final (file_lampiran IS NOT NULL) dari UPDATE maupun DELETE.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "archive_lending"
         WHERE "arsip_id" IS NOT NULL AND "status" IN ('borrowed', 'overdue')
         GROUP BY "arsip_id" HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'archive_lending memuat lebih dari satu peminjaman aktif untuk arsip yang sama; selesaikan duplikat sebelum migrasi 0058.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "archive_lending"
         WHERE "storage_location_id" IS NOT NULL AND "status" IN ('borrowed', 'overdue')
         GROUP BY "storage_location_id" HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'archive_lending memuat lebih dari satu peminjaman aktif untuk lokasi simpan yang sama; selesaikan duplikat sebelum migrasi 0058.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "users"
         GROUP BY lower("email") HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'users memuat duplikat email tanpa beda huruf besar/kecil; selesaikan duplikat sebelum migrasi 0058.';
    END IF;
END $$;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "archive_lending_active_arsip_uidx"
    ON "archive_lending" ("arsip_id")
    WHERE "arsip_id" IS NOT NULL AND "status" IN ('borrowed', 'overdue');--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "archive_lending_active_box_uidx"
    ON "archive_lending" ("storage_location_id")
    WHERE "storage_location_id" IS NOT NULL AND "status" IN ('borrowed', 'overdue');--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "users_email_lower_uidx"
    ON "users" (lower("email"));--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_archive_lending_status_due_date"
    ON "archive_lending" ("status", "due_date");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_items_arsip_nomor"
    ON "arsip_items" ("arsip_id", "nomor_item");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_penyusutan_items_batch_urut"
    ON "penyusutan_items" ("penyusutan_id", "nomor_urut");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_penyusutan_items_arsip"
    ON "penyusutan_items" ("arsip_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_penyusutan_arsip_unit_created"
    ON "penyusutan_arsip" ("unit_kerja_id", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_unit_created"
    ON "arsip" ("unit_kerja_id", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_storage_location"
    ON "arsip" ("storage_location_id")
    WHERE "storage_location_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_disposal_batch"
    ON "arsip" ("disposal_batch_id")
    WHERE "disposal_batch_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_inactive_transfer_batch"
    ON "arsip" ("inactive_transfer_batch_id")
    WHERE "inactive_transfer_batch_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_tunjuk_silang_target_active"
    ON "tunjuk_silang" ("target_type", "target_id")
    WHERE "cancelled_at" IS NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_unit_created"
    ON "dosir" ("unit_kerja_id", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_surat_masuk_surat"
    ON "dosir_surat_masuk" ("surat_masuk_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_surat_keluar_surat"
    ON "dosir_surat_keluar" ("surat_keluar_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_vital_unit_created"
    ON "arsip_vital" ("unit_kerja_id", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_terjaga_unit_created"
    ON "arsip_terjaga" ("unit_kerja_id", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_layanan_arsip_arsip"
    ON "layanan_arsip" ("arsip_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_layanan_arsip_pemohon_created"
    ON "layanan_arsip" ("diajukan_oleh", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_elektronik_hash"
    ON "arsip_elektronik" ("hash_sha256")
    WHERE "hash_sha256" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_elektronik_autentikasi"
    ON "arsip_elektronik" ("autentikasi_id")
    WHERE "autentikasi_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_preservasi_track_elektronik_performed"
    ON "preservasi_track" ("arsip_elektronik_id", "performed_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_file_attachments_pending_scan_queue"
    ON "file_attachments" ("created_at" ASC, "id" ASC)
    WHERE "malware_scan_status" <> 'clean' OR "integrity_status" <> 'verified' OR "sha256" IS NULL;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."protect_executed_penyusutan_items"() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "public"."penyusutan_arsip" pa
         WHERE pa."id" = OLD."penyusutan_id" AND pa."status" = 'executed'
    ) THEN
        RAISE EXCEPTION 'Item penyusutan pada batch yang sudah dieksekusi bersifat imutabel dan tidak dapat diubah atau dihapus'
            USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "penyusutan_items_executed_immutable" ON "penyusutan_items";--> statement-breakpoint

CREATE TRIGGER "penyusutan_items_executed_immutable"
    BEFORE UPDATE OR DELETE ON "penyusutan_items"
    FOR EACH ROW EXECUTE FUNCTION "public"."protect_executed_penyusutan_items"();--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."protect_executed_penyusutan_items"() FROM PUBLIC;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."protect_finalized_autentikasi"() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    IF OLD."file_lampiran" IS NOT NULL THEN
        RAISE EXCEPTION 'Berita acara autentikasi yang sudah difinalisasi bersifat imutabel dan tidak dapat diubah atau dihapus'
            USING ERRCODE = '55000';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "autentikasi_finalized_immutable" ON "autentikasi";--> statement-breakpoint

CREATE TRIGGER "autentikasi_finalized_immutable"
    BEFORE UPDATE OR DELETE ON "autentikasi"
    FOR EACH ROW EXECUTE FUNCTION "public"."protect_finalized_autentikasi"();--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."protect_finalized_autentikasi"() FROM PUBLIC;
