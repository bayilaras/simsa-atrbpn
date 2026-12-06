import { resolveEffectiveUnitKerjaId } from './unit-kerja-scope'

export const ASSIGNABLE_ROLE_OPTIONS = Object.freeze([
    { value: 'super_admin', label: 'Super Admin' },
    { value: 'admin_unit', label: 'Admin Unit Kerja' },
])

export const UNIT_ADMIN_ROLES = Object.freeze(['admin_unit', 'admin_dirjen', 'admin_sesditjen'])

export const ADMIN_ROLES = Object.freeze(['super_admin', ...UNIT_ADMIN_ROLES])

export const ADMIN_AND_AUDITOR_ROLES = Object.freeze([...ADMIN_ROLES, 'auditor'])

export const ROLE_LABELS = Object.freeze({
    super_admin: 'Super Admin',
    admin_unit: 'Admin Unit Kerja',
    admin_dirjen: 'Admin Dirjen',
    admin_sesditjen: 'Admin Sesditjen',
    staff: 'Staf',
    auditor: 'Auditor',
    user: 'Pengguna',
})

export function canManageUnit(user, requestedUnitKerjaId = '') {
    if (user?.role === 'super_admin') return true
    if (!UNIT_ADMIN_ROLES.includes(user?.role)) return false
    const ownUnit = resolveEffectiveUnitKerjaId(user)
    if (typeof ownUnit !== 'string' || !ownUnit.trim()) return false
    return !requestedUnitKerjaId || requestedUnitKerjaId === ownUnit
}

export function managedUserRoleError(role, unitKerjaId, originalRole = '') {
    if (!ASSIGNABLE_ROLE_OPTIONS.some(option => option.value === role) && (!originalRole || role !== originalRole)) {
        return 'Pilih Super Admin atau Admin Unit Kerja.'
    }
    if (role === 'admin_unit' && (typeof unitKerjaId !== 'string' || !unitKerjaId.trim())) {
        return 'Unit kerja wajib dipilih untuk Admin Unit Kerja.'
    }
    return ''
}
