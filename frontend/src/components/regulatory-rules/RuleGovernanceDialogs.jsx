import { useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    FileCheck2,
    Upload,
    XCircle,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { regulatorySourceUploadError } from '@/lib/archive-upload'
import regulatoryRuleSetService from '@/services/regulatory-rule-set.service'
import { uploadFileToBlob } from '@/services/blob-upload.service'
import { ValidationReport } from './ActiveRuleCard'
import {
    cleanClonePayload,
    defaultEffectiveDate,
    EMPTY_CLONE_FORM,
    EMPTY_MANIFEST_FORM,
    INSTRUMENTS,
    MULTIPART_FALLBACK_MAX_BYTES,
    parsePageRanges,
    WORKFLOW_ACTION,
} from './regulatory-rules-helpers'

export function CloneRuleSetDialog({ open, onOpenChange, instrumentType, activeRuleSet, onCreated }) {
    const { toast } = useToast()
    const [submitting, setSubmitting] = useState(false)
    const [cloneForm, setCloneForm] = useState(() => {
        if (!activeRuleSet) return EMPTY_CLONE_FORM
        const date = defaultEffectiveDate(activeRuleSet)
        return { ...EMPTY_CLONE_FORM, version: `${activeRuleSet.version}-revisi-${date}`, effectiveFrom: date }
    })

    const instrument = INSTRUMENTS[instrumentType]

    const submitClone = async (event) => {
        event.preventDefault()
        if (!cloneForm.version.trim() || !cloneForm.effectiveFrom) return
        try {
            setSubmitting(true)
            const response = await regulatoryRuleSetService.cloneActive(instrumentType, cleanClonePayload(cloneForm))
            onOpenChange(false)
            toast({
                title: 'Draft versi baru dibuat',
                description: `${response.data?.itemCount ?? 0} item disalin. Lengkapi PDF sumber, manifest, dan analisis dampak sebelum aktivasi.`,
            })
            await onCreated()
        } catch (error) {
            toast({ title: 'Gagal membuat draft', description: error.message, variant: 'destructive' })
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <form onSubmit={submitClone}>
                    <DialogHeader>
                        <DialogTitle>Buat draft {instrument.label}</DialogTitle>
                        <DialogDescription>
                            Seluruh item versi aktif disalin. Kolom yang dikosongkan akan mewarisi metadata versi aktif.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-5 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="rule-version">Versi <span className="text-destructive">*</span></Label>
                            <Input id="rule-version" value={cloneForm.version} maxLength={100} onChange={(event) => setCloneForm((form) => ({ ...form, version: event.target.value }))} required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="effective-from">Tanggal berlaku <span className="text-destructive">*</span></Label>
                            <Input id="effective-from" type="date" value={cloneForm.effectiveFrom} onChange={(event) => setCloneForm((form) => ({ ...form, effectiveFrom: event.target.value }))} required />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <Label htmlFor="rule-name">Nama edisi</Label>
                            <Input id="rule-name" value={cloneForm.name} onChange={(event) => setCloneForm((form) => ({ ...form, name: event.target.value }))} placeholder={activeRuleSet?.name} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="regulation-number">Nomor peraturan</Label>
                            <Input id="regulation-number" value={cloneForm.regulationNumber} onChange={(event) => setCloneForm((form) => ({ ...form, regulationNumber: event.target.value }))} placeholder={activeRuleSet?.regulationNumber} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="source-document">Nama dokumen sumber</Label>
                            <Input id="source-document" value={cloneForm.sourceDocumentName} onChange={(event) => setCloneForm((form) => ({ ...form, sourceDocumentName: event.target.value }))} placeholder="Nama berkas PDF resmi" />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <Label htmlFor="legal-basis">Dasar hukum</Label>
                            <Textarea id="legal-basis" value={cloneForm.legalBasis} onChange={(event) => setCloneForm((form) => ({ ...form, legalBasis: event.target.value }))} rows={2} placeholder="Kosongkan untuk memakai dasar hukum versi aktif" />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <Label htmlFor="source-url">URL sumber resmi</Label>
                            <Input id="source-url" type="url" value={cloneForm.sourceUrl} onChange={(event) => setCloneForm((form) => ({ ...form, sourceUrl: event.target.value }))} placeholder="https://..." />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <Label htmlFor="change-summary">Ringkasan perubahan</Label>
                            <Textarea id="change-summary" value={cloneForm.changeSummary} onChange={(event) => setCloneForm((form) => ({ ...form, changeSummary: event.target.value }))} rows={3} placeholder="Uraikan alasan dan ruang lingkup perubahan." />
                        </div>
                    </div>
                    <DialogFooter sticky>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Batal</Button>
                        <Button type="submit" disabled={submitting || !cloneForm.version.trim() || !cloneForm.effectiveFrom}>
                            {submitting ? 'Menyalin…' : 'Buat draft'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function ValidationResultDialog({ open, onOpenChange, ruleSet, loading, report }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Hasil validasi {ruleSet?.version}</DialogTitle>
                    <DialogDescription>
                        Pemeriksaan struktur, item yang dapat dipilih, aturan retensi, dan hash konten draft.
                    </DialogDescription>
                </DialogHeader>
                {loading ? (
                    <div className="space-y-3 py-4"><Skeleton className="h-20" /><Skeleton className="h-28" /></div>
                ) : (
                    <ValidationReport report={report} />
                )}
                <DialogFooter sticky>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>Tutup</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

const MAX_DIRECT_MANIFEST_BYTES = 4 * 1024 * 1024
const SAFE_MULTIPART_FALLBACK_CODES = new Set([
    'UPLOAD_CONNECTION_FAILED',
    'UPLOAD_BLOCKED_BY_POLICY',
    'UPLOAD_SERVER_UNAVAILABLE',
])

export function ImportRuleManifestDialog({ ruleSet, open, onClose, onImported }) {
    const { toast } = useToast()
    const [submitting, setSubmitting] = useState(false)
    const [importItems, setImportItems] = useState([])
    const [importFileName, setImportFileName] = useState('')
    const [importError, setImportError] = useState('')
    const [importResult, setImportResult] = useState(null)

    const readImportFile = async (event) => {
        const file = event.target.files?.[0]
        setImportItems([])
        setImportResult(null)
        setImportError('')
        setImportFileName(file?.name || '')
        if (!file) return
        if (file.size > 10 * 1024 * 1024) {
            setImportError('Berkas melebihi batas 10 MiB.')
            return
        }
        try {
            const parsed = JSON.parse(await file.text())
            const items = Array.isArray(parsed) ? parsed : parsed?.items
            if (!Array.isArray(items)) {
                throw new Error('JSON harus berupa array item atau objek dengan properti "items".')
            }
            if (items.length < 1 || items.length > 3000) {
                throw new Error('Manifest harus berisi 1 sampai 3.000 item.')
            }
            const payloadBytes = new TextEncoder().encode(JSON.stringify({ items })).length
            if (payloadBytes > MAX_DIRECT_MANIFEST_BYTES) {
                throw new Error('Ukuran payload JSON terkompresi melebihi batas 4 MiB untuk impor langsung. Ringkas deskripsi atau kurangi jumlah item per unggahan.')
            }
            setImportItems(items)
        } catch (error) {
            setImportError(error instanceof SyntaxError ? 'Berkas bukan JSON yang valid.' : error.message)
        }
    }

    const submitImport = async () => {
        if (!ruleSet || !importItems.length) return
        try {
            setSubmitting(true)
            setImportError('')
            setImportResult(null)
            const response = await regulatoryRuleSetService.importItems(ruleSet.id, importItems)
            setImportResult(response.data)
            toast({
                title: 'Manifest draft berhasil diimpor',
                description: `${response.data?.imported ?? importItems.length} item menggantikan isi draft secara atomik.`,
            })
            await onImported()
        } catch (error) {
            if (error.details && !Array.isArray(error.details) && 'valid' in error.details) {
                setImportResult({ imported: 0, validation: error.details })
            }
            setImportError(error.message)
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Impor manifest ke draft {ruleSet?.version}</DialogTitle>
                    <DialogDescription>
                        Impor yang lolos validasi akan mengganti seluruh isi draft secara atomik. Versi aktif dan snapshot arsip tidak berubah.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="rule-manifest">Berkas JSON</Label>
                        <Input
                            id="rule-manifest"
                            key={ruleSet?.id}
                            type="file"
                            accept="application/json,.json"
                            disabled={submitting}
                            onChange={readImportFile}
                        />
                        <p className="text-xs text-muted-foreground">
                            Dapat berupa array item langsung atau objek <span className="font-mono">{'{ "items": [...] }'}</span>; maksimal 3.000 item dan 4 MiB payload JSON.
                        </p>
                    </div>

                    {importFileName && !importError && !importResult && (
                        <Alert>
                            <FileCheck2 className="h-4 w-4" />
                            <AlertTitle>{importFileName}</AlertTitle>
                            <AlertDescription>{importItems.length} item siap diperiksa dan diimpor oleh server.</AlertDescription>
                        </Alert>
                    )}

                    {importError && (
                        <Alert variant="destructive">
                            <XCircle className="h-4 w-4" />
                            <AlertTitle>Impor belum berhasil</AlertTitle>
                            <AlertDescription>{importError}</AlertDescription>
                        </Alert>
                    )}

                    {importResult && (
                        <>
                            {importResult.imported > 0 && (
                                <Alert>
                                    <CheckCircle2 className="h-4 w-4 text-success" />
                                    <AlertTitle>{importResult.imported} item berhasil disimpan</AlertTitle>
                                    <AlertDescription>Hasil di bawah ini adalah validasi atas isi draft yang baru.</AlertDescription>
                                </Alert>
                            )}
                            <ValidationReport report={importResult.validation} />
                        </>
                    )}
                </div>

                <DialogFooter sticky>
                    <Button variant="outline" onClick={onClose} disabled={submitting}>Tutup</Button>
                    {!importResult?.imported && (
                        <Button onClick={submitImport} disabled={submitting || importItems.length === 0 || Boolean(importError)}>
                            <Upload /> {submitting ? 'Memvalidasi dan mengimpor…' : 'Ganti isi draft'}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export function VerifySourcePdfDialog({ ruleSet, open, onClose, onVerified }) {
    const { toast } = useToast()
    const [submitting, setSubmitting] = useState(false)
    const [sourceFile, setSourceFile] = useState(null)
    const [sourceUploadProgress, setSourceUploadProgress] = useState(null)

    const uploadSourceDocument = async () => {
        if (!ruleSet || !sourceFile) return
        try {
            const validationError = regulatorySourceUploadError(sourceFile)
            if (validationError) throw new Error(validationError)
            setSubmitting(true)
            setSourceUploadProgress(0)
            let response
            let blob = null
            try {
                blob = await uploadFileToBlob(sourceFile, {
                    folder: 'regulatory-sources',
                    purpose: 'regulatory_source',
                    ruleSetId: ruleSet.id,
                    onProgress: ({ percentage }) => setSourceUploadProgress(Math.round(percentage)),
                })
            } catch (directUploadError) {
                const canFallback = sourceFile.size <= MULTIPART_FALLBACK_MAX_BYTES
                    && SAFE_MULTIPART_FALLBACK_CODES.has(directUploadError?.code)
                if (!canFallback) throw directUploadError
                setSourceUploadProgress(null)
                response = await regulatoryRuleSetService.verifySourceDocument(ruleSet.id, sourceFile)
            }
            if (blob) {
                setSourceUploadProgress(null)
                response = await regulatoryRuleSetService.verifySourceDocumentFromBlob(
                    ruleSet.id,
                    blob.url,
                    sourceFile.name,
                )
            }
            toast({
                title: 'PDF sumber terverifikasi',
                description: `${response.data?.sourceDocumentPageCount ?? response.data?.ruleSet?.sourceDocumentPageCount ?? 'Jumlah'} halaman dihitung server dan hash SHA-256 disimpan.`,
            })
            onClose()
            await onVerified()
        } catch (error) {
            toast({ title: 'Verifikasi PDF gagal', description: error.message, variant: 'destructive' })
        } finally {
            setSubmitting(false)
            setSourceUploadProgress(null)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Verifikasi PDF sumber {ruleSet?.version}</DialogTitle>
                    <DialogDescription>
                        Unggah salinan PDF resmi (maks. 50 MiB) langsung ke penyimpanan privat. Nama, ukuran, jumlah halaman, dan SHA-256 diverifikasi server; hash tidak dapat diisi manual.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-3 py-3">
                    <Label htmlFor="official-source-pdf">Dokumen PDF resmi</Label>
                    <Input
                        id="official-source-pdf"
                        type="file"
                        accept="application/pdf,.pdf"
                        disabled={submitting}
                        onChange={(event) => { setSourceFile(event.target.files?.[0] || null); setSourceUploadProgress(null) }}
                    />
                    {sourceFile && <p className="text-sm text-muted-foreground">{sourceFile.name} · {(sourceFile.size / 1024 / 1024).toFixed(2)} MiB</p>}
                    {sourceUploadProgress !== null && <p className="text-sm text-muted-foreground">Mengunggah ke penyimpanan privat: {sourceUploadProgress}%</p>}
                </div>
                <DialogFooter>
                    <Button variant="outline" disabled={submitting} onClick={onClose}>Batal</Button>
                    <Button disabled={!sourceFile || submitting} onClick={uploadSourceDocument}>
                        <Upload /> {submitting ? sourceUploadProgress === null ? 'Memverifikasi…' : `Mengunggah ${sourceUploadProgress}%` : 'Unggah dan verifikasi'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export function CompletenessManifestDialog({ ruleSet, open, onClose, onSaved, onValidationError }) {
    const { toast } = useToast()
    const [submitting, setSubmitting] = useState(false)
    const [manifestForm, setManifestForm] = useState(() => {
        if (!ruleSet) return EMPTY_MANIFEST_FORM
        const existing = ruleSet.completenessManifest || {}
        return {
            expectedItemCount: existing.expectedItemCount ?? '',
            expectedSelectableCount: existing.expectedSelectableCount ?? '',
            sourcePageCount: existing.sourcePageCount ?? ruleSet.sourceDocumentPageCount ?? '',
            coveredPageRanges: Array.isArray(existing.coveredPageRanges)
                ? existing.coveredPageRanges.map(({ start, end }) => (start === end ? String(start) : `${start}-${end}`)).join(', ')
                : '',
            verificationStatement: existing.verificationStatement || '',
        }
    })

    const saveManifest = async (event) => {
        event.preventDefault()
        if (!ruleSet) return
        try {
            setSubmitting(true)
            const payload = {
                expectedItemCount: Number(manifestForm.expectedItemCount),
                expectedSelectableCount: Number(manifestForm.expectedSelectableCount),
                sourcePageCount: Number(manifestForm.sourcePageCount),
                coveredPageRanges: parsePageRanges(manifestForm.coveredPageRanges),
                verificationStatement: manifestForm.verificationStatement.trim(),
            }
            await regulatoryRuleSetService.saveCompletenessManifest(ruleSet.id, payload)
            toast({ title: 'Manifest kelengkapan terverifikasi', description: 'Jumlah butir dan cakupan halaman telah dicocokkan oleh server.' })
            onClose()
            await onSaved()
        } catch (error) {
            toast({ title: 'Manifest belum dapat disimpan', description: error.message, variant: 'destructive' })
            onValidationError?.(error, ruleSet)
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <form onSubmit={saveManifest}>
                    <DialogHeader>
                        <DialogTitle>Manifest kelengkapan {ruleSet?.version}</DialogTitle>
                        <DialogDescription>
                            Nyatakan jumlah butir yang diharapkan dan halaman PDF yang sudah dialihaksarakan. Server mencocokkannya dengan isi draft dan PDF terverifikasi.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-5 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="expected-items">Jumlah seluruh butir</Label>
                            <Input id="expected-items" type="number" min="1" value={manifestForm.expectedItemCount} onChange={(event) => setManifestForm((form) => ({ ...form, expectedItemCount: event.target.value }))} required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="expected-selectable">Jumlah butir dapat dipilih</Label>
                            <Input id="expected-selectable" type="number" min="1" value={manifestForm.expectedSelectableCount} onChange={(event) => setManifestForm((form) => ({ ...form, expectedSelectableCount: event.target.value }))} required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="source-pages">Jumlah halaman sumber</Label>
                            <Input id="source-pages" type="number" min="1" value={manifestForm.sourcePageCount} onChange={(event) => setManifestForm((form) => ({ ...form, sourcePageCount: event.target.value }))} required />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="covered-pages">Halaman tercakup</Label>
                            <Input id="covered-pages" value={manifestForm.coveredPageRanges} onChange={(event) => setManifestForm((form) => ({ ...form, coveredPageRanges: event.target.value }))} placeholder="1-25, 27, 30-42" required />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <Label htmlFor="verification-statement">Pernyataan pemeriksaan</Label>
                            <Textarea id="verification-statement" minLength={20} maxLength={4000} rows={4} value={manifestForm.verificationStatement} onChange={(event) => setManifestForm((form) => ({ ...form, verificationStatement: event.target.value }))} placeholder="Jelaskan cara jumlah butir dan cakupan halaman diperiksa terhadap PDF resmi." required />
                        </div>
                    </div>
                    <DialogFooter sticky>
                        <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>Batal</Button>
                        <Button type="submit" disabled={submitting || manifestForm.verificationStatement.trim().length < 20}>{submitting ? 'Memeriksa…' : 'Verifikasi manifest'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function RuleWorkflowDialog({ workflow, onClose, onCompleted, onValidationError }) {
    const { toast } = useToast()
    const [submitting, setSubmitting] = useState(false)
    const [workflowNote, setWorkflowNote] = useState('')

    const runWorkflow = async () => {
        if (!workflow || workflowNote.trim().length < 10) return
        try {
            setSubmitting(true)
            await regulatoryRuleSetService[workflow.action](workflow.ruleSet.id, workflowNote.trim())
            toast({
                title: `${WORKFLOW_ACTION[workflow.action].button} berhasil`,
                description: 'Status dan catatan keputusan tersimpan dalam rantai audit yang dapat diverifikasi.',
            })
            onClose()
            await onCompleted()
        } catch (error) {
            toast({ title: 'Perubahan status gagal', description: error.message, variant: 'destructive' })
            onValidationError?.(error, workflow.ruleSet)
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Dialog open={Boolean(workflow)} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{workflow ? WORKFLOW_ACTION[workflow.action].title : ''}</DialogTitle>
                    <DialogDescription>{workflow ? WORKFLOW_ACTION[workflow.action].description : ''}</DialogDescription>
                </DialogHeader>
                <div className="space-y-2 py-3">
                    <Label htmlFor="workflow-note">Catatan keputusan <span className="text-destructive">*</span></Label>
                    <Textarea id="workflow-note" rows={5} minLength={10} maxLength={4000} value={workflowNote} onChange={(event) => setWorkflowNote(event.target.value)} placeholder="Tuliskan hasil pemeriksaan, dasar keputusan, atau koreksi yang diperlukan." />
                    <p className="text-xs text-muted-foreground">Minimal 10 karakter. Catatan menjadi bagian dari bukti audit.</p>
                </div>
                <DialogFooter>
                    <Button variant="outline" disabled={submitting} onClick={onClose}>Batal</Button>
                    <Button disabled={submitting || workflowNote.trim().length < 10} onClick={runWorkflow}>
                        {submitting ? 'Menyimpan…' : workflow ? WORKFLOW_ACTION[workflow.action].button : 'Simpan'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export function RuleActivationAlertDialog({ activation, loading, onCancel, onConfirm }) {
    return (
        <AlertDialog open={Boolean(activation)} onOpenChange={(open) => !open && !loading && onCancel()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Aktifkan versi {activation?.ruleSet.version}?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Sistem akan memvalidasi sumber, manifest, isi, analisis dampak, dan tanggal berlaku. Jika semua pemeriksaan lulus, versi ini langsung aktif untuk registrasi arsip baru. Versi sebelumnya dan snapshot arsip lama tetap tersimpan.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {activation?.report?.warnings?.length > 0 && (
                    <Alert>
                        <AlertTriangle className="h-4 w-4 text-warning" />
                        <AlertTitle>{activation.report.warnings.length} peringatan perlu dicatat</AlertTitle>
                        <AlertDescription>Periksa dan catat peringatan ini sebelum mengaktifkan versi.</AlertDescription>
                    </Alert>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={loading}>Batal</AlertDialogCancel>
                    <AlertDialogAction onClick={onConfirm} disabled={loading}>
                        {loading ? 'Mengaktifkan…' : 'Ya, aktifkan versi'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
