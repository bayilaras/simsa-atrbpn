import { tanggalHariIniJakarta } from '@/lib/format-tanggal'
import { potongHash } from '@/lib/format-berkas'

export const INSTRUMENTS = {
    klasifikasi: {
        label: 'Klasifikasi Arsip',
        shortLabel: 'Klasifikasi',
        editorPath: '/master/klasifikasi',
    },
    jra: {
        label: 'Jadwal Retensi Arsip',
        shortLabel: 'JRA',
        editorPath: '/master/jra',
    },
}

export const STATUS = {
    active: { label: 'Aktif', variant: 'success' },
    draft: { label: 'Draft', variant: 'warning' },
    submitted: { label: 'Diajukan', variant: 'warning' },
    reviewed: { label: 'Ditelaah', variant: 'outline' },
    approved: { label: 'Disetujui', variant: 'success' },
    superseded: { label: 'Digantikan', variant: 'muted' },
    withdrawn: { label: 'Ditarik', variant: 'danger' },
}

export const EMPTY_CLONE_FORM = {
    version: '',
    effectiveFrom: '',
    name: '',
    regulationNumber: '',
    legalBasis: '',
    sourceDocumentName: '',
    sourceUrl: '',
    changeSummary: '',
}

export const EMPTY_MANIFEST_FORM = {
    expectedItemCount: '',
    expectedSelectableCount: '',
    sourcePageCount: '',
    coveredPageRanges: '',
    verificationStatement: '',
}

export const AUDIT_PAGE_SIZE = 50
export const EMPTY_AUDIT_PAGINATION = { page: 1, limit: AUDIT_PAGE_SIZE, total: 0, totalPages: 1 }
export const MULTIPART_FALLBACK_MAX_BYTES = 4 * 1024 * 1024

export const WORKFLOW_ACTION = {
    returnToDraft: {
        title: 'Kembalikan ke draft',
        description: 'Catat temuan yang harus diperbaiki. Bukti pengajuan dan telaah sebelumnya tetap tersimpan pada jejak audit.',
        button: 'Kembalikan ke draft',
    },
}

export function jakartaToday() {
    return tanggalHariIniJakarta()
}

function nextDay(value) {
    const date = new Date(`${value}T00:00:00.000Z`)
    date.setUTCDate(date.getUTCDate() + 1)
    return date.toISOString().slice(0, 10)
}

export function defaultEffectiveDate(activeRuleSet) {
    const today = jakartaToday()
    return activeRuleSet?.effectiveFrom >= today
        ? nextDay(activeRuleSet.effectiveFrom)
        : today
}

export function formatRuleDate(value) {
    if (!value) return '—'
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`)
    return Number.isNaN(date.getTime())
        ? value
        : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatRuleTimestamp(value) {
    if (!value) return '—'
    const date = new Date(value)
    return Number.isNaN(date.getTime())
        ? value
        : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

export function auditPaginationFrom(response, requestedPage) {
    const pagination = response?.pagination || {}
    const total = Number(pagination.total) || 0
    const totalPages = Math.max(1, Number(pagination.totalPages) || Math.ceil(total / AUDIT_PAGE_SIZE) || 1)
    return {
        page: Math.min(Math.max(1, Number(pagination.page) || requestedPage), totalPages),
        limit: Number(pagination.limit) || AUDIT_PAGE_SIZE,
        total,
        totalPages,
    }
}

export function shortRuleHash(value) {
    return potongHash(value, 10, 8, 'Belum tersedia')
}

export function cleanClonePayload(form) {
    const payload = {
        version: form.version.trim(),
        effectiveFrom: form.effectiveFrom,
    }
    for (const field of [
        'name',
        'regulationNumber',
        'legalBasis',
        'sourceDocumentName',
        'sourceUrl',
        'changeSummary',
    ]) {
        const value = form[field].trim()
        if (value) payload[field] = value
    }
    return payload
}

export function parsePageRanges(value) {
    const parts = value.split(',').map((part) => part.trim()).filter(Boolean)
    if (!parts.length) throw new Error('Isi sedikitnya satu rentang halaman, misalnya 1-25, 27.')
    return parts.map((part) => {
        const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/)
        if (!match) throw new Error(`Rentang halaman "${part}" tidak valid.`)
        const start = Number(match[1])
        const end = Number(match[2] || match[1])
        if (start < 1 || end < start) throw new Error(`Rentang halaman "${part}" tidak valid.`)
        return { start, end }
    })
}

export function workflowSummary(ruleSet) {
    if (ruleSet.approvedAt) return `Disetujui ${formatRuleTimestamp(ruleSet.approvedAt)}`
    if (ruleSet.reviewedAt) return `Ditelaah ${formatRuleTimestamp(ruleSet.reviewedAt)}`
    if (ruleSet.submittedAt) return `Diajukan ${formatRuleTimestamp(ruleSet.submittedAt)}`
    return 'Belum diajukan'
}
