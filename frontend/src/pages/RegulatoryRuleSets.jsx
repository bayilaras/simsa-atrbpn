import { ACTIVATABLE_RULE_SET_STATUSES, regulatoryActivationBlocker } from '@/lib/regulatory-activation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
    ClipboardCheck,
    FileCheck2,
    FileDown,
    GitBranch,
    History,
    LockKeyhole,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    Upload,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/PageHeader'
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { useAuth } from '@/context/AuthContext'
import { useAppConfig } from '@/context/app-config-context'
import { useToast } from '@/hooks/use-toast'
import regulatoryRuleSetService from '@/services/regulatory-rule-set.service'
import { lepasUrlObjekNanti } from '@/lib/unduh-blob'
import { ActiveRuleCard, RuleStatusBadge } from '@/components/regulatory-rules/ActiveRuleCard'
import {
    CloneRuleSetDialog,
    CompletenessManifestDialog,
    ImportRuleManifestDialog,
    RuleActivationAlertDialog,
    RuleWorkflowDialog,
    ValidationResultDialog,
    VerifySourcePdfDialog,
} from '@/components/regulatory-rules/RuleGovernanceDialogs'
import { RuleAuditEventsDialog } from '@/components/regulatory-rules/RuleAuditEventsDialog'
import {
    formatRuleDate,
    formatRuleTimestamp,
    INSTRUMENTS,
    jakartaToday,
    shortRuleHash,
    workflowSummary,
} from '@/components/regulatory-rules/regulatory-rules-helpers'

