import { Link } from 'react-router-dom'
import {
    AlertTriangle,
    CalendarDays,
    CheckCircle2,
    CopyPlus,
    ExternalLink,
    FileDown,
    Hash,
    History,
    XCircle,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatTile } from '@/components/PageHeader'
import { formatRuleDate, INSTRUMENTS, shortRuleHash, STATUS } from './regulatory-rules-helpers'

export function RuleStatusBadge({ status }) {
    const config = STATUS[status] || { label: status, variant: 'outline' }
    return <Badge variant={config.variant}>{config.label}</Badge>
}

export function ActiveRuleCard({
    instrumentType,
    ruleSet,
    canPublish,
    canAudit,
    filesEnabled,
    externalIntegrationsEnabled,
    onClone,
    onAudit,
    onSourceDocument,
}) {
    const instrument = INSTRUMENTS[instrumentType]

    if (!ruleSet) {
        return (
            <Card className="border-dashed">
                <CardContent className="flex min-h-44 flex-col items-center justify-center text-center">
                    <AlertTriangle className="mb-3 h-8 w-8 text-warning" />
                    <p className="font-medium">Belum ada versi aktif</p>
                    <p className="mt-1 max-w-md text-sm text-muted-foreground">
                        {instrument.label} belum dapat dipakai untuk registrasi arsip sampai sebuah draft valid diaktifkan.
                    </p>
                </CardContent>
            </Card>
        )
    }

    return (
        <Card className="border-success/30 bg-success/[0.03]">
            <CardHeader>
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                            <RuleStatusBadge status="active" />
                            <Badge variant="outline">Versi {ruleSet.version}</Badge>
                        </div>
                        <CardTitle as="h3" className="leading-snug">{ruleSet.name}</CardTitle>
                        <CardDescription className="mt-1">{ruleSet.regulationNumber}</CardDescription>
                    </div>
                    {canPublish && (
                        <Button onClick={onClone}>
                            <CopyPlus className="h-4 w-4" />
                            Buat draft revisi
                        </Button>
                    )}
                </div>
            </CardHeader>
            <CardContent>
                <div className="grid gap-4 text-sm md:grid-cols-2 xl:grid-cols-4">
                    <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Berlaku sejak</p>
                        <p className="mt-1 flex items-center gap-2 font-medium"><CalendarDays className="h-4 w-4" /> {formatRuleDate(ruleSet.effectiveFrom)}</p>
                    </div>
                    <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Dokumen sumber</p>
                        <p className="mt-1 truncate font-medium" title={ruleSet.sourceDocumentName || ''}>{ruleSet.sourceDocumentName || 'Belum dicatat'}</p>
                    </div>
                    <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hash dokumen</p>
                        <p className="mt-1 font-mono text-xs" title={ruleSet.sourceDocumentSha256 || ''}>{shortRuleHash(ruleSet.sourceDocumentSha256)}</p>
                    </div>
                    <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hash isi aturan</p>
                        <p className="mt-1 font-mono text-xs" title={ruleSet.contentHash || ''}>{shortRuleHash(ruleSet.contentHash)}</p>
                    </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
                    {canAudit && filesEnabled && (
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={!ruleSet.sourceDocumentStored}
                            title={ruleSet.sourceDocumentStored
                                ? 'Tampilkan PDF sumber terverifikasi; penampil PDF menyediakan opsi unduh.'
                                : 'PDF baseline lama belum tersedia pada private Blob.'}
                            onClick={() => onSourceDocument(ruleSet)}
                        >
                            <FileDown className="h-3.5 w-3.5" /> Lihat/Unduh PDF
                        </Button>
                    )}
                    <Button variant="outline" size="sm" asChild>
                        <Link to={`${instrument.editorPath}?ruleSetId=${ruleSet.id}`}>
                            Lihat master aktif <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                    </Button>
                    {externalIntegrationsEnabled && ruleSet.sourceUrl && (
                        <Button variant="ghost" size="sm" asChild>
                            <a href={ruleSet.sourceUrl} target="_blank" rel="noopener noreferrer">
                                Buka sumber hukum <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                        </Button>
                    )}
                    {canAudit && <Button variant="ghost" size="sm" onClick={onAudit}><History className="h-3.5 w-3.5" /> Jejak audit</Button>}
                </div>
            </CardContent>
        </Card>
    )
}

export function ValidationReport({ report }) {
    if (!report) return null

    return (
        <div className="space-y-4">
            <Alert variant={report.valid ? 'default' : 'destructive'}>
                {report.valid
                    ? <CheckCircle2 className="h-4 w-4 text-success" />
                    : <XCircle className="h-4 w-4" />}
                <AlertTitle>{report.valid ? 'Draft lolos validasi struktur' : 'Draft belum siap diajukan'}</AlertTitle>
                <AlertDescription>
                    {report.valid
                        ? 'Struktur, PDF sumber, manifest kelengkapan, dan laporan dampak sudah konsisten untuk tahapan tata kelola berikutnya.'
                        : 'Perbaiki seluruh kesalahan pada isi draft, lalu jalankan validasi kembali.'}
                </AlertDescription>
            </Alert>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile label="Total item" value={report.stats?.total ?? 0} />
                <StatTile label="Aktif" value={report.stats?.active ?? 0} />
                <StatTile label="Dapat dipilih" value={report.stats?.selectable ?? 0} />
                <StatTile label="Akar" value={report.stats?.roots ?? 0} />
            </div>

            {report.errors?.length > 0 && (
                <div>
                    <h3 className="mb-2 text-sm font-semibold text-destructive">Kesalahan ({report.errors.length})</h3>
                    <div className="max-h-44 space-y-2 overflow-y-auto rounded-md border border-destructive/20 bg-destructive/5 p-3">
                        {report.errors.map((issue, index) => (
                            <div key={`${issue.code}-${issue.itemCode || index}`} className="text-sm">
                                <span className="font-mono text-xs text-destructive">{issue.itemCode || issue.code}</span>
                                <p>{issue.message}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {report.warnings?.length > 0 && (
                <div>
                    <h3 className="mb-2 text-sm font-semibold text-warning-foreground dark:text-warning">Peringatan ({report.warnings.length})</h3>
                    <div className="max-h-44 space-y-2 overflow-y-auto rounded-md border border-warning/30 bg-warning/10 p-3">
                        {report.warnings.map((issue, index) => (
                            <div key={`${issue.code}-${issue.itemCode || index}`} className="text-sm">
                                <span className="font-mono text-xs text-muted-foreground">{issue.itemCode || issue.code}</span>
                                <p>{issue.message}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="rounded-md bg-muted p-3">
                <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground"><Hash className="h-3.5 w-3.5" /> Hash isi hasil validasi</p>
                <p className="mt-1 break-all font-mono text-xs">{report.contentHash || '—'}</p>
            </div>
        </div>
    )
}
