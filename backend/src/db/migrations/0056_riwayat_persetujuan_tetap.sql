-- Riwayat persetujuan surat keluar tidak dapat terhapus lewat cascade.
--
-- approval_history sudah append-only untuk peran API (UPDATE dan DELETE
-- dicabut di 0032), tetapi empat foreign key memakai ON DELETE CASCADE.
-- Aksi cascade dijalankan dengan hak pemilik tabel anak, sehingga DELETE pada
-- approval_requests atau surat_keluar menghapus riwayat, langkah, dan tanda
-- tangan meski pencabutan itu berlaku. Aplikasi tidak pernah menghapus surat
-- keluar (penghapusan adalah soft delete) atau baris persetujuan, jadi RESTRICT
-- tidak mengubah alur apa pun; ia hanya menolak penghapusan yang dulu diam-diam
-- membawa bukti ikut terhapus.
--
-- Pencabutan DELETE lewat grant tidak cukup: konvergensi grant
-- (grants/0002) memberi ulang DELETE ke semua tabel setiap kali dijalankan.
-- Karena itu perlindungannya berada di skema: RESTRICT dan trigger di bawah.
--
-- TRUNCATE tidak memicu trigger baris; itu dipakai pemulihan dan fixture uji.
--
-- Pembatalan: kembalikan keempat constraint ke ON DELETE CASCADE dan
-- DROP TRIGGER approval_history_append_only / DROP FUNCTION
-- protect_approval_history().

ALTER TABLE "approval_history"
    DROP CONSTRAINT "approval_history_request_id_approval_requests_id_fk",
    ADD CONSTRAINT "approval_history_request_id_approval_requests_id_fk"
        FOREIGN KEY ("request_id") REFERENCES "public"."approval_requests"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;--> statement-breakpoint

ALTER TABLE "approval_steps"
    DROP CONSTRAINT "approval_steps_request_id_approval_requests_id_fk",
    ADD CONSTRAINT "approval_steps_request_id_approval_requests_id_fk"
        FOREIGN KEY ("request_id") REFERENCES "public"."approval_requests"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;--> statement-breakpoint

ALTER TABLE "approval_requests"
    DROP CONSTRAINT "approval_requests_entity_id_surat_keluar_id_fk",
    ADD CONSTRAINT "approval_requests_entity_id_surat_keluar_id_fk"
        FOREIGN KEY ("entity_id") REFERENCES "public"."surat_keluar"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;--> statement-breakpoint

ALTER TABLE "digital_signatures"
    DROP CONSTRAINT "digital_signatures_entity_id_surat_keluar_id_fk",
    ADD CONSTRAINT "digital_signatures_entity_id_surat_keluar_id_fk"
        FOREIGN KEY ("entity_id") REFERENCES "public"."surat_keluar"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."protect_approval_history"() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = pg_catalog, public
AS $$
BEGIN
    RAISE EXCEPTION 'Riwayat persetujuan tidak dapat diubah atau dihapus'
        USING ERRCODE = '55000';
END $$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "approval_history_append_only" ON "approval_history";--> statement-breakpoint

CREATE TRIGGER "approval_history_append_only"
    BEFORE UPDATE OR DELETE ON "approval_history"
    FOR EACH ROW EXECUTE FUNCTION "public"."protect_approval_history"();--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."protect_approval_history"() FROM PUBLIC;
