-- Optimasi indeks performa kueri panas, FK yang belum terindeks,
-- fillfactor shared_rate_limits (HOT updates), dan cakupan pg_trgm / FTS arsip.

-- 1. Aktifkan ruang HOT update pada tabel rate-limit yang sering di-UPDATE.
ALTER TABLE "public"."shared_rate_limits" SET (fillfactor = 70);--> statement-breakpoint

-- 2. Indeks autentikasi, sesi, akun, dan verifikasi Better Auth.
CREATE INDEX IF NOT EXISTS "idx_sessions_user_id"
    ON "sessions" ("user_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_accounts_user_id"
    ON "accounts" ("user_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_verifications_identifier"
    ON "verifications" ("identifier");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_verifications_expires_at"
    ON "verifications" ("expires_at");--> statement-breakpoint

-- 3. Indeks tabel alur persetujuan & tanda tangan digital (sebelumnya nol indeks sekunder).
CREATE INDEX IF NOT EXISTS "idx_approval_requests_entity_updated"
    ON "approval_requests" ("entity_type", "entity_id", "updated_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_approval_steps_approver_pending"
    ON "approval_steps" ("approver_id", "created_at" DESC)
    WHERE "status" = 'pending';--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_approval_steps_request_order"
    ON "approval_steps" ("request_id", "step_order");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_approval_history_request_created"
    ON "approval_history" ("request_id", "created_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_approval_history_step_id"
    ON "approval_history" ("step_id")
    WHERE "step_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_digital_signatures_entity"
    ON "digital_signatures" ("entity_type", "entity_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_keluar_pending_approver"
    ON "surat_keluar" ("current_approver_id")
    WHERE "approval_status" = 'pending' AND "is_deleted" IS NOT TRUE;--> statement-breakpoint

-- 4. Indeks daftar aktif dengan tie-breaker (created_at DESC, id DESC),
--    urutan tanggal surat, tempat sampah, dan daftar global super_admin.
CREATE INDEX IF NOT EXISTS "idx_surat_masuk_aktif_unit_created_id"
    ON "surat_masuk" ("unit_kerja_id", "created_at" DESC, "id" DESC)
    WHERE "is_deleted" IS NOT TRUE AND "is_archived" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_masuk_global_created_id"
    ON "surat_masuk" ("created_at" DESC, "id" DESC)
    WHERE "is_deleted" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_masuk_unit_tanggal_id"
    ON "surat_masuk" ("unit_kerja_id", "tanggal_surat" DESC, "id" DESC)
    WHERE "is_deleted" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_masuk_unit_tahun_nomor"
    ON "surat_masuk" ("unit_kerja_id", "tahun", "nomor_surat")
    WHERE "is_deleted" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_masuk_deleted_unit"
    ON "surat_masuk" ("unit_kerja_id", "deleted_at" DESC NULLS LAST, "id" DESC)
    WHERE "is_deleted" IS TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_keluar_aktif_unit_created_id"
    ON "surat_keluar" ("unit_kerja_id", "created_at" DESC, "id" DESC)
    WHERE "is_deleted" IS NOT TRUE AND "is_archived" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_keluar_global_created_id"
    ON "surat_keluar" ("created_at" DESC, "id" DESC)
    WHERE "is_deleted" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_keluar_unit_tanggal_id"
    ON "surat_keluar" ("unit_kerja_id", "tanggal_surat" DESC, "id" DESC)
    WHERE "is_deleted" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_keluar_unit_tahun_nomor"
    ON "surat_keluar" ("unit_kerja_id", "tahun", "nomor_surat")
    WHERE "is_deleted" IS NOT TRUE;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_keluar_deleted_unit"
    ON "surat_keluar" ("unit_kerja_id", "deleted_at" DESC NULLS LAST, "id" DESC)
    WHERE "is_deleted" IS TRUE;--> statement-breakpoint

-- 5. Indeks distribusi, rangkaian, peminjaman, lokasi simpan, akses, audit, & arsip.
CREATE INDEX IF NOT EXISTS "idx_surat_distributions_surat_masuk_sent"
    ON "surat_distributions" ("surat_masuk_id", "sent_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_distributions_source_status_sent"
    ON "surat_distributions" ("source_unit_id", "status", "sent_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_distributions_target_status_sent"
    ON "surat_distributions" ("target_unit_id", "status", "sent_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_distributions_rangkaian_full"
    ON "surat_distributions" ("rangkaian_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_surat_distributions_penyelesaian_sk"
    ON "surat_distributions" ("penyelesaian_surat_keluar_id")
    WHERE "penyelesaian_surat_keluar_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_rangkaian_surat_pencatat_status"
    ON "rangkaian_surat" ("unit_pencatat_id", "status");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_rangkaian_surat_klasifikasi_item"
    ON "rangkaian_surat" ("klasifikasi_item_id")
    WHERE "klasifikasi_item_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_rangkaian_surat_lanjutan_dari"
    ON "rangkaian_surat" ("lanjutan_dari_id")
    WHERE "lanjutan_dari_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_rangkaian_surat_digabung_ke"
    ON "rangkaian_surat" ("digabung_ke_id")
    WHERE "digabung_ke_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_rangkaian_peserta_rangkaian_full"
    ON "rangkaian_peserta" ("rangkaian_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_rangkaian_koreksi_rangkaian_diajukan"
    ON "rangkaian_koreksi_berkas" ("rangkaian_id", "diajukan_at" DESC, "id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_archive_lending_arsip_borrow"
    ON "archive_lending" ("arsip_id", "borrow_date" DESC)
    WHERE "arsip_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_archive_lending_location_borrow"
    ON "archive_lending" ("storage_location_id", "borrow_date" DESC)
    WHERE "storage_location_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_archive_lending_borrower_borrow"
    ON "archive_lending" ("borrower_id", "borrow_date" DESC)
    WHERE "borrower_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_archive_lending_borrow_date"
    ON "archive_lending" ("borrow_date" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_storage_locations_unit_parent"
    ON "storage_locations" ("unit_kerja_id", "parent_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_storage_locations_parent"
    ON "storage_locations" ("parent_id")
    WHERE "parent_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_record_access_grants_approved_expires"
    ON "record_access_grants" ("expires_at")
    WHERE "status" = 'approved';--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_record_access_grants_target_requested"
    ON "record_access_grants" ("target_user_id", "requested_at" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_record_access_grants_entity"
    ON "record_access_grants" ("entity_type", "entity_id");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_audit_log_user_created_id"
    ON "audit_log" ("user_id", "created_at" DESC, "id" DESC)
    WHERE "user_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_audit_log_created_id"
    ON "audit_log" ("created_at" DESC, "id" DESC);--> statement-breakpoint

DROP INDEX IF EXISTS "idx_audit_log_created_at";--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_unit_created_id"
    ON "arsip" ("unit_kerja_id", "created_at" DESC, "id" DESC);--> statement-breakpoint

DROP INDEX IF EXISTS "idx_arsip_unit_created";--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_global_created_id"
    ON "arsip" ("created_at" DESC, "id" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_arsip_verified_trigger_retention"
    ON "arsip" ("unit_kerja_id", "tanggal_kadaluarsa")
    WHERE "legal_hold" = false
      AND "rule_provenance_status" = 'verified'
      AND "current_retention_trigger_event_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_unit_created_id"
    ON "dosir" ("unit_kerja_id", "created_at" DESC, "id" DESC);--> statement-breakpoint

DROP INDEX IF EXISTS "idx_dosir_unit_created";--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_global_created_id"
    ON "dosir" ("created_at" DESC, "id" DESC);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perm_transfer_items_evidence_att"
    ON "permanent_transfer_manifest_items" ("evidence_attachment_id")
    WHERE "evidence_attachment_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perm_transfer_events_evidence_att"
    ON "permanent_transfer_events" ("evidence_attachment_id")
    WHERE "evidence_attachment_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_bulk_upload_items_arsip"
    ON "bulk_upload_items" ("arsip_id")
    WHERE "arsip_id" IS NOT NULL;--> statement-breakpoint

-- 6. Indeks antrean pemindaian malware yang cocok penuh dengan predikat worker.
CREATE INDEX IF NOT EXISTS "idx_file_attachments_scan_work_queue"
    ON "file_attachments" ("created_at" ASC, "id" ASC)
    WHERE "malware_scan_status" <> 'clean'
       OR "integrity_status" <> 'verified'
       OR "sha256" IS NULL
       OR "sha256" !~* '^[a-f0-9]{64}$';--> statement-breakpoint

DROP INDEX IF EXISTS "idx_file_attachments_pending_scan_queue";--> statement-breakpoint

-- 7. Melengkapi indeks trigram (pg_trgm) agar klausa OR(... ILIKE ...) dapat
--    memakai BitmapOr, serta indeks GIN tsvector pada arsip.
CREATE INDEX IF NOT EXISTS "idx_perf_trgm_surat_masuk_nomor_raw"
    ON "surat_masuk" USING gin ("nomor_surat" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_surat_masuk_kepada"
    ON "surat_masuk" USING gin ("kepada" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_surat_masuk_keterangan"
    ON "surat_masuk" USING gin ("keterangan" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_surat_keluar_nomor_raw"
    ON "surat_keluar" USING gin ("nomor_surat" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_dosir_judul"
    ON "dosir" USING gin ("judul" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_dosir_kode"
    ON "dosir" USING gin ("kode" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_dosir_deskripsi"
    ON "dosir" USING gin ("deskripsi" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_arsip_nomor_berkas"
    ON "arsip" USING gin ("nomor_berkas" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_arsip_uraian_berkas"
    ON "arsip" USING gin ("uraian_berkas" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_arsip_nomor_surat_orig"
    ON "arsip" USING gin ("nomor_surat_original" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_arsip_perihal_orig"
    ON "arsip" USING gin ("perihal_original" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_arsip_kode_klasifikasi"
    ON "arsip" USING gin ("kode_klasifikasi" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_perf_trgm_arsip_keterangan"
    ON "arsip" USING gin ("keterangan" gin_trgm_ops);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "arsip_fulltext_fts_gin_idx"
    ON "arsip" USING gin (
        to_tsvector(
            'simple',
            coalesce("uraian_berkas", '') || ' '
            || coalesce("perihal_original", '') || ' '
            || coalesce("nomor_surat_original", '') || ' '
            || coalesce("nomor_berkas", '') || ' '
            || coalesce("extracted_text", '')
        )
    );
