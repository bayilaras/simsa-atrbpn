import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ listLogs: vi.fn() }))
vi.mock('@/services/audit-log.service', () => ({ default: { listLogs: mocks.listLogs } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'sa', role: 'super_admin', unitKerjaId: null } }) }))

import AuditLog from './AuditLog'

const AKSI_BARU = [
    ['merge', 'rangkaian_surat', 'Menggabungkan'],
    ['link', 'rangkaian_relasi', 'Menautkan'],
    ['cancel', 'rangkaian_relasi', 'Membatalkan'],
    ['distribute', 'surat_distribution', 'Mendisposisikan'],
    ['receive_distribution', 'surat_distribution', 'Menerima Disposisi'],
    ['process_distribution', 'surat_distribution', 'Menyelesaikan Disposisi'],
    ['reject_distribution', 'surat_distribution', 'Menolak Disposisi'],
]

beforeEach(() => {
    vi.clearAllMocks()
    mocks.listLogs.mockResolvedValue({
        data: AKSI_BARU.map(([action, entityType], index) => ({
            id: `log-${index}`, action, entityType, entityId: `e-${index}`, userName: 'Admin Pengawas',
            createdAt: '2026-09-27T01:00:00.000Z', changes: null,
        })),
        pagination: { total: AKSI_BARU.length, totalPages: 1 },
    })
})
afterEach(cleanup)

it('menampilkan label Indonesia untuk kode aksi dan entitas audit P3', async () => {
    render(<AuditLog />)
    for (const [action, , label] of AKSI_BARU) {
        expect(await screen.findByText(label), action).toBeInTheDocument()
        expect(screen.queryByText(action)).toBeNull()
    }
    expect(screen.getAllByText('Relasi Alur Surat')).toHaveLength(2)
    expect(screen.getAllByText('Disposisi')).toHaveLength(4)
    expect(screen.queryByText('rangkaian_relasi')).toBeNull()
    expect(screen.queryByText('surat_distribution')).toBeNull()
})

it('menampilkan label Indonesia saat Super Admin menjalankan pemindai berkas', async () => {
    mocks.listLogs.mockResolvedValue({
        data: [{ id: 'log-pemindai', action: 'run_scanner', entityType: 'file_attachment', entityId: null, userName: 'Super Admin',
            createdAt: '2026-11-14T01:00:00.000Z', changes: { reason: 'manual_scanner_run' } }],
        pagination: { total: 1, totalPages: 1 },
    })
    render(<AuditLog />)
    expect(await screen.findByText('Menjalankan Pemindai')).toBeInTheDocument()
    expect(screen.getByText('Berkas')).toBeInTheDocument()
    for (const kode of ['run_scanner', 'file_attachment', 'manual_scanner_run']) expect(screen.queryByText(kode)).toBeNull()
})

it('menampilkan label Indonesia untuk aksi pemeriksaan integritas, unduhan, dan legal hold', async () => {
    const aksi = [
        ['verify_integrity', 'file_attachment', 'Memeriksa Integritas'],
        ['view', 'arsip', 'Melihat'],
        ['download', 'arsip', 'Mengunduh'],
        ['hold', 'arsip', 'Menerapkan Legal Hold'],
        ['release_hold', 'arsip', 'Melepas Legal Hold'],
    ]
    mocks.listLogs.mockResolvedValue({
        data: aksi.map(([action, entityType], index) => ({ id: `log-x${index}`, action, entityType, entityId: `x-${index}`, userName: 'System',
            createdAt: '2026-11-15T01:00:00.000Z', changes: null })),
        pagination: { total: aksi.length, totalPages: 1 },
    })
    render(<AuditLog />)
    for (const [action, , label] of aksi) {
        expect(await screen.findByText(label), action).toBeInTheDocument()
        expect(screen.queryByText(action)).toBeNull()
    }
})
