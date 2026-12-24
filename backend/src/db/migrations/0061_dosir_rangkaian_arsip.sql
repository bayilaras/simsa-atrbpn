-- Dosir (map perkara) dapat menaungi alur surat dan berkas arsip secara
-- langsung, bukan hanya surat lepas.
--
-- Dua tabel penghubung baru, sejajar dengan dosir_surat_masuk dan
-- dosir_surat_keluar. Menghapus dosir menghapus tautannya (CASCADE);
-- rangkaian dan arsip sendiri tidak pernah terhapus lewat tautan ini
-- (RESTRICT), dan keduanya memang tidak dapat dihapus lewat aplikasi.
--
-- Tautan tidak memberi hak baca: isi rangkaian dan arsip tetap diperiksa
-- dengan aturan aksesnya masing-masing saat ditampilkan.
--
-- Hak akses: tabel baru menerima hak DML bawaan untuk simsa_api_runtime
-- (0032) dan konvergensi grants/0002; tidak ada GRANT tambahan.
--
-- Pembatalan: DROP TABLE dosir_arsip; DROP TABLE dosir_rangkaian;

CREATE TABLE IF NOT EXISTS "dosir_rangkaian" (
    "dosir_id" uuid NOT NULL REFERENCES "dosir"("id") ON DELETE CASCADE,
    "rangkaian_id" uuid NOT NULL REFERENCES "rangkaian_surat"("id") ON DELETE RESTRICT,
    "added_at" timestamp DEFAULT now() NOT NULL,
    "added_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
    "notes" text,
    CONSTRAINT "dosir_rangkaian_pk" PRIMARY KEY ("dosir_id", "rangkaian_id")
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_rangkaian_rangkaian"
    ON "dosir_rangkaian" ("rangkaian_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "dosir_arsip" (
    "dosir_id" uuid NOT NULL REFERENCES "dosir"("id") ON DELETE CASCADE,
    "arsip_id" uuid NOT NULL REFERENCES "arsip"("id") ON DELETE RESTRICT,
    "added_at" timestamp DEFAULT now() NOT NULL,
    "added_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
    "notes" text,
    CONSTRAINT "dosir_arsip_pk" PRIMARY KEY ("dosir_id", "arsip_id")
);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "idx_dosir_arsip_arsip"
    ON "dosir_arsip" ("arsip_id");
