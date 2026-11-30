/**
 * Unduhan awal berkas halaman Dashboard.
 *
 * Tanpa ini, berkas Dashboard baru diminta setelah pemeriksaan layanan dan
 * sesi selesai, sehingga pengguna melihat tiga layar tunggu berurutan. Dimulai
 * dari main.jsx, unduhannya berjalan bersamaan dengan pemeriksaan sesi. Modul
 * yang sama dipakai lazy() di App.jsx, jadi tidak ada unduhan ganda. Kegagalan
 * di sini diabaikan: lazy() memuat ulang dan menangani galatnya sendiri.
 */
export function mulaiMuatHalamanAwal(pathname, { muatDashboard = () => import('@/pages/Dashboard') } = {}) {
    if (pathname !== '/') return null
    const unduhan = Promise.resolve().then(muatDashboard)
    unduhan.catch(() => {})
    return unduhan
}
