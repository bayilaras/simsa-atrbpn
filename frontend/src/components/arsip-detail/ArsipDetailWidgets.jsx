import { AlertTriangle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatDate, formatRelative, RULE_STATUS, STATUS_TONES } from './arsip-detail-helpers'

export function EnhancedInfoField({ icon: Icon, label, value, badge, variant = 'secondary', className = '', teksKosong = '—' }) {
    return (
        <div className={`group relative p-4 rounded-xl border border-border transition-all duration-200 hover:shadow-md hover:border-emerald-200 hover:bg-emerald-50/30 ${className}`}>
            <div className="flex items-center gap-2 mb-2">
                {Icon && (
                    <div className="p-1.5 rounded-lg bg-muted group-hover:bg-emerald-100 dark:group-hover:bg-emerald-500/15 transition-colors">
                        <Icon className="h-3.5 w-3.5 text-muted-foreground group-hover:text-emerald-600 transition-colors" />
                    </div>
                )}
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{label}</span>
            </div>
            {badge && value ? (
                <Badge variant={variant} className="mt-0.5">{value}</Badge>
            ) : (
                <p className={`text-sm font-semibold break-words ${!value ? 'text-muted-foreground italic font-normal' : 'text-foreground'}`}>
                    {value || teksKosong}
                </p>
            )}
        </div>
    )
}

export function QuickStatBox({ icon: Icon, label, value }) {
    return (
        <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 hover:bg-white/15 transition-colors">
            {Icon && <Icon className="h-4 w-4 text-white/80 mb-1" aria-hidden="true" />}
            <p className="text-xs text-white/80">{label}</p>
            <p className="text-sm font-semibold text-white">{value || '—'}</p>
        </div>
    )
}

export function StatusIndicator({ label, active, activeLabel, inactiveLabel, activeColor = 'emerald', icon: Icon }) {
    const tone = STATUS_TONES[activeColor] || STATUS_TONES.emerald
    return (
        <div className={`flex items-center gap-3 p-3 rounded-xl transition-colors ${active
            ? tone.box
            : 'bg-muted/50 border border-border'
            }`}>
            <div className={`p-2 rounded-full ${active ? tone.circle : 'bg-muted'}`}>
                {Icon && (
                    <Icon className={`h-4 w-4 ${active ? tone.icon : 'text-muted-foreground'}`} />
                )}
            </div>
            <div>
                <p className={`font-medium text-sm ${active ? tone.text : 'text-muted-foreground'}`}>
                    {active ? activeLabel : inactiveLabel}
                </p>
                <p className="text-xs text-muted-foreground">{label}</p>
            </div>
        </div>
    )
}

export function TimelineEvent({ icon: Icon, label, date, color = 'emerald', isLast = false }) {
    const tone = STATUS_TONES[color] || STATUS_TONES.emerald
    return (
        <div className="relative flex gap-3 pb-6 last:pb-0">
            {!isLast && (
                <div className="absolute left-[11px] top-6 bottom-0 w-0.5 bg-muted" />
            )}
            <div className={`relative z-10 p-1.5 rounded-full ${tone.circle} ring-4 ring-card shrink-0`}>
                {Icon && <Icon className={`h-3 w-3 ${tone.icon}`} />}
            </div>
            <div className="min-w-0 pt-0.5">
                <p className="text-sm font-medium text-foreground">{label}</p>
                <p className="text-xs text-muted-foreground">{formatDate(date)}</p>
                {date && (
                    <p className="text-xs text-muted-foreground/70">{formatRelative(date)}</p>
                )}
            </div>
        </div>
    )
}

export function RuleProvenanceBadge({ status, className = '' }) {
    const meta = RULE_STATUS[status] || {
        label: 'Belum diverifikasi',
        icon: AlertTriangle,
        className: RULE_STATUS.legacy_unverified.className,
    }
    const Icon = meta.icon

    return (
        <Badge variant="outline" className={`${meta.className} ${className}`}>
            <Icon className="mr-1 h-3.5 w-3.5" />
            {meta.label}
        </Badge>
    )
}

