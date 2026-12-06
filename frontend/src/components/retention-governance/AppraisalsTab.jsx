import { useState } from 'react'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import { Link } from 'react-router-dom'
import { ClipboardCheck, Plus, Trash2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { TableSkeleton } from '@/components/skeletons'
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { useToast } from '@/hooks/use-toast'
import retentionGovernanceService from '@/services/retention-governance.service'
import {
    ArchivePicker,
    EvidenceLocator,
    OutcomeBadge,
    PaginationControls,
} from './RetentionGovernancePickers'
import {
    EMPTY_APPRAISAL,
    formatTimestamp,
    shortId,
    STATUS_LABELS,
} from './retention-governance-helpers'

export function AppraisalsTab({
    user,
    canOperate,
    appraisalStatus,
    onStatusChange,
    appraisalList,
}) {
    const { toast } = useToast()
    const [saving, jalankanSimpan] = useKunciSimpan()
    const [appraisalOpen, setAppraisalOpen] = useState(false)
    const [appraisalForm, setAppraisalForm] = useState(EMPTY_APPRAISAL)
    const [appraisalArchive, setAppraisalArchive] = useState(null)
    const [selectedAppraisal, setSelectedAppraisal] = useState(null)
    const [reviewMode, setReviewMode] = useState('approve')
    const [reviewReason, setReviewReason] = useState('')
    const [evidenceForm, setEvidenceForm] = useState({ label: '', evidenceUri: '', evidenceSha256: '', mediaType: 'application/pdf' })

    const appraisals = appraisalList.rows

    const run = async (operation, successMessage) => {
        const hasil = await jalankanSimpan(async () => {
            try {
                await operation()
                toast({ title: successMessage, description: 'Perubahan dan aktornya telah dicatat pada jejak audit.' })
                appraisalList.reload()
                return true
            } catch (error) {
                toast({ title: 'Tindakan belum berhasil', description: error.message, variant: 'destructive' })
                return false
            }
        })
        return Boolean(hasil)
    }

    const createAppraisal = async () => {
        const ok = await run(
            () => retentionGovernanceService.createAppraisal(appraisalForm),
            'Kasus penilaian dibuat',
        )
        if (ok) {
            setAppraisalOpen(false)
            setAppraisalForm(EMPTY_APPRAISAL)
            setAppraisalArchive(null)
        }
    }

    const openAppraisal = async (id) => {
        try {
            const response = await retentionGovernanceService.getAppraisal(id)
            setReviewReason('')
            setSelectedAppraisal(response.data || response)
        } catch (error) {
            toast({ title: 'Detail penilaian tidak dapat dimuat', description: error.message, variant: 'destructive' })
        }
    }

    const submitAppraisal = async () => {
        const ok = await run(() => retentionGovernanceService.submitAppraisal(selectedAppraisal.id), 'Penilaian diajukan')
        if (ok) setSelectedAppraisal(null)
    }

    const finalizeAppraisal = async () => {
        const action = reviewMode === 'approve'
            ? retentionGovernanceService.approveAppraisal
            : retentionGovernanceService.rejectAppraisal
        const ok = await run(
            () => action(selectedAppraisal.id, reviewReason),
            reviewMode === 'approve' ? 'Penilaian disetujui' : 'Penilaian ditolak',
        )
        if (ok) {
            setSelectedAppraisal(null)
            setReviewReason('')
        }
    }

    const addEvidence = async () => {
        const ok = await run(
            () => retentionGovernanceService.addEvidence(selectedAppraisal.id, evidenceForm),
            'Bukti penilaian ditambahkan',
        )
        if (ok) {
            setEvidenceForm({ label: '', evidenceUri: '', evidenceSha256: '', mediaType: 'application/pdf' })
            await openAppraisal(selectedAppraisal.id)
        }
    }

    return (
        <>
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <CardTitle>Kasus Dinilai Kembali</CardTitle>
                        <CardDescription>Assessor dan reviewer wajib berbeda.</CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Select value={appraisalStatus} onValueChange={onStatusChange}>
                            <SelectTrigger aria-label="Saring status penilaian" className="w-44"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua status</SelectItem>
                                <SelectItem value="open">Draft</SelectItem>
                                <SelectItem value="in_review">Menunggu telaah</SelectItem>
                                <SelectItem value="approved">Disetujui</SelectItem>
                                <SelectItem value="rejected">Ditolak</SelectItem>
                            </SelectContent>
                        </Select>
                        {canOperate && <Button onClick={() => setAppraisalOpen(true)}><Plus className="mr-2 h-4 w-4" />Buat penilaian</Button>}
                    </div>
                </CardHeader>
                <CardContent className="px-0 sm:px-6">
                    {appraisalList.loading ? (
                        <TableSkeleton rows={4} columns={5} />
                    ) : appraisalList.error && appraisals.length === 0 ? (
                        <GagalMuatDaftar judul="Daftar penilaian gagal dimuat" onCobaLagi={appraisalList.reload} />
                    ) : (
                        <Table responsive>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Arsip</TableHead>
                                    <TableHead>Jenis</TableHead>
                                    <TableHead>Usulan</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Tindakan</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {appraisals.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                                            Belum ada kasus penilaian pada penyaring ini.
                                        </TableCell>
                                    </TableRow>
                                ) : appraisals.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell data-label="Arsip"><Link className="font-mono text-xs text-primary hover:underline" to={`/arsip/detail/${item.arsipId}`}>{shortId(item.arsipId)}</Link></TableCell>
                                        <TableCell data-label="Jenis">{item.caseType}</TableCell>
                                        <TableCell data-label="Usulan"><OutcomeBadge value={item.proposedOutcome} /></TableCell>
                                        <TableCell data-label="Status"><Badge>{STATUS_LABELS[item.status] || item.status}</Badge></TableCell>
                                        <TableCell data-label="Tindakan" className="text-right"><Button size="sm" variant="outline" onClick={() => openAppraisal(item.id)}>Telaah</Button></TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                    <PaginationControls resource={appraisalList} />
                </CardContent>
            </Card>

            <Dialog open={appraisalOpen} onOpenChange={(next) => { if (!saving) setAppraisalOpen(next) }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Buat kasus penilaian</DialogTitle>
                        <DialogDescription>Gunakan untuk JRA manual, Dinilai Kembali, atau pengecualian komponen.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <ArchivePicker
                            value={appraisalForm.arsipId}
                            onChange={(arsipId) => {
                                setAppraisalArchive(null)
                                setAppraisalForm({ ...appraisalForm, arsipId, itemDecisions: [] })
                            }}
                            onSelect={setAppraisalArchive}
                            label="Berkas arsip yang dinilai"
                        />
                        <div className="space-y-1.5">
                            <Label htmlFor="appraisal-case-type">Jenis kasus</Label>
                            <Select value={appraisalForm.caseType} onValueChange={(value) => setAppraisalForm({ ...appraisalForm, caseType: value })}>
                                <SelectTrigger id="appraisal-case-type"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="jra_manual">JRA manual</SelectItem>
                                    <SelectItem value="dinilai_kembali">Dinilai Kembali</SelectItem>
                                    <SelectItem value="conditional_exception">Pengecualian komponen</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="appraisal-reason">Alasan</Label>
                            <Textarea id="appraisal-reason" value={appraisalForm.reason} onChange={(e) => setAppraisalForm({ ...appraisalForm, reason: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="appraisal-proposed-outcome">Usulan hasil</Label>
                            <Select value={appraisalForm.proposedOutcome} onValueChange={(value) => setAppraisalForm({ ...appraisalForm, proposedOutcome: value })}>
                                <SelectTrigger id="appraisal-proposed-outcome"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="musnah">Musnah</SelectItem>
                                    <SelectItem value="permanen">Permanen</SelectItem>
                                    <SelectItem value="dinilai_kembali">Dinilai Kembali</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="appraisal-rationale">Pertimbangan</Label>
                            <Textarea id="appraisal-rationale" value={appraisalForm.proposedRationale} onChange={(e) => setAppraisalForm({ ...appraisalForm, proposedRationale: e.target.value })} />
                        </div>
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="text-sm font-medium leading-none">Keputusan komponen (opsional)</p>
                                    <p className="text-xs text-muted-foreground">Gunakan hanya jika hasil komponen berbeda dari keputusan berkas.</p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={!appraisalForm.arsipId}
                                    onClick={() => setAppraisalForm({
                                        ...appraisalForm,
                                        itemDecisions: [...appraisalForm.itemDecisions, { arsipItemId: '', outcome: 'permanen', basis: '' }],
                                    })}
                                >
                                    Tambah komponen
                                </Button>
                            </div>
                            {appraisalForm.itemDecisions.map((item, index) => (
                                <div key={index} className="grid gap-2 rounded border p-3 sm:grid-cols-[1fr_150px_auto]">
                                    {appraisalArchive?.items?.length ? (
                                        <Select
                                            value={item.arsipItemId}
                                            onValueChange={(value) => {
                                                const next = [...appraisalForm.itemDecisions]
                                                next[index] = { ...item, arsipItemId: value }
                                                setAppraisalForm({ ...appraisalForm, itemDecisions: next })
                                            }}
                                        >
                                            <SelectTrigger aria-label={`Komponen ${index + 1}`}><SelectValue placeholder="Pilih komponen" /></SelectTrigger>
                                            <SelectContent>
                                                {appraisalArchive.items.map((archiveItem) => (
                                                    <SelectItem key={archiveItem.id} value={archiveItem.id}>
                                                        {archiveItem.nomorItem || 'Tanpa nomor'} — {archiveItem.uraianItem || 'Tanpa uraian'}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    ) : (
                                        <Input
                                            aria-label={`UUID komponen ${index + 1}`}
                                            placeholder="UUID komponen"
                                            value={item.arsipItemId}
                                            onChange={(e) => {
                                                const next = [...appraisalForm.itemDecisions]
                                                next[index] = { ...item, arsipItemId: e.target.value }
                                                setAppraisalForm({ ...appraisalForm, itemDecisions: next })
                                            }}
                                        />
                                    )}
                                    <Select
                                        value={item.outcome}
                                        onValueChange={(value) => {
                                            const next = [...appraisalForm.itemDecisions]
                                            next[index] = { ...item, outcome: value }
                                            setAppraisalForm({ ...appraisalForm, itemDecisions: next })
                                        }}
                                    >
                                        <SelectTrigger aria-label={`Hasil komponen ${index + 1}`}><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="musnah">Musnah</SelectItem>
                                            <SelectItem value="permanen">Permanen</SelectItem>
                                            <SelectItem value="dinilai_kembali">Dinilai Kembali</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        aria-label={`Hapus komponen ${index + 1}`}
                                        onClick={() => setAppraisalForm({
                                            ...appraisalForm,
                                            itemDecisions: appraisalForm.itemDecisions.filter((_, i) => i !== index),
                                        })}
                                    >
                                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    </Button>
                                    <Textarea
                                        aria-label={`Dasar keputusan komponen ${index + 1}`}
                                        className="sm:col-span-3"
                                        placeholder="Dasar keputusan komponen (minimal 10 karakter)"
                                        value={item.basis}
                                        onChange={(e) => {
                                            const next = [...appraisalForm.itemDecisions]
                                            next[index] = { ...item, basis: e.target.value }
                                            setAppraisalForm({ ...appraisalForm, itemDecisions: next })
                                        }}
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                    <DialogFooter sticky>
                        <Button variant="outline" disabled={saving} onClick={() => setAppraisalOpen(false)}>Batal</Button>
                        <Button
                            disabled={
                                saving
                                || !appraisalForm.arsipId
                                || appraisalForm.reason.trim().length < 20
                                || appraisalForm.proposedRationale.trim().length < 20
                                || appraisalForm.itemDecisions.some((item) => !item.arsipItemId || item.basis.trim().length < 10)
                            }
                            onClick={createAppraisal}
                        >
                            Simpan kasus
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(selectedAppraisal)} onOpenChange={(open) => { if (!saving && !open) setSelectedAppraisal(null) }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Penilaian {shortId(selectedAppraisal?.id)}</DialogTitle>
                        <DialogDescription>Status: {STATUS_LABELS[selectedAppraisal?.status] || selectedAppraisal?.status}</DialogDescription>
                    </DialogHeader>
                    {selectedAppraisal && (
                        <div className="space-y-4">
                            <div className="rounded border p-3 text-sm">
                                <p><b>Arsip:</b> <Link className="text-primary underline break-all" to={`/arsip/detail/${selectedAppraisal.arsipId}`}>{selectedAppraisal.arsipId}</Link></p>
                                <p className="whitespace-pre-line"><b>Alasan:</b> {selectedAppraisal.reason}</p>
                                <p><b>Usulan:</b> <OutcomeBadge value={selectedAppraisal.proposedOutcome} /></p>
                                <p><b>Pertimbangan:</b> {selectedAppraisal.proposedRationale}</p>
                                <p className="mt-2 text-xs break-all text-muted-foreground">Assessor: {selectedAppraisal.assessorId} · dibuat {formatTimestamp(selectedAppraisal.createdAt)}</p>
                                {selectedAppraisal.submittedAt && <p className="text-xs text-muted-foreground">Diajukan: {formatTimestamp(selectedAppraisal.submittedAt)}</p>}
                                {selectedAppraisal.submissionSha256 && <p className="mt-2 break-all font-mono text-xs text-muted-foreground">Hash pengajuan: {selectedAppraisal.submissionSha256}</p>}
                                {selectedAppraisal.reviewerId && <p className="mt-2 text-xs break-all text-muted-foreground">Reviewer: {selectedAppraisal.reviewerId} · ditelaah {formatTimestamp(selectedAppraisal.reviewedAt)}</p>}
                                {selectedAppraisal.reviewReason && <p className="mt-1"><b>Alasan reviewer:</b> {selectedAppraisal.reviewReason}</p>}
                            </div>

                            <div className="space-y-2">
                                <h3 className="font-semibold">Bukti pendukung ({selectedAppraisal.evidence?.length || 0})</h3>
                                {selectedAppraisal.evidence?.length ? selectedAppraisal.evidence.map((evidence) => (
                                    <div key={evidence.id} className="rounded border p-3 text-sm">
                                        <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{evidence.label}</span><Badge variant="outline">{evidence.mediaType || 'bukti'}</Badge></div>
                                        <p className="mt-2"><EvidenceLocator uri={evidence.evidenceUri} /></p>
                                        <p className="mt-2 break-all font-mono text-xs text-muted-foreground">SHA-256: {evidence.evidenceSha256}</p>
                                    </div>
                                )) : <p className="rounded border border-dashed p-3 text-sm text-muted-foreground">Belum ada bukti pendukung.</p>}
                            </div>

                            <div className="space-y-2">
                                <h3 className="font-semibold">Usulan keputusan komponen ({selectedAppraisal.proposedItemDecisions?.length || 0})</h3>
                                {selectedAppraisal.proposedItemDecisions?.length ? selectedAppraisal.proposedItemDecisions.map((item) => (
                                    <div key={item.arsipItemId} className="rounded border p-3 text-sm">
                                        <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs break-all">{item.arsipItemId}</span><OutcomeBadge value={item.outcome} /></div>
                                        <p className="mt-2">{item.basis}</p>
                                    </div>
                                )) : <p className="text-sm text-muted-foreground">Tidak ada pengecualian; hasil berkas berlaku untuk seluruh komponen.</p>}
                            </div>

                            <div className="space-y-2">
                                <h3 className="font-semibold">Keputusan final ({selectedAppraisal.decisions?.length || 0})</h3>
                                {selectedAppraisal.decisions?.length ? selectedAppraisal.decisions.map((decision) => {
                                    const itemDecisions = (selectedAppraisal.itemDecisions || []).filter((item) => item.decisionId === decision.id)
                                    return (
                                        <div key={decision.id} className="space-y-3 rounded border p-3 text-sm">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Badge variant={decision.decisionStatus === 'approved' ? 'success' : 'danger'}>{decision.decisionStatus === 'approved' ? 'Disetujui' : 'Ditolak'}</Badge>
                                                    {decision.outcome && <OutcomeBadge value={decision.outcome} />}
                                                </div>
                                                <span className="text-xs text-muted-foreground">{formatTimestamp(decision.createdAt)}</span>
                                            </div>
                                            <p><b>Dasar keputusan:</b> {decision.rationale}</p>
                                            <p className="text-xs break-all text-muted-foreground">Assessor: {decision.assessorId} · Reviewer: {decision.reviewerId}</p>
                                            <p className="break-all rounded bg-muted p-2 font-mono text-xs">SHA-256 keputusan: {decision.decisionSha256}</p>
                                            <div className="space-y-2 border-t pt-3">
                                                <p className="font-medium">Keputusan final per komponen ({itemDecisions.length})</p>
                                                {itemDecisions.length ? itemDecisions.map((item) => (
                                                    <div key={item.id} className="rounded border bg-muted/30 p-3">
                                                        <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs break-all">{item.arsipItemId}</span><OutcomeBadge value={item.outcome} /></div>
                                                        <p className="mt-2">{item.basis}</p>
                                                        <p className="mt-2 break-all font-mono text-xs text-muted-foreground">SHA-256: {item.decisionSha256}</p>
                                                    </div>
                                                )) : <p className="text-xs text-muted-foreground">Tidak ada keputusan komponen terpisah; keputusan berkas berlaku untuk seluruh komponen.</p>}
                                            </div>
                                        </div>
                                    )
                                }) : <p className="rounded border border-dashed p-3 text-sm text-muted-foreground">Keputusan final belum diterbitkan.</p>}
                            </div>

                            {selectedAppraisal.status === 'open' && selectedAppraisal.assessorId === user?.id && (
                                <div className="grid gap-2 rounded border p-3">
                                    <p className="text-sm font-medium leading-none">Tambahkan bukti pendukung</p>
                                    <Input aria-label="Label bukti" placeholder="Label bukti" value={evidenceForm.label} onChange={(e) => setEvidenceForm({ ...evidenceForm, label: e.target.value })} />
                                    <Input aria-label="Alamat bukti" placeholder="https://, urn:, atau attachment:" value={evidenceForm.evidenceUri} onChange={(e) => setEvidenceForm({ ...evidenceForm, evidenceUri: e.target.value })} />
                                    <Input aria-label="SHA-256 bukti" className="font-mono text-xs" placeholder="SHA-256" value={evidenceForm.evidenceSha256} onChange={(e) => setEvidenceForm({ ...evidenceForm, evidenceSha256: e.target.value })} />
                                    <Button variant="outline" disabled={saving} onClick={addEvidence}>Tambahkan bukti</Button>
                                </div>
                            )}
                            {selectedAppraisal.status === 'open' && selectedAppraisal.assessorId !== user?.id && (
                                <Alert><AlertTitle>Mode baca</AlertTitle><AlertDescription>Hanya assessor pembuat kasus yang dapat menambah bukti dan mengajukan penilaian ini.</AlertDescription></Alert>
                            )}

                            {selectedAppraisal.status === 'in_review' && canOperate && (
                                <div className="grid gap-2 rounded border p-3">
                                    {selectedAppraisal.assessorId === user?.id && (
                                        <Alert variant="destructive"><AlertTitle>Pemisahan tugas</AlertTitle><AlertDescription>Assessor tidak boleh menelaah penilaian yang dibuatnya sendiri.</AlertDescription></Alert>
                                    )}
                                    <Select value={reviewMode} onValueChange={setReviewMode}>
                                        <SelectTrigger aria-label="Keputusan reviewer"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="approve">Setujui</SelectItem>
                                            <SelectItem value="reject">Tolak</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <Textarea aria-label="Alasan keputusan reviewer" placeholder="Alasan keputusan reviewer (minimal 10 karakter)" value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} />
                                    <Button onClick={finalizeAppraisal} disabled={saving || reviewReason.trim().length < 10 || selectedAppraisal.assessorId === user?.id}>
                                        {reviewMode === 'approve' ? 'Setujui penilaian' : 'Tolak penilaian'}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                    <DialogFooter sticky>
                        {selectedAppraisal?.status === 'open' && selectedAppraisal.assessorId === user?.id && (
                            <Button onClick={submitAppraisal} disabled={saving || !selectedAppraisal.evidence?.length}>
                                <ClipboardCheck className="mr-2 h-4 w-4" />Ajukan untuk telaah
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
