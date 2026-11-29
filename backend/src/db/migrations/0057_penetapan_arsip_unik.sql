-- Satu penetapan vital dan satu penetapan terjaga per arsip.
--
-- Pembuatan penetapan memasukkan baris tanpa memeriksa penetapan yang sudah
-- ada, dan tidak ada indeks unik pada arsip_id. Klik ganda atau dua admin
-- sekaligus menghasilkan dua penetapan untuk satu arsip dengan status proteksi
-- atau pelaporan yang berbeda; daftar, statistik, dan cetakan Daftar Arsip
-- Vital/Terjaga lalu menghitungnya dua kali. Penetapan tidak punya status
-- "berakhir": ia diubah atau dihapus, sehingga penetapan ulang setelah dihapus
-- tetap menjadi satu baris dan indeks penuh pada arsip_id cukup.
--
-- Duplikat yang sudah ada tidak dibuang otomatis: memilih penetapan mana yang
-- benar adalah keputusan data. Migrasi berhenti dan menyebut kueri pemeriksanya;
-- selesaikan duplikat (ubah atau hapus lewat aplikasi), lalu jalankan ulang.
--   SELECT arsip_id, count(*) FROM arsip_vital GROUP BY arsip_id HAVING count(*) > 1;
--   SELECT arsip_id, count(*) FROM arsip_terjaga GROUP BY arsip_id HAVING count(*) > 1;
--
-- Pembatalan: DROP INDEX arsip_vital_arsip_uidx; DROP INDEX arsip_terjaga_arsip_uidx;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "arsip_vital" GROUP BY "arsip_id" HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'arsip_vital memuat lebih dari satu penetapan untuk arsip yang sama; selesaikan duplikat sebelum migrasi 0057 (lihat komentar berkas migrasi).';
    END IF;
    IF EXISTS (SELECT 1 FROM "arsip_terjaga" GROUP BY "arsip_id" HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'arsip_terjaga memuat lebih dari satu penetapan untuk arsip yang sama; selesaikan duplikat sebelum migrasi 0057 (lihat komentar berkas migrasi).';
    END IF;
END $$;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "arsip_vital_arsip_uidx" ON "arsip_vital" ("arsip_id");--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "arsip_terjaga_arsip_uidx" ON "arsip_terjaga" ("arsip_id");
