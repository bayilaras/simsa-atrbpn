import { canManageUnit } from '@/lib/role-access';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { authService } from '../services/auth.service';
import { clearOfflineStorage } from '../lib/offline-storage';
import { hapusDrafKedaluwarsa, hapusDrafPenggunaLain, hapusSemuaDrafIsian } from '../lib/draf-isian';
import { hapusKeadaanDaftarPenggunaLain, hapusSemuaKeadaanDaftar } from '../lib/keadaan-daftar';
import { hapusFilterArsipPenggunaLain, hapusSemuaFilterArsip } from '../lib/filter-arsip-tersimpan';
import { normalizeAuthenticatedUserUnitScope } from '../lib/unit-kerja-scope';
import {
    aktivitasBersamaTerakhir,
    ambilHalamanKembali,
    bacaWaktuAktivitas,
    catatAktivitasBersama,
    catatKontakServer,
    KODE_SESI_TAK_TERJAWAB,
    KUNCI_AKTIVITAS_BERSAMA,
    KUNCI_KELUAR_BERSAMA,
    lamaTanpaKontak,
    lupakanHalamanKembali,
    PERPANJANG_SESI_SETELAH_MS,
    PESAN_KELUAR_DI_TAB_LAIN,
    PESAN_SESI_BERAKHIR,
    sesiBerakhirKarenaTidakAktif,
    siarkanKeluar,
} from '../lib/sesi-masuk';

const AuthContext = createContext(null);

