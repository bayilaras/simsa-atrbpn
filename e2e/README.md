# SIMSA End-to-End (E2E) Testing

Folder ini berisi skenario E2E browser Playwright untuk 4 alur Golden Path SIMSA:

1. **Autentikasi & Proteksi Rute per Peran** (redirect `/login`, `RoleGuard` lintas peran).
2. **Alur Persuratan Inti** (registrasi Surat Masuk -> pencarian/detail -> tindak lanjut).
3. **Kearsipan, Peminjaman, & Retensi / Legal Hold**.
4. **Ekspor Berkas & Logout** (verifikasi unduhan + pencabutan sesi setelah reload).

## Cara Menjalankan

Pastikan stack lokal/staging berjalan (`frontend` + `backend` + PostgreSQL), lalu jalankan:

```bash
E2E_BASE_URL=http://127.0.0.1:5173 \
E2E_ADMIN_EMAIL=admin@example.test \
E2E_ADMIN_PASSWORD='<kata-sandi-uji>' \
npx --yes @playwright/test test --config=e2e/playwright.config.mjs
```

Catatan: Pengujian otomatis E2E full-stack HTTP+Express+Better Auth+CSRF+DB (tanpa mock router/auth/DB) yang selalu berjalan di CI terletak di `backend/src/__tests__/live-fullstack-golden-path.e2e.test.ts`.