export function RuleHistoryEntry({ entry, current }) {
    const evidence = entry.snapshot || {}
    const classification = evidence.classification || {}
    const retention = evidence.retention || {}
    const classificationCode = classification.code || evidence.kodeKlasifikasi || '—'
    const retentionCode = retention.code || evidence.jraKode || '—'
    const classificationVersion = classification.version || evidence.klasifikasiVersion
    const retentionVersion = retention.version || evidence.jraVersion
    const classificationReference = classification.legalBasis || evidence.klasifikasiReference
    const retentionReference = retention.legalBasis || evidence.jraReference
    const activeText = retention.activeText || evidence.retensiAktif
    const inactiveText = retention.inactiveText || evidence.retensiInaktif
    const dispositionText = retention.dispositionText || evidence.hasilAkhir

    return (
        <div className={`rounded-xl border p-4 ${current ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-500/10' : 'border-border'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">Revisi {entry.revision}</Badge>
                    <RuleProvenanceBadge status={entry.status} />
                    {current && <Badge className="bg-emerald-600 text-white">Saat ini</Badge>}
                </div>
                <div className="text-right text-xs text-muted-foreground">
                    <p>{formatDate(entry.createdAt)}</p>
                    <p>{formatRelative(entry.createdAt)}</p>
                </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border bg-card p-3">
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Klasifikasi</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono">{classificationCode}</Badge>
                        {classificationVersion && <span className="text-xs text-muted-foreground">Versi {classificationVersion}</span>}
                    </div>
                    {(classification.title || classification.description) && (
                        <p className="mt-2 text-sm">{classification.title || classification.description}</p>
                    )}
                    {classificationReference && <p className="mt-1 text-xs text-muted-foreground">{classificationReference}</p>}
                </div>
                <div className="rounded-lg border bg-card p-3">
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">JRA</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono">{retentionCode}</Badge>
                        {retentionVersion && <span className="text-xs text-muted-foreground">Versi {retentionVersion}</span>}
                    </div>
                    {retention.title && <p className="mt-2 text-sm">{retention.title}</p>}
                    {retentionReference && <p className="mt-1 text-xs text-muted-foreground">{retentionReference}</p>}
                    {(activeText || inactiveText || dispositionText) && (
                        <p className="mt-1 text-xs text-muted-foreground">
                            {[activeText && `Aktif: ${activeText}`, inactiveText && `Inaktif: ${inactiveText}`, dispositionText && `Hasil: ${dispositionText}`]
                                .filter(Boolean).join(' · ')}
                        </p>
                    )}
                </div>
            </div>

            {entry.reason && (
                <div className="mt-3 rounded-lg bg-muted/60 p-3 text-sm whitespace-pre-line">
                    <span className="font-medium">Alasan: </span>{entry.reason}
                </div>
            )}
            {entry.snapshotSha256 && (
                <p className="mt-2 break-all font-mono text-xs text-muted-foreground" title={entry.snapshotSha256}>
                    SHA-256: {entry.snapshotSha256}
                </p>
            )}
        </div>
    )
}

export function ArsipDetailSkeleton() {
    return (
        <div role="status" aria-label="Memuat detail arsip" className="space-y-6 animate-pulse">
            <div className="h-52 rounded-2xl bg-muted" />
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-4">
                    <div className="flex flex-wrap gap-2">
                        {[1, 2, 3, 4, 5].map(i => (
                            <div key={i} className="h-10 w-28 rounded-lg bg-muted" />
                        ))}
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        {[1, 2, 3, 4, 5, 6, 7, 8].map(i => (
                            <div key={i} className="h-24 rounded-xl bg-muted" />
                        ))}
                    </div>
                </div>
                <div className="space-y-4">
                    {[1, 2, 3].map(i => (
                        <div key={i} className="h-32 rounded-xl bg-muted" />
                    ))}
                </div>
            </div>
        </div>
    )
}
