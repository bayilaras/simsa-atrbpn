import {
    Archive,
    ArrowRightLeft,
    CheckCircle,
    Eye,
    FileCheck,
    FileText,
    Flame,
    Repeat,
    Send,
} from 'lucide-react'

export const STATUS_CONFIG = {
    draft: { label: 'Draft', color: 'bg-muted text-foreground border-border', icon: FileText },
    proposed: { label: 'Diusulkan', color: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200', icon: Send },
    reviewed: { label: 'Ditinjau', color: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200', icon: Eye },
    approved: { label: 'Disetujui', color: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200', icon: CheckCircle },
    executed: { label: 'Dilaksanakan', color: 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-200', icon: FileCheck },
}

export const JENIS_CONFIG = {
    pemindahan: { label: 'Pemindahan', icon: ArrowRightLeft, desc: 'Transfer arsip dari Unit Pengolah ke Unit Kearsipan', color: 'text-blue-700 dark:text-blue-300', bg: 'bg-blue-50 dark:bg-blue-500/15', border: 'border-blue-200 dark:border-blue-500/30' },
    pemusnahan: { label: 'Pemusnahan', icon: Flame, desc: 'Pemusnahan arsip yang telah melewati masa retensi (JRA: Musnah)', color: 'text-red-700 dark:text-red-300', bg: 'bg-red-50 dark:bg-red-500/15', border: 'border-red-200 dark:border-red-500/30' },
    alih_media: { label: 'Alih Media', icon: Repeat, desc: 'Alih media arsip dari bentuk fisik ke digital atau sebaliknya', color: 'text-indigo-700 dark:text-indigo-300', bg: 'bg-indigo-50 dark:bg-indigo-500/15', border: 'border-indigo-200 dark:border-indigo-500/30' },
    penyerahan: { label: 'Penyerahan (Riwayat)', icon: Archive, desc: 'Riwayat batch penyerahan lama tersedia dalam mode baca dan cetak', color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-500/15', border: 'border-amber-200 dark:border-amber-500/30' },
}

export const NEXT_ACTION_LABEL = {
    draft: 'Usulkan',
    proposed: 'Tinjau',
    reviewed: 'Setujui',
    approved: 'Laksanakan',
}

export function getPenyusutanAdvanceGuard(batch, user) {
    if (!batch || !NEXT_ACTION_LABEL[batch.status]) {
        return { allowed: false, reason: '' }
    }
    const actorId = user?.id
    const isSuperAdmin = user?.role === 'super_admin'
    if (batch.status === 'proposed') {
        if (actorId && [batch.createdBy, batch.proposedBy].filter(Boolean).includes(actorId)) {
            return { allowed: false, reason: 'Pemisahan tugas: peninjau harus berbeda dari pembuat dan pengusul batch.' }
        }
        return { allowed: true, reason: '' }
    }
    if (batch.status === 'reviewed') {
        if (!isSuperAdmin) {
            return { allowed: false, reason: 'Persetujuan batch penyusutan hanya dapat dilakukan oleh Super Admin.' }
        }
        if (actorId && [batch.createdBy, batch.proposedBy, batch.reviewedBy].filter(Boolean).includes(actorId)) {
            return { allowed: false, reason: 'Pemisahan tugas: penyetuju harus berbeda dari pembuat, pengusul, dan peninjau batch.' }
        }
        return { allowed: true, reason: '' }
    }
    if (batch.status === 'approved') {
        if (!isSuperAdmin) {
            return { allowed: false, reason: 'Pelaksanaan batch penyusutan hanya dapat dilakukan oleh Super Admin.' }
        }
        if (actorId && [batch.createdBy, batch.proposedBy, batch.reviewedBy, batch.approvedBy].filter(Boolean).includes(actorId)) {
            return { allowed: false, reason: 'Pemisahan tugas: pelaksana harus berbeda dari pembuat, pengusul, peninjau, dan penyetuju batch.' }
        }
        return { allowed: true, reason: '' }
    }
    return { allowed: true, reason: '' }
}
