import { format, formatDistanceToNow } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react'

export function formatDate(dateStr) {
    if (!dateStr) return '-'
    try {
        return format(new Date(dateStr), 'd MMMM yyyy', { locale: localeId })
    } catch {
        return dateStr
    }
}

export function formatRelative(dateStr) {
    if (!dateStr) return ''
    try {
        return formatDistanceToNow(new Date(dateStr), { addSuffix: true, locale: localeId })
    } catch {
        return ''
    }
}

export const STATUS_TONES = {
    emerald: {
        box: 'bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30',
        circle: 'bg-emerald-100 dark:bg-emerald-500/20',
        icon: 'text-emerald-600 dark:text-emerald-400',
        text: 'text-emerald-700 dark:text-emerald-300',
    },
    blue: {
        box: 'bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30',
        circle: 'bg-blue-100 dark:bg-blue-500/20',
        icon: 'text-blue-600 dark:text-blue-400',
        text: 'text-blue-700 dark:text-blue-300',
    },
    red: {
        box: 'bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30',
        circle: 'bg-red-100 dark:bg-red-500/20',
        icon: 'text-red-600 dark:text-red-400',
        text: 'text-red-700 dark:text-red-300',
    },
}

export const RULE_STATUS = {
    verified: {
        label: 'Terverifikasi',
        description: 'Klasifikasi dan JRA tercatat dari master aturan aktif.',
        icon: CheckCircle2,
        className: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    },
    pending_jra: {
        label: 'Menunggu JRA',
        description: 'Klasifikasi sudah ada, tetapi keputusan JRA belum lengkap.',
        icon: Clock,
        className: 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    },
    legacy_unverified: {
        label: 'Legacy — perlu rekonsiliasi',
        description: 'Data dibuat sebelum master aturan berversi dan perlu diverifikasi arsiparis.',
        icon: AlertTriangle,
        className: 'border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
    },
}