export default function RegulatoryRuleSets() {
    const { user } = useAuth()
    const { capabilities } = useAppConfig()
    const { toast } = useToast()
    const [searchParams, setSearchParams] = useSearchParams()
    const canPublish = user?.role === 'super_admin'
    const canGovern = canPublish
    const canAudit = canPublish
    const requestedInstrument = searchParams.get('instrument')
    const [instrumentType, setInstrumentType] = useState(
        requestedInstrument === 'jra' ? 'jra' : 'klasifikasi',
    )
    const [ruleSets, setRuleSets] = useState([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState(false)
    const [actionLoading, setActionLoading] = useState(false)

    // Active dialog targets (local form/upload states live inside each dialog)
    const [cloneOpen, setCloneOpen] = useState(false)
    const [validationState, setValidationState] = useState({ open: false, ruleSet: null, report: null, loading: false })
    const [activation, setActivation] = useState(null)
    const [importRuleSet, setImportRuleSet] = useState(null)
    const [sourceRuleSet, setSourceRuleSet] = useState(null)
    const [manifestRuleSet, setManifestRuleSet] = useState(null)
    const [workflow, setWorkflow] = useState(null)
    const [eventsRuleSet, setEventsRuleSet] = useState(null)

    const activeRuleSet = useMemo(
        () => ruleSets.find((ruleSet) => ruleSet.status === 'active') || null,
        [ruleSets],
    )
    const otherRuleSets = useMemo(
        () => ruleSets.filter((ruleSet) => ruleSet.id !== activeRuleSet?.id),
        [activeRuleSet?.id, ruleSets],
    )
    const inProgressCount = useMemo(
        () => ruleSets.filter((ruleSet) => ['draft', 'submitted', 'reviewed', 'approved'].includes(ruleSet.status)).length,
        [ruleSets],
    )

    const loadSeqRef = useRef(0)
    const loadRuleSets = useCallback(async () => {
        const seq = ++loadSeqRef.current
        try {
            setLoading(true)
            setLoadError(false)
            const response = await regulatoryRuleSetService.list({ instrumentType })
            if (seq !== loadSeqRef.current) return
            setRuleSets(response.data || [])
        } catch (error) {
            if (seq !== loadSeqRef.current) return
            setLoadError(true)
            toast({ title: 'Gagal memuat versi aturan', description: error.message, variant: 'destructive' })
        } finally {
            if (seq === loadSeqRef.current) setLoading(false)
        }
    }, [instrumentType, toast])

    useEffect(() => {
        async function runLoad() {
            await loadRuleSets()
        }
        void runLoad()
    }, [loadRuleSets])

    const showValidationDetails = useCallback((error, ruleSet) => {
        if (!error?.details || Array.isArray(error.details) || typeof error.details !== 'object') return false
        if (!('valid' in error.details)) return false
        setValidationState({ open: true, ruleSet, report: error.details, loading: false })
        return true
    }, [])

    const validateDraft = async (ruleSet) => {
        try {
            setValidationState({ open: true, ruleSet, report: null, loading: true })
            const response = await regulatoryRuleSetService.validateDraft(ruleSet.id)
            setValidationState({ open: true, ruleSet, report: response.data, loading: false })
        } catch (error) {
            setValidationState((prev) => ({ ...prev, loading: false }))
            toast({ title: 'Validasi draft gagal', description: error.message, variant: 'destructive' })
        }
    }

    const activateDraft = async () => {
        if (!activation || !canPublish || regulatoryActivationBlocker(activation.ruleSet)) return
        try {
            setActionLoading(true)
            await regulatoryRuleSetService.activate(activation.ruleSet.id)
            toast({
                title: 'Versi aturan telah diaktifkan',
                description: 'Versi sebelumnya disimpan sebagai riwayat; snapshot arsip lama tetap dipertahankan.',
            })
            setActivation(null)
            await loadRuleSets()
        } catch (error) {
            toast({ title: 'Aktivasi gagal', description: error.message, variant: 'destructive' })
        } finally {
            setActionLoading(false)
        }
    }

    const generateImpact = async (ruleSet) => {
        try {
            setActionLoading(true)
            const response = await regulatoryRuleSetService.generateImpactReport(ruleSet.id)
            const report = response.data?.report
            toast({
                title: 'Diff dan laporan dampak dibuat',
                description: report
                    ? `${report.diff?.added?.length || 0} tambah, ${report.diff?.changed?.length || 0} berubah, ${report.diff?.removed?.length || 0} dihapus; ${report.archiveImpact?.affectedByChangedOrRemovedRules || 0} arsip terdampak.`
                    : 'Laporan tersimpan dan diikat dengan hash.',
            })
            await loadRuleSets()
        } catch (error) {
            toast({ title: 'Laporan dampak gagal dibuat', description: error.message, variant: 'destructive' })
            showValidationDetails(error, ruleSet)
        } finally {
            setActionLoading(false)
        }
    }

    const openSourceDocument = async (ruleSet) => {
        if (!capabilities.files) return
        const viewer = window.open('about:blank', '_blank')
        if (viewer) viewer.opener = null
        try {
            setActionLoading(true)
            const { blob, fileName } = await regulatoryRuleSetService.fetchSourceDocument(ruleSet.id)
            const objectUrl = window.URL.createObjectURL(blob)
            if (viewer) {
                viewer.location.replace(objectUrl)
            } else {
                const link = document.createElement('a')
                link.href = objectUrl
                link.download = fileName
                document.body.appendChild(link)
                link.click()
                document.body.removeChild(link)
            }
            lepasUrlObjekNanti(objectUrl)
        } catch (error) {
            if (viewer) viewer.close()
            toast({ title: 'PDF sumber belum dapat dibuka', description: error.message, variant: 'destructive' })
        } finally {
            setActionLoading(false)
        }
    }

    const instrument = INSTRUMENTS[instrumentType]
    const today = jakartaToday()
    const effectiveInFuture = (ruleSet) => ruleSet.effectiveFrom > today

    return (
        <div className="space-y-6">
            <PageHeader
                icon={GitBranch}
                title="Versi Aturan Kearsipan"
                description="Super Admin menyiapkan dan mengaktifkan edisi Klasifikasi Arsip dan JRA dengan sumber, manifest, dan analisis dampak yang lengkap."
                actions={(
                    <Button variant="outline" onClick={loadRuleSets} disabled={loading}>
                        <RefreshCw className={loading ? 'animate-spin' : ''} /> Muat ulang
                    </Button>
                )}
            />

            <Alert>
                <LockKeyhole className="h-4 w-4" />
                <AlertTitle>Kesiapan dan aktivasi katalog</AlertTitle>
                <AlertDescription>
                    Registrasi arsip selalu memakai versi aktif. Lengkapi PDF resmi, manifest cakupan, dan analisis dampak, lalu validasi dan aktifkan katalog. Pemeriksaan sumber, integritas, dan tanggal berlaku tetap dijalankan saat aktivasi.
                    {!canPublish && ' Akun Anda memiliki akses baca; publikasi versi hanya dapat dilakukan super administrator.'}
                </AlertDescription>
            </Alert>

            <Tabs value={instrumentType} onValueChange={(value) => {
                setInstrumentType(value)
                setSearchParams({ instrument: value }, { replace: true })
            }}>
                <TabsList className="grid w-full grid-cols-2 sm:w-[420px]">
                    <TabsTrigger value="klasifikasi">Klasifikasi Arsip</TabsTrigger>
                    <TabsTrigger value="jra">JRA</TabsTrigger>
                </TabsList>
            </Tabs>

            {loading ? (
                <div className="space-y-4">
                    <Skeleton className="h-56 w-full" />
                    <Skeleton className="h-72 w-full" />
                </div>
            ) : loadError ? (
                <Card>
                    <CardContent>
                        <GagalMuatDaftar judul="Versi aturan gagal dimuat" onCobaLagi={loadRuleSets} />
                    </CardContent>
                </Card>
            ) : (
                <>
                    <section aria-labelledby="active-rule-heading">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 id="active-rule-heading" className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="h-5 w-5 text-success" /> {instrument.label} aktif</h2>
                                <p className="text-sm text-muted-foreground">Sumber aturan kanonik untuk registrasi arsip baru.</p>
                            </div>
                            <Badge variant="outline">{ruleSets.length} versi · {inProgressCount} dalam proses</Badge>
                        </div>
                        <ActiveRuleCard
                            instrumentType={instrumentType}
                            ruleSet={activeRuleSet}
                            canPublish={canPublish}
                            canAudit={canAudit}
                            filesEnabled={capabilities.files}
                            externalIntegrationsEnabled={capabilities.externalIntegrations}
                            onClone={() => activeRuleSet && setCloneOpen(true)}
                            onAudit={() => setEventsRuleSet(activeRuleSet)}
                            onSourceDocument={openSourceDocument}
                        />
                    </section>

                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2"><History className="h-5 w-5" /> Draft dan riwayat versi</CardTitle>
                            <CardDescription>
                                Draft dapat diperbaiki. Setelah diajukan, isi dikunci dan keputusan setiap tahap dicatat pada rantai audit ber-hash.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="px-0 sm:px-5">
                            {otherRuleSets.length === 0 ? (
                                <div className="px-5 py-10 text-center text-sm text-muted-foreground">
                                    Belum ada draft atau riwayat versi untuk {instrument.shortLabel}.
                                </div>
                            ) : (
                                <Table responsive>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Versi</TableHead>
                                            <TableHead>Dasar hukum</TableHead>
                                            <TableHead>Masa berlaku</TableHead>
                                            <TableHead>Integritas</TableHead>
                                            <TableHead className="text-right">Tindakan</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {otherRuleSets.map((ruleSet) => (
                                            <TableRow key={ruleSet.id}>
                                                <TableCell data-label="Versi">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-semibold">{ruleSet.version}</span>
                                                        <RuleStatusBadge status={ruleSet.status} />
                                                    </div>
                                                    <p className="mt-1 max-w-[280px] truncate text-xs text-muted-foreground" title={ruleSet.name}>{ruleSet.name}</p>
                                                    {ruleSet.status === 'approved' && effectiveInFuture(ruleSet) && (
                                                        <p className="mt-1 text-xs text-warning-foreground dark:text-warning">Aktivasi tersedia mulai {formatRuleDate(ruleSet.effectiveFrom)}</p>
                                                    )}
                                                    <p className="mt-1 text-xs text-muted-foreground">{workflowSummary(ruleSet)}</p>
                                                </TableCell>
                                                <TableCell data-label="Dasar hukum">
                                                    <p className="max-w-[300px] truncate font-medium" title={ruleSet.regulationNumber}>{ruleSet.regulationNumber}</p>
                                                    <p className="mt-1 max-w-[300px] truncate text-xs text-muted-foreground" title={ruleSet.changeSummary || ''}>{ruleSet.changeSummary || 'Tanpa ringkasan perubahan'}</p>
                                                </TableCell>
                                                <TableCell data-label="Masa berlaku">
                                                    <p>{formatRuleDate(ruleSet.effectiveFrom)} — {formatRuleDate(ruleSet.effectiveTo)}</p>
                                                    <p className="mt-1 text-xs text-muted-foreground">Publikasi: {formatRuleTimestamp(ruleSet.publishedAt)}</p>
                                                </TableCell>
                                                <TableCell data-label="Integritas">
                                                    <p className="font-mono text-xs" title={ruleSet.contentHash || ''}>{shortRuleHash(ruleSet.contentHash)}</p>
                                                    <p className="mt-1 text-xs text-muted-foreground">{ruleSet.sourceDocumentVerifiedAt ? `PDF terverifikasi · ${ruleSet.sourceDocumentPageCount || 0} halaman` : 'PDF sumber belum diverifikasi'}</p>
                                                    <p className="text-xs text-muted-foreground">{ruleSet.completenessVerifiedAt ? 'Manifest lengkap' : 'Manifest belum diverifikasi'} · {ruleSet.impactReportGeneratedAt ? 'dampak tersedia' : 'dampak belum dibuat'}</p>
                                                </TableCell>
                                                <TableCell data-label="Tindakan" className="text-right">
                                                    {canGovern ? (
                                                        <div className="flex flex-wrap justify-end gap-2">
                                                            {capabilities.files && <Button
                                                                variant="outline"
                                                                size="sm"
                                                                disabled={!ruleSet.sourceDocumentStored || actionLoading}
                                                                title={ruleSet.sourceDocumentStored
                                                                    ? 'Tampilkan PDF sumber terverifikasi; penampil PDF menyediakan opsi unduh.'
                                                                    : 'PDF belum tersedia pada private Blob.'}
                                                                onClick={() => openSourceDocument(ruleSet)}
                                                            ><FileDown /> PDF</Button>}
                                                            {ruleSet.status === 'draft' && canPublish && (
                                                                <>
                                                                    <Button variant="outline" size="sm" asChild>
                                                                        <Link to={`${instrument.editorPath}?ruleSetId=${ruleSet.id}&mode=draft`}>Edit isi</Link>
                                                                    </Button>
                                                                    <Button variant="outline" size="sm" onClick={() => validateDraft(ruleSet)}><FileCheck2 /> Validasi</Button>
                                                                    {capabilities.externalIntegrations && <Button variant="outline" size="sm" onClick={() => setImportRuleSet(ruleSet)}><Upload /> Impor JSON</Button>}
                                                                    {capabilities.fileUploads && <Button variant="outline" size="sm" onClick={() => setSourceRuleSet(ruleSet)}><Upload /> PDF sumber</Button>}
                                                                    <Button variant="outline" size="sm" onClick={() => setManifestRuleSet(ruleSet)}><ClipboardCheck /> Manifest</Button>
                                                                    <Button variant="outline" size="sm" onClick={() => generateImpact(ruleSet)} disabled={actionLoading}><GitBranch /> Diff & dampak</Button>
                                                                </>
                                                            )}
                                                            {canPublish && ACTIVATABLE_RULE_SET_STATUSES.includes(ruleSet.status) && (
                                                                <>
                                                                    <Button
                                                                        size="sm"
                                                                        disabled={actionLoading || Boolean(regulatoryActivationBlocker(ruleSet))}
                                                                        title={regulatoryActivationBlocker(ruleSet) || 'Validasi dan aktifkan katalog'}
                                                                        onClick={() => setActivation({ ruleSet })}
                                                                    ><ShieldCheck /> Aktifkan</Button>
                                                                    {ruleSet.status !== 'draft' && <Button variant="outline" size="sm" onClick={() => setWorkflow({ ruleSet, action: 'returnToDraft' })}><RotateCcw /> Kembalikan ke draft</Button>}
                                                                </>
                                                            )}
                                                            <Button variant="ghost" size="sm" onClick={() => setEventsRuleSet(ruleSet)}><History /> Audit</Button>
                                                        </div>
                                                    ) : canAudit ? (
                                                        <div className="flex flex-wrap justify-end gap-2">
                                                            {capabilities.files && <Button
                                                                variant="outline"
                                                                size="sm"
                                                                disabled={!ruleSet.sourceDocumentStored || actionLoading}
                                                                title={ruleSet.sourceDocumentStored
                                                                    ? 'Tampilkan PDF sumber terverifikasi; penampil PDF menyediakan opsi unduh.'
                                                                    : 'PDF belum tersedia pada private Blob.'}
                                                                onClick={() => openSourceDocument(ruleSet)}
                                                            ><FileDown /> PDF</Button>}
                                                            <Button variant="ghost" size="sm" onClick={() => setEventsRuleSet(ruleSet)}><History /> Audit</Button>
                                                        </div>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><LockKeyhole className="h-3.5 w-3.5" /> Terkunci</span>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}
                        </CardContent>
                    </Card>
                </>
            )}

            {cloneOpen && (
                <CloneRuleSetDialog
                    key={activeRuleSet?.id || instrumentType}
                    open={cloneOpen}
                    onOpenChange={setCloneOpen}
                    instrumentType={instrumentType}
                    activeRuleSet={activeRuleSet}
                    onCreated={loadRuleSets}
                />
            )}

            <ValidationResultDialog
                open={validationState.open}
                onOpenChange={(open) => setValidationState((prev) => ({ ...prev, open }))}
                ruleSet={validationState.ruleSet}
                loading={validationState.loading}
                report={validationState.report}
            />

            {capabilities.externalIntegrations && importRuleSet && (
                <ImportRuleManifestDialog
                    key={importRuleSet.id}
                    ruleSet={importRuleSet}
                    open={Boolean(importRuleSet)}
                    onClose={() => setImportRuleSet(null)}
                    onImported={loadRuleSets}
                />
            )}

            {capabilities.fileUploads && sourceRuleSet && (
                <VerifySourcePdfDialog
                    key={sourceRuleSet.id}
                    ruleSet={sourceRuleSet}
                    open={Boolean(sourceRuleSet)}
                    onClose={() => setSourceRuleSet(null)}
                    onVerified={loadRuleSets}
                />
            )}

            {manifestRuleSet && (
                <CompletenessManifestDialog
                    key={manifestRuleSet.id}
                    ruleSet={manifestRuleSet}
                    open={Boolean(manifestRuleSet)}
                    onClose={() => setManifestRuleSet(null)}
                    onSaved={loadRuleSets}
                    onValidationError={showValidationDetails}
                />
            )}

            {workflow && (
                <RuleWorkflowDialog
                    key={`${workflow.ruleSet.id}:${workflow.action}`}
                    workflow={workflow}
                    onClose={() => setWorkflow(null)}
                    onCompleted={loadRuleSets}
                    onValidationError={showValidationDetails}
                />
            )}

            {eventsRuleSet && (
                <RuleAuditEventsDialog
                    key={eventsRuleSet.id}
                    ruleSet={eventsRuleSet}
                    onClose={() => setEventsRuleSet(null)}
                />
            )}

            <RuleActivationAlertDialog
                activation={activation}
                loading={actionLoading}
                onCancel={() => setActivation(null)}
                onConfirm={activateDraft}
            />
        </div>
    )
}
