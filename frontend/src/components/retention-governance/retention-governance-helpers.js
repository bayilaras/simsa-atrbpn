import { formatWaktuLokal } from '@/lib/format-tanggal'

export const EMPTY_APPRAISAL = {
    arsipId: '',
    caseType: 'dinilai_kembali',
    reason: '',
    proposedOutcome: 'dinilai_kembali',
    proposedRationale: '',
    itemDecisions: [],
}

export const EMPTY_EVENT = {
    arsipId: '',
    eventType: 'berkas_ditutup',
    eventDate: '',
    label: '',
    evidenceUri: '',
    evidenceSha256: '',
    correctsEventId: undefined,
    correctionReason: undefined,
}

export const EMPTY_TRANSFER = {
    manifestNumber: '',
    destination: '',
    description: '',
    supersedesManifestId: undefined,
    items: [{ arsipId: '', appraisalDecisionId: '', objectUri: '', objectSha256: '' }],
}

export const STATUS_LABELS = {
    open: 'Draft',
    in_review: 'Menunggu telaah',
    approved: 'Disetujui',
    rejected: 'Ditolak',
    draft: 'Draft',
    cancellation_pending: 'Pembatalan menunggu telaah',
    cancelled: 'Dibatalkan',
    handed_over: 'Diserahterimakan',
    acknowledged: 'Diterima lembaga kearsipan',
}

export const PAGE_SIZE = 20

export function listFrom(response) {
    if (Array.isArray(response)) return response
    if (Array.isArray(response?.data)) return response.data
    return []
}

export function shortId(value) {
    return value ? `${String(value).slice(0, 8)}…` : '—'
}

export function formatTimestamp(value) {
    return formatWaktuLokal(value)
}
