import { cleanup, fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Login from './Login'
import { pembaruanAplikasi } from '@/lib/pembaruan-aplikasi'
import { adaPerubahanBelumDisimpan } from '@/lib/perubahan-belum-disimpan'

vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ loading: false,
    authentication: { provider: 'better-auth', googleSignIn: true, pendingGoogleSignup: true },
}) }))
vi.mock('@/lib/app-config', () => ({ default: { name: 'SIMSA', shortName: 'SIMSA', usageBadge: 'Internal' } }))
vi.mock('@/lib/cloud-provider-config', () => ({ AUTH_PROVIDER: 'better-auth' }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({
    loading: false, isAuthenticated: false, error: null, signingOut: false, logoutError: null, sessionNotice: null,
    signOut: vi.fn(), signInWithGoogle: vi.fn(), signInWithEmail: vi.fn(),
}) }))

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('versi baru di halaman masuk', () => {
    it('halaman masuk memberi tahu pembaruan aplikasi saat tampil dan saat ditutup', () => {
        const tutup = vi.fn()
        const tampil = vi.spyOn(pembaruanAplikasi, 'halamanMasukTampil').mockReturnValue(tutup)
        const halaman = render(<MemoryRouter initialEntries={['/login']}><Login /></MemoryRouter>)
        expect(tampil).toHaveBeenCalledOnce()
        halaman.unmount()
        expect(tutup).toHaveBeenCalledOnce()
    })

    it('kolom yang sudah diisi menahan pemuatan ulang otomatis', () => {
        vi.spyOn(pembaruanAplikasi, 'halamanMasukTampil').mockReturnValue(() => {})
        render(<MemoryRouter initialEntries={['/login']}><Login /></MemoryRouter>)
        expect(adaPerubahanBelumDisimpan()).toBe(false)
        const email = document.querySelector('input[type="email"]')
        fireEvent.change(email, { target: { value: 'siti@example.go.id' } })
        expect(adaPerubahanBelumDisimpan()).toBe(true)
        cleanup()
        expect(adaPerubahanBelumDisimpan()).toBe(false)
    })
})