// Idle timeout configuration
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;       // 30 minutes
const IDLE_WARNING_MS = 25 * 60 * 1000;        // Warning at 25 minutes (5 min before logout)
const ACTIVITY_THROTTLE_MS = 30 * 1000;        // Throttle activity tracking to once per 30 seconds
const SAPU_DRAF_MS = 5 * 60 * 1000;            // Expired form drafts are removed this often

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [idleWarning, setIdleWarning] = useState(false);
    const [signingOut, setSigningOut] = useState(false);
    const [logoutError, setLogoutError] = useState(null);
    // Why the previous session ended, shown on the login page.
    const [sessionNotice, setSessionNotice] = useState(null);
    // Halaman yang dibuka saat sesi sebelumnya berakhir, bila pengguna yang
    // sama masuk lagi (lib/sesi-masuk.js). Dipakai sekali, lalu dikosongkan.
    const [halamanKembali, setHalamanKembali] = useState(null);
    // Pemeriksaan sesi tidak terjawab server: bukan "belum masuk", jadi
    // pengguna ditawari Coba lagi alih-alih dilempar ke halaman masuk.
    const [sesiTakTerjawab, setSesiTakTerjawab] = useState(false);
    const signingOutRef = useRef(false);
    const authEpochRef = useRef(0);

    const idleTimerRef = useRef(null);
    const warningTimerRef = useRef(null);
    const lastActivityRef = useRef(Date.now());
    const sessionRefreshRef = useRef(false);

    // Tombol Keluar memanggil signOut dengan event klik; hanya akhir sesi
    // (tidak aktif 30 menit atau ditolak server) yang mempertahankan draf isian.
    const signOut = useCallback(async (opsi) => {
        if (opsi?.pertahankanIsian !== true) {
            hapusSemuaDrafIsian();
            hapusSemuaKeadaanDaftar();
            // Kata pencarian arsip yang disimpan tidak tertinggal di peramban.
            hapusSemuaFilterArsip();
            // Keluar dengan sengaja: masuk berikutnya mulai dari Dashboard.
            lupakanHalamanKembali();
        }
        setHalamanKembali(null);
        if (signingOutRef.current) return;
        signingOutRef.current = true;
        authEpochRef.current += 1;
        // Tab lain di peramban ini ikut menutup tampilannya.
        siarkanKeluar();
        setSesiTakTerjawab(false);
        setLoading(true);
        setSigningOut(true);
        setError(null);
        setLogoutError(null);
        try {
            if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
            if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
            warningTimerRef.current = null;
            idleTimerRef.current = null;
            setIdleWarning(false);
            setUser(null);
            await authService.signOut();
        } catch (err) {
            console.error('Sign out failed:', err);
            setUser(null); // Force clear user even on error
            const message = 'Penutupan sesi server belum terkonfirmasi. Periksa koneksi dan coba keluar lagi.';
            setError(message);
            setLogoutError(message);
        } finally {
            signingOutRef.current = false;
            setSigningOut(false);
            setLoading(false);
        }
    }, []);

    // The server ends a session it has not seen for 35 minutes. Activity
    // without API requests (reading a document) still counts, so it asks the
    // server about the session once the last answer is older than the
    // server's extension interval.
    const keepServerSessionAlive = useCallback(() => {
        if (sessionRefreshRef.current || signingOutRef.current) return;
        if (lamaTanpaKontak() < PERPANJANG_SESI_SETELAH_MS) return;
        sessionRefreshRef.current = true;
        const idle = sesiBerakhirKarenaTidakAktif();
        authService.refreshSession()
            .then(status => {
                if (status === 'aktif') catatKontakServer();
                else if (status === 'berakhir' && !signingOutRef.current) {
                    if (idle) setSessionNotice(PESAN_SESI_BERAKHIR);
                    // Sesi berakhir, bukan keluar: isian formulir yang belum
                    // disimpan tetap ditawarkan setelah masuk kembali.
                    signOut({ pertahankanIsian: true });
                }
            })
            .finally(() => { sessionRefreshRef.current = false; });
    }, [signOut]);

    // Pasang timer peringatan dan logout dihitung dari `sejak`: aktivitas
    // terakhir pengguna, di tab ini atau di tab lain. Saat timer habis, tab
    // memeriksa dulu apakah tab lain mencatat aktivitas yang lebih baru; sesi
    // server dipakai bersama, jadi tab yang menganggur tidak boleh menutupnya.
    const armIdleTimers = useCallback(function pasangTimerIdle(sejak) {
        const aktivitasLebihBaru = () => {
            const bersama = aktivitasBersamaTerakhir();
            return bersama > sejak ? bersama : 0;
        };
        const berlalu = Math.max(0, Date.now() - sejak);

        if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        warningTimerRef.current = null;

        setIdleWarning(berlalu >= IDLE_WARNING_MS);

        // Set warning timer (fires 5 min before logout)
        if (berlalu < IDLE_WARNING_MS) {
            warningTimerRef.current = setTimeout(() => {
                const lebihBaru = aktivitasLebihBaru();
                if (lebihBaru) pasangTimerIdle(lebihBaru);
                else setIdleWarning(true);
            }, IDLE_WARNING_MS - berlalu);
        }

        // Set logout timer
        idleTimerRef.current = setTimeout(() => {
            const lebihBaru = aktivitasLebihBaru();
            if (lebihBaru && Date.now() - lebihBaru < IDLE_TIMEOUT_MS) {
                pasangTimerIdle(lebihBaru);
                return;
            }
            console.warn('[Auth] Session idle timeout — auto logout');
            setIdleWarning(false);
            setSessionNotice(PESAN_SESI_BERAKHIR);
            signOut({ pertahankanIsian: true });
        }, Math.max(0, IDLE_TIMEOUT_MS - berlalu));
    }, [signOut]);

    // Sesi server sudah ditutup di tempat lain (keluar di tab lain, atau
    // halaman dipulihkan dari riwayat setelah sesi berakhir): tutup tampilan
    // tab ini tanpa menghubungi server. Isian formulir yang belum disimpan
    // tetap ada, seperti saat server menolak sesi.
    const tutupSesiLokal = useCallback((pesan) => {
        if (signingOutRef.current) return;
        authEpochRef.current += 1;
        if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        warningTimerRef.current = null;
        idleTimerRef.current = null;
        setIdleWarning(false);
        setHalamanKembali(null);
        setSessionNotice(pesan);
        setUser(null);
        setLoading(false);
        void clearOfflineStorage();
    }, []);

    // Reset idle timers when user activity is detected
    const resetIdleTimer = useCallback(() => {
        const now = Date.now();
        // Throttle: only reset if enough time has passed since last reset.
        // Never throttle while no timer is armed, otherwise the initializing call
        // right after login is swallowed and the timers are never created.
        if (idleTimerRef.current && now - lastActivityRef.current < ACTIVITY_THROTTLE_MS) return;
        lastActivityRef.current = now;

        catatAktivitasBersama(now);
        armIdleTimers(now);

        keepServerSessionAlive();
    }, [armIdleTimers, keepServerSessionAlive]);

    // Setup and cleanup idle tracking
    useEffect(() => {
        if (!user) return; // Only track when logged in

        const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
        // Aktivitas di tab lain: hitung ulang dari sana (peringatan di tab ini
        // ikut hilang) tanpa menulis balik dan tanpa menghubungi server.
        const aktivitasTabLain = (event) => {
            if (event.key === KUNCI_KELUAR_BERSAMA && event.newValue) {
                tutupSesiLokal(PESAN_KELUAR_DI_TAB_LAIN);
                return;
            }
            if (event.key !== KUNCI_AKTIVITAS_BERSAMA) return;
            const waktu = bacaWaktuAktivitas(event.newValue);
            if (waktu > lastActivityRef.current) armIdleTimers(waktu);
        };

        events.forEach(event => window.addEventListener(event, resetIdleTimer, { passive: true }));
        // Halaman yang dipulihkan dari riwayat peramban (tombol Kembali) tampil
        // tanpa permintaan baru; tanyakan dulu ke server apakah sesinya masih ada.
        const halamanDipulihkan = (event) => {
            if (!event.persisted) return;
            authService.refreshSession().then(status => {
                if (status === 'aktif') catatKontakServer();
                else if (status === 'berakhir') tutupSesiLokal(null);
            }).catch(() => {});
        };

        window.addEventListener('storage', aktivitasTabLain);
        window.addEventListener('pageshow', halamanDipulihkan);
        resetIdleTimer(); // Initialize timers

        return () => {
            events.forEach(event => window.removeEventListener(event, resetIdleTimer));
            window.removeEventListener('storage', aktivitasTabLain);
            window.removeEventListener('pageshow', halamanDipulihkan);
            if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
            if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
            warningTimerRef.current = null;
            idleTimerRef.current = null;
        };
    }, [user, resetIdleTimer, armIdleTimers, tutupSesiLokal]);

    // Draf isian yang melewati batas umurnya dihapus selama tab terbuka, juga
    // di halaman masuk, tanpa menunggu formulirnya dibuka lagi.
    useEffect(() => {
        hapusDrafKedaluwarsa();
        const sapu = setInterval(hapusDrafKedaluwarsa, SAPU_DRAF_MS);
        return () => clearInterval(sapu);
    }, []);

    // Mengembalikan halaman yang diingat untuk pengguna ini, atau null.
    const checkAuth = useCallback(async () => {
        if (signingOutRef.current) return null;
        const epoch = ++authEpochRef.current;
        const isCurrent = () => epoch === authEpochRef.current && !signingOutRef.current;
        let kembali = null;
        try {
            setLoading(true);
            setSesiTakTerjawab(false);
            const session = await authService.getSession();
            if (!isCurrent()) return null;

            if (session?.user) {
                catatKontakServer();
                // Draf isian pengguna lain di tab ini tidak pernah ditawarkan; hapus.
                hapusDrafPenggunaLain(session.user.id);
                hapusKeadaanDaftarPenggunaLain(session.user.id);
                hapusFilterArsipPenggunaLain(session.user.id);
                // Halaman yang diingat saat sesi berakhir hanya untuk pengguna yang sama.
                kembali = ambilHalamanKembali(session.user.id);
                if (kembali) setHalamanKembali(kembali);
                setUser(normalizeAuthenticatedUserUnitScope(session.user));
            } else {
                await clearOfflineStorage();
                if (isCurrent()) setUser(null);
            }
        } catch (err) {
            if (!isCurrent()) return;
            console.error('Auth check failed:', err);
            if (err?.code === KODE_SESI_TAK_TERJAWAB) {
                // Server tidak terjawab: sesi mungkin masih sah. Pengguna yang
                // sudah tampil dibiarkan, dan tidak ada data lokal yang dihapus.
                setSesiTakTerjawab(true);
                return null;
            }
            await clearOfflineStorage();
            if (isCurrent()) setUser(null);
        } finally {
            if (isCurrent()) setLoading(false);
        }
        return kembali;
    }, []);

    // Check authentication on mount
    useEffect(() => {
        checkAuth();
        return () => { authEpochRef.current += 1; };
    }, [checkAuth]);

    const signInWithGoogle = useCallback(async () => {
        try {
            setLoading(true);
            setError(null);
            setLogoutError(null);
            setSessionNotice(null);
            // Better Auth answers with a redirect to Google; loading stays on
            // until the browser leaves the page.
            await authService.signInWithGoogle();
        } catch (err) {
            console.error('Sign in failed:', err);
            setError(err.message || 'Gagal masuk. Silakan coba lagi.');
            setLoading(false);
        }
    }, []);

    const signInWithEmail = useCallback(async (email, password) => {
        try {
            setLoading(true);
            setError(null);
            setLogoutError(null);
            setSessionNotice(null);
            await authService.signInWithEmail(email, password);
            // Halaman tujuan setelah masuk: halaman yang diingat, atau null (Dashboard).
            return await checkAuth();
        } catch (err) {
            console.error('Email sign in failed:', err);
            setError(err.message || 'Gagal masuk. Silakan coba lagi.');
            throw err;
        } finally {
            setLoading(false);
        }
    }, [checkAuth]);

    const signUp = useCallback(async (email, password, name) => {
        try {
            setLoading(true);
            setError(null);
            await authService.signUp(email, password, name);
            await checkAuth();
        } catch (err) {
            console.error('Sign up failed:', err);
            setError(err.message || 'Pendaftaran akun gagal. Silakan coba lagi.');
            throw err;
        } finally {
            setLoading(false);
        }
    }, [checkAuth]);

    // Perbarui data pengguna yang tampil (nama dan foto di header) setelah
    // profil disimpan, tanpa memeriksa ulang sesi ke server.
    const refreshUser = useCallback((perubahan) => {
        if (!perubahan) return;
        setUser((lama) => (lama ? { ...lama, ...perubahan } : lama));
    }, []);

    // Pengguna sudah dibawa ke halaman yang diingat (atau membuka halaman lain).
    const hapusHalamanKembali = useCallback(() => setHalamanKembali(null), []);

    // Dismiss the idle warning and reset timer
    const dismissIdleWarning = useCallback(() => {
        setIdleWarning(false);
        lastActivityRef.current = 0; // Force reset on next call
        resetIdleTimer();
    }, [resetIdleTimer]);

    // Check if user has required role
    const hasRole = useCallback((allowedRoles) => {
        if (!user) return false;
        return allowedRoles.includes(user.role);
    }, [user]);

    // Check if user can write (create/update/delete)
    const canWrite = useCallback((unitKerjaId = '') => {
        return canManageUnit(user, unitKerjaId);
    }, [user]);

    const value = useMemo(() => ({
        user,
        loading,
        error,
        isAuthenticated: !!user,
        idleWarning,
        signingOut,
        logoutError,
        sessionNotice,
        halamanKembali,
        hapusHalamanKembali,
        sesiTakTerjawab,
        signInWithGoogle,
        signInWithEmail,
        signUp,
        signOut,
        checkAuth,
        refreshUser,
        hasRole,
        canWrite,
        dismissIdleWarning,
    }), [
        user,
        loading,
        error,
        idleWarning,
        signingOut,
        logoutError,
        sessionNotice,
        halamanKembali,
        hapusHalamanKembali,
        sesiTakTerjawab,
        signInWithGoogle,
        signInWithEmail,
        signUp,
        signOut,
        checkAuth,
        refreshUser,
        hasRole,
        canWrite,
        dismissIdleWarning,
    ]);

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

// Context hooks intentionally live beside their provider for the existing API.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}

export default AuthContext;
