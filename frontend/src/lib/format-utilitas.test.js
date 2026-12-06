import { describe, expect, it } from 'vitest'
import { formatTanggalLokal, formatTanggalSingkat, formatWaktuLokal, tanggalHariIniJakarta } from './format-tanggal'
import { formatUkuranBerkas, potongHash } from './format-berkas'
import { ADMIN_AND_AUDITOR_ROLES, ADMIN_ROLES, ROLE_LABELS } from './role-access'

describe('utilitas pemformatan bersama', () => {
    it('memformat tanggal singkat, lokal, waktu, dan tanggal WIB dengan aman', () => {
        expect(formatTanggalSingkat('')).toBe('-')
        expect(formatTanggalSingkat('2026-09-12')).toMatch(/12\s+Sep\s+2026/i)
        expect(formatTanggalLokal(null)).toBe('-')
        expect(formatTanggalLokal('bukan-tanggal')).toBe('-')
        expect(formatWaktuLokal('')).toBe('—')
        expect(tanggalHariIniJakarta(new Date('2026-11-24T17:30:00Z'))).toBe('2026-11-25')
    })

    it('memformat ukuran berkas dan memotong hash panjang', () => {
        expect(formatUkuranBerkas(null)).toBe('-')
        expect(formatUkuranBerkas(0)).toBe('0 B')
        expect(formatUkuranBerkas(512)).toBe('512 B')
        expect(formatUkuranBerkas(2048)).toBe('2.0 KB')
        expect(formatUkuranBerkas(5 * 1024 * 1024)).toBe('5.00 MB')
        expect(potongHash('')).toBe('—')
        expect(potongHash('abcdef123456')).toBe('abcdef123456')
        expect(potongHash('0123456789abcdef0123456789abcdef')).toBe('0123456789ab…89abcdef')
    })

    it('menyediakan konstanta peran dan label peran terpusat', () => {
        expect(ADMIN_ROLES).toEqual(['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'])
        expect(ADMIN_AND_AUDITOR_ROLES).toContain('auditor')
        expect(ROLE_LABELS.super_admin).toBe('Super Admin')
        expect(ROLE_LABELS.admin_unit).toBe('Admin Unit Kerja')
    })
})
