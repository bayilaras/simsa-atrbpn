// Constants based on Permen ATRBPN 2 Tahun 2026
// Keys must match KATEGORI_ARSIP_VITAL in backend/src/validators/schemas.ts.
export const KATEGORI_CONFIG = {
    'aset': {
        label: 'Aset Negara (Sertipikat, BPKB, Gedung)',
        color: 'text-blue-700 border-blue-300 bg-blue-50 dark:text-blue-300 dark:border-blue-500/30 dark:bg-blue-500/15',
        dotColor: 'bg-blue-600',
    },
    'hukum': {
        label: 'Hukum (Perjanjian, Hak Paten, Perkara)',
        color: 'text-purple-700 border-purple-300 bg-purple-50 dark:text-purple-300 dark:border-purple-500/30 dark:bg-purple-500/15',
        dotColor: 'bg-purple-600',
    },
    'personal': {
        label: 'Personal File',
        color: 'text-amber-700 border-amber-300 bg-amber-50 dark:text-amber-300 dark:border-amber-500/30 dark:bg-amber-500/15',
        dotColor: 'bg-amber-600',
    },
    'keuangan': {
        label: 'Keuangan & Fiskal',
        color: 'text-emerald-700 border-emerald-300 bg-emerald-50 dark:text-emerald-300 dark:border-emerald-500/30 dark:bg-emerald-500/15',
        dotColor: 'bg-emerald-600',
    },
    'kebijakan': {
        label: 'Kebijakan Strategis',
        color: 'text-red-700 border-red-300 bg-red-50 dark:text-red-300 dark:border-red-500/30 dark:bg-red-500/15',
        dotColor: 'bg-red-600',
    },
}

export const KEKRITISAN_CONFIG = {
    'sangat_kritis': {
        label: 'Sangat Kritis (Essential)',
        color: 'text-red-700 border-red-300 bg-red-50 dark:text-red-300 dark:border-red-500/30 dark:bg-red-500/15',
        dotColor: 'bg-red-600',
    },
    'kritis': {
        label: 'Kritis (Important)',
        color: 'text-orange-700 border-orange-300 bg-orange-50 dark:text-orange-300 dark:border-orange-500/30 dark:bg-orange-500/15',
        dotColor: 'bg-orange-600',
    },
    'penting': {
        label: 'Penting (Useful)',
        color: 'text-blue-700 border-blue-300 bg-blue-50 dark:text-blue-300 dark:border-blue-500/30 dark:bg-blue-500/15',
        dotColor: 'bg-blue-600',
    },
}

export const STATUS_PROTEKSI_CONFIG = {
    'terlindungi': {
        label: 'Terlindungi',
        color: 'text-emerald-700 border-emerald-300 bg-emerald-50 dark:text-emerald-300 dark:border-emerald-500/30 dark:bg-emerald-500/15',
        dotColor: 'bg-emerald-600',
    },
    'perlu_review': {
        label: 'Perlu Review',
        color: 'text-amber-700 border-amber-300 bg-amber-50 dark:text-amber-300 dark:border-amber-500/30 dark:bg-amber-500/15',
        dotColor: 'bg-amber-600',
    },
    'belum_diproteksi': {
        label: 'Belum Diproteksi',
        color: 'text-slate-700 border-slate-300 bg-slate-50 dark:text-slate-300 dark:border-slate-500/30 dark:bg-slate-500/15',
        dotColor: 'bg-slate-500',
    },
}

export const METODE_PROTEKSI = [
    { value: 'duplikasi', label: 'Duplikasi (Microfilm/Digital)' },
    { value: 'dispersal', label: 'Dispersal (Pemencaran/Off-site)' },
    { value: 'vault', label: 'Vaulting (Brankas Tahan Api)' },
    { value: 'digital_backup', label: 'Cadangan Digital (Backup Berkala)' }
]
