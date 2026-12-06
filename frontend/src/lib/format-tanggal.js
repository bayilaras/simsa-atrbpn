import { format, formatDistanceToNow, parseISO } from 'date-fns'
import { id as localeId } from 'date-fns/locale'

/**
 * Mengurai nilai tanggal secara aman (`Date` valid atau `null`).
 * String ISO (`YYYY-MM-DD`) diurai dengan `parseISO` terlebih dahulu agar tidak bergeser zona waktu.
 */
export function parseTanggalAman(dateValue) {
    if (!dateValue) return null
    if (dateValue instanceof Date) {
        return Number.isNaN(dateValue.getTime()) ? null : dateValue
    }
    if (typeof dateValue === 'string') {
        const iso = parseISO(dateValue)
        if (!Number.isNaN(iso.getTime())) return iso
    }
    const parsed = new Date(dateValue)
    return Number.isNaN(parsed.getTime()) ? null : parsed
}

/**
 * Format tanggal dengan pola `date-fns` secara aman tanpa melempar `RangeError`.
 */
export function formatTanggalPola(dateValue, pattern = 'dd MMM yyyy', fallback = '-') {
    if (!dateValue) return fallback
    const parsed = parseTanggalAman(dateValue)
    if (!parsed) return typeof dateValue === 'string' && dateValue.trim() ? dateValue : fallback
    try {
        return format(parsed, pattern, { locale: localeId })
    } catch {
        return typeof dateValue === 'string' && dateValue.trim() ? dateValue : fallback
    }
}

/**
 * Format jarak waktu relatif (`3 jam yang lalu`) secara aman tanpa melempar `RangeError`.
 */
export function formatJarakWaktuAman(dateValue, fallback = '-') {
    if (!dateValue) return fallback
    const parsed = parseTanggalAman(dateValue)
    if (!parsed) return fallback
    try {
        return formatDistanceToNow(parsed, { addSuffix: true, locale: localeId })
    } catch {
        return fallback
    }
}

/**
 * Format tanggal ringkas Bahasa Indonesia (`12 Sep 2026`).
 */
export function formatTanggalSingkat(dateValue, fallback = '-') {
    return formatTanggalPola(dateValue, 'dd MMM yyyy', fallback)
}

/**
 * Format tanggal lokal `id-ID` dengan opsi `Intl.DateTimeFormat`.
 */
export function formatTanggalLokal(
    dateValue,
    options = { day: '2-digit', month: 'short', year: 'numeric' },
    fallback = '-',
) {
    if (!dateValue) return fallback
    const parsed = new Date(dateValue)
    if (Number.isNaN(parsed.getTime())) return fallback
    return parsed.toLocaleDateString('id-ID', options)
}

/**
 * Format stempel waktu lokal `id-ID` lengkap (tanggal + jam).
 */
export function formatWaktuLokal(dateValue, fallback = '—') {
    if (!dateValue) return fallback
    const parsed = new Date(dateValue)
    if (Number.isNaN(parsed.getTime())) return String(dateValue)
    return parsed.toLocaleString('id-ID')
}

/**
 * Tanggal hari ini dalam zona waktu WIB (`Asia/Jakarta`) berformat `YYYY-MM-DD`.
 */
export function tanggalHariIniJakarta(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now)
}
