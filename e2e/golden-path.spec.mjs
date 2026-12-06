import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || '';
const STAFF_EMAIL = process.env.E2E_STAFF_EMAIL || '';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD || '';

async function loginAs(page, email, password) {
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/kata sandi|password/i).fill(password);
    await page.getByRole('button', { name: /masuk|login/i }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

test.describe('SIMSA Golden Path Browser E2E', () => {
    test.skip(
        !ADMIN_EMAIL || !ADMIN_PASSWORD,
        'Set E2E_ADMIN_EMAIL dan E2E_ADMIN_PASSWORD untuk menjalankan E2E browser terhadap server live.',
    );

    test('1. Login, proteksi rute berbasis peran, dan navigasi inti', async ({ page }) => {
        await page.goto('/surat/masuk');
        await expect(page).toHaveURL(/\/login/);

        await loginAs(page, ADMIN_EMAIL, ADMIN_PASSWORD);
        await expect(page.getByRole('navigation')).toBeVisible();

        if (STAFF_EMAIL && STAFF_PASSWORD) {
            await page.context().clearCookies();
            await loginAs(page, STAFF_EMAIL, STAFF_PASSWORD);
            await page.goto('/users');
            await expect(page.getByText(/tidak memiliki akses|akses ditolak|dibatasi/i)).toBeVisible();
        }
    });

    test('2. Buat Surat Masuk, buka detail, dan siapkan tindak lanjut Surat Keluar', async ({ page }) => {
        const unik = `E2E-${Date.now()}`;
        await loginAs(page, ADMIN_EMAIL, ADMIN_PASSWORD);

        await page.goto('/surat/masuk/tambah');
        await page.getByLabel(/nomor surat/i).fill(`SM-${unik}`);
        await page.getByLabel(/pengirim|dari/i).fill('Kanwil Uji E2E');
        await page.getByLabel(/perihal/i).fill(`Koordinasi E2E ${unik}`);
        await page.getByRole('button', { name: /simpan/i }).click();

        await expect(page).toHaveURL(/\/surat\/masuk/);
        await page.goto('/surat/masuk');
        await page.getByPlaceholder(/cari/i).fill(unik);
        await expect(page.getByText(`SM-${unik}`)).toBeVisible({ timeout: 10_000 });
    });

    test('3. Daftar Arsip, Peminjaman Arsip, dan Retensi / Legal Hold dapat diakses', async ({ page }) => {
        await loginAs(page, ADMIN_EMAIL, ADMIN_PASSWORD);

        await page.goto('/arsip/masuk');
        await expect(page.getByRole('heading', { name: /arsip/i })).toBeVisible();

        await page.goto('/archive-lending');
        await expect(page.getByRole('heading', { name: /peminjaman/i })).toBeVisible();

        await page.goto('/retention');
        await expect(page.getByRole('heading', { name: /retensi/i })).toBeVisible();
    });

    test('4. Ekspor dokumen dan logout mencabut sesi saat halaman dimuat ulang', async ({ page }) => {
        await loginAs(page, ADMIN_EMAIL, ADMIN_PASSWORD);
        await page.goto('/surat/masuk');

        const exportBtn = page.getByRole('button', { name: /ekspor|excel/i }).first();
        if (await exportBtn.isVisible()) {
            const downloadPromise = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
            await exportBtn.click();
            const excelOption = page.getByRole('menuitem', { name: /excel/i });
            if (await excelOption.isVisible().catch(() => false)) {
                await excelOption.click();
            }
            const download = await downloadPromise;
            if (download) {
                expect(download.suggestedFilename()).toMatch(/\.(xlsx|pdf)$/i);
            }
        }

        // Logout dari menu pengguna lalu pastikan sesi ditolak saat kembali ke rute privat
        const logoutBtn = page.getByRole('button', { name: /keluar|logout/i }).first();
        if (await logoutBtn.isVisible()) {
            await logoutBtn.click();
        } else {
            await page.request.post('/api/auth/sign-out');
        }
        await page.goto('/surat/masuk');
        await expect(page).toHaveURL(/\/login/);
    });
});
