import { PASSWORD_MIN_LENGTH } from '@/lib/password-policy';
import { resolveManagedUserUnitKerjaId } from '@/lib/unit-kerja-scope';

export const ROLE_COLORS = {
    admin_unit: 'bg-blue-100 dark:bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-200',
    super_admin: 'bg-red-100 dark:bg-red-500/15 text-red-800 dark:text-red-300 border-red-200',
    admin_dirjen: 'bg-blue-100 dark:bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-200',
    admin_sesditjen: 'bg-green-100 dark:bg-green-500/15 text-green-800 dark:text-green-300 border-green-200',
    staff: 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200',
    user: 'bg-muted text-foreground border-border',
};

export function applyRoleMandate(draft, role) {
    return {
        ...draft,
        role,
        unitKerjaId: resolveManagedUserUnitKerjaId(role, draft.unitKerjaId),
    };
}

export function getInitials(name) {
    if (!name) return '?';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

const AVATAR_COLORS = [
    'bg-red-500', 'bg-blue-500', 'bg-green-500', 'bg-yellow-500',
    'bg-purple-500', 'bg-pink-500', 'bg-indigo-500', 'bg-orange-500',
];

export function getAvatarColor(name) {
    if (!name) return 'bg-slate-500';
    return AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
}

export function calculatePasswordStrength(pw = '') {
    if (!pw) return { score: 0, label: '', color: '' };
    let score = 0;
    if (pw.length >= PASSWORD_MIN_LENGTH) score++;
    if (pw.length >= 16) score++;
    if (/[A-Z]/.test(pw)) score++;
    if (/[a-z]/.test(pw)) score++;
    if (/[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;

    if (score <= 2) return { score: 1, label: 'Lemah', color: 'bg-red-500' };
    if (score <= 3) return { score: 2, label: 'Sedang', color: 'bg-yellow-500' };
    if (score <= 4) return { score: 3, label: 'Kuat', color: 'bg-blue-500' };
    return { score: 4, label: 'Sangat Kuat', color: 'bg-green-500' };
}
