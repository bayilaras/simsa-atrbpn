import { act, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthContext'

// A10: refreshUser memperbarui data pengguna yang tampil (nama di header)
// tanpa memeriksa ulang sesi ke server.
const service = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }))
vi.mock('../services/auth.service', () => ({ authService: service }))
vi.mock('../lib/offline-storage', () => ({ clearOfflineStorage: vi.fn().mockResolvedValue({}) }))
let auth
function Probe() {
    const current = useAuth()
    useEffect(() => { auth = current }, [current])
    return <p>{current.user ? `Nama: ${current.user.name}` : 'Form login'}</p>
}
beforeEach(() => {
    vi.resetAllMocks()
    service.getSession.mockResolvedValue({ user: { id: 'u1', role: 'user', unitKerjaId: 'unit-a', name: 'Budi' } })
})

it('refreshUser menggabungkan perubahan profil ke pengguna yang tampil', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    await screen.findByText('Nama: Budi')
    act(() => { auth.refreshUser({ name: 'Budi Santoso' }) })
    expect(screen.getByText('Nama: Budi Santoso')).toBeInTheDocument()
    expect(auth.user).toMatchObject({ id: 'u1', role: 'user', unitKerjaId: 'unit-a' })
    expect(service.getSession).toHaveBeenCalledTimes(1)
})
