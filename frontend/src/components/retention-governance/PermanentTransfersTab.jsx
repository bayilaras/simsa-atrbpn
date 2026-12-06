import { useState } from 'react'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import { Link } from 'react-router-dom'
import { ArchiveRestore, CheckCircle2, History, Plus, ShieldCheck, Trash2 } from 'lucide-react'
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
    PaginationControls,
    PermanentDecisionPicker,
    VerifiedAttachmentPicker,
} from './RetentionGovernancePickers'
import {
    EMPTY_TRANSFER,
    formatTimestamp,
    shortId,
    STATUS_LABELS,
} from './retention-governance-helpers'

const EMPTY_TRANSFER_EVENT = {
    eventAt: '',
    referenceNumber: '',
    counterparty: '',
    documentUri: '',
    documentSha256: '',
    documentAttachmentId: '',
    notes: '',
}

export function PermanentTransfersTab({
    user,
    canOperate,
    transferList,
}) {
    const { toast } = useToast()
    const [saving, jalankanSimpan] = useKunciSimpan()
    const [transferOpen, setTransferOpen] = useState(false)
    const [transferForm, setTransferForm] = useState(EMPTY_TRANSFER)
    const [selectedTransfer, setSelectedTransfer] = useState(null)
    const [transferEventMode, setTransferEventMode] = useState('handover')
    const [transferEvent, setTransferEvent] = useState(EMPTY_TRANSFER_EVENT)
    const [cancellationReason, setCancellationReason] = useState('')
    const [cancellationReview, setCancellationReview] = useState({ verdict: 'approved', note: '' })

    const transfers = transferList.rows

    const run = async (operation, successMessage) => {
        const hasil = await jalankanSimpan(async () => {
            try {
                await operation()
                toast({ title: successMessage, description: 'Perubahan dan aktornya telah dicatat pada jejak audit.' })
                transferList.reload()
                return true
            } catch (error) {
                toast({ title: 'Tindakan belum berhasil', description: error.message, variant: 'destructive' })
                return false
            }
        })
        return Boolean(hasil)
    }

    const createTransfer = async () => {
        const ok = await run(() => retentionGovernanceService.createPermanentTransfer(transferForm), 'Manifest penyerahan dibuat')
        if (ok) {
            setTransferOpen(false)
            setTransferForm(EMPTY_TRANSFER)
        }
    }

    const openNewTransfer = () => {
        setTransferForm({
            ...EMPTY_TRANSFER,
            items: [{ ...EMPTY_TRANSFER.items[0] }],
        })
        setTransferOpen(true)
    }

    const openReplacementTransfer = () => {
        if (!selectedTransfer || selectedTransfer.status !== 'cancelled') return
        setTransferForm({
            manifestNumber: '',
            destination: selectedTransfer.destination || '',
            description: `Pengganti manifest ${selectedTransfer.manifestNumber}`,
            supersedesManifestId: selectedTransfer.id,
            items: (selectedTransfer.items || []).map((item) => ({
                arsipId: item.arsipId,
                appraisalDecisionId: item.appraisalDecisionId,
                objectUri: item.objectUri,
                objectSha256: item.objectSha256,
            })),
        })
        setSelectedTransfer(null)
        setTransferOpen(true)
    }

    const openTransfer = async (id) => {
        try {
            const response = await retentionGovernanceService.getPermanentTransfer(id)
            const detail = response.data || response
            setSelectedTransfer(detail)
            setTransferEventMode(detail.status === 'handed_over' ? 'acknowledgement' : 'handover')
            setTransferEvent(EMPTY_TRANSFER_EVENT)
            setCancellationReason('')
            setCancellationReview({ verdict: 'approved', note: '' })
        } catch (error) {
            toast({ title: 'Manifest tidak dapat dimuat', description: error.message, variant: 'destructive' })
        }
    }

    const recordTransferEvent = async () => {
        if (!selectedTransfer || selectedTransfer.status === 'acknowledged') return
        const parsedEventAt = transferEvent.eventAt ? new Date(transferEvent.eventAt) : null
        if (!parsedEventAt || Number.isNaN(parsedEventAt.getTime())) {
            toast({ title: 'Waktu peristiwa belum valid', description: 'Isi tanggal dan jam peristiwa yang valid terlebih dahulu.', variant: 'destructive' })
            return
        }
        const action = transferEventMode === 'handover'
            ? retentionGovernanceService.recordHandover
            : retentionGovernanceService.recordAcknowledgement
        const payload = {
            eventAt: parsedEventAt.toISOString(),
            referenceNumber: transferEvent.referenceNumber,
            counterparty: transferEvent.counterparty,
            documentUri: transferEvent.documentUri,
            documentSha256: transferEvent.documentSha256,
            ...(transferEvent.notes.trim() ? { notes: transferEvent.notes.trim() } : {}),
        }
        const ok = await run(
            () => action(selectedTransfer.id, payload),
            transferEventMode === 'handover' ? 'Serah terima dicatat' : 'Penerimaan dicatat',
        )
        if (ok) {
            setSelectedTransfer(null)
            setTransferEvent(EMPTY_TRANSFER_EVENT)
        }
    }

    const requestTransferCancellation = async () => {
        if (!selectedTransfer) return
        const manifestId = selectedTransfer.id
        const ok = await run(
            () => retentionGovernanceService.requestPermanentTransferCancellation(manifestId, cancellationReason),
            'Permintaan pembatalan diajukan',
        )
        if (ok) await openTransfer(manifestId)
    }

    const reviewTransferCancellation = async (requestId) => {
        if (!selectedTransfer) return
        const manifestId = selectedTransfer.id
        const ok = await run(
            () => retentionGovernanceService.reviewPermanentTransferCancellation(
                manifestId,
                requestId,
                cancellationReview,
            ),
            cancellationReview.verdict === 'approved'
                ? 'Pembatalan disetujui dan reservasi dilepas'
                : 'Pembatalan ditolak',
        )
        if (ok) await openTransfer(manifestId)
    }

    const pendingCancellation = selectedTransfer?.cancellations?.find((request) => request.status === 'pending') || null
    const transferCanAdvance = ['draft', 'handed_over'].includes(selectedTransfer?.status)

    return (
        <>
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <CardTitle>Manifest Penyerahan Permanen</CardTitle>
                        <CardDescription>Checksum, serah terima, dan bukti penerimaan tersimpan sebagai peristiwa append-only.</CardDescription>
                    </div>
                    {canOperate && <Button onClick={openNewTransfer}><Plus className="mr-2 h-4 w-4" />Buat manifest</Button>}
                </CardHeader>
                <CardContent className="px-0 sm:px-6">
                    {transferList.loading ? (
                        <TableSkeleton rows={4} columns={5} />
                    ) : transferList.error && transfers.length === 0 ? (
                        <GagalMuatDaftar judul="Manifest penyerahan gagal dimuat" onCobaLagi={transferList.reload} />
                    ) : (
                        <Table responsive>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Nomor</TableHead>
                                    <TableHead>Tujuan</TableHead>
                                    <TableHead>Jumlah</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Tindakan</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {transfers.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                                            Belum ada manifest penyerahan permanen.
                                        </TableCell>
                                    </TableRow>
                                ) : transfers.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell data-label="Nomor" className="font-medium">{item.manifestNumber}</TableCell>
                                        <TableCell data-label="Tujuan">{item.destination}</TableCell>
                                        <TableCell data-label="Jumlah">{item.archiveCount ?? item.items?.length ?? 0}</TableCell>
                                        <TableCell data-label="Status"><Badge variant="outline">{STATUS_LABELS[item.status] || item.status}</Badge></TableCell>
                                        <TableCell data-label="Tindakan" className="text-right"><Button size="sm" variant="outline" onClick={() => openTransfer(item.id)}>Detail</Button></TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                    <PaginationControls resource={transferList} />
                </CardContent>
            </Card>

            <Dialog open={transferOpen} onOpenChange={(next) => { if (!saving) setTransferOpen(next) }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Buat manifest penyerahan</DialogTitle>
                        <DialogDescription>Hanya arsip dengan keputusan penilaian Permanen efektif dan objek digital yang sudah bersih serta lolos fixity.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-3 py-4">
                        {transferForm.supersedesManifestId && (
                            <Alert>
                                <History className="h-4 w-4" />
                                <AlertTitle>Manifest pengganti</AlertTitle>
                                <AlertDescription>
                                    Manifest baru ini menautkan riwayat pembatalan {shortId(transferForm.supersedesManifestId)}. Periksa ulang arsip, keputusan appraisal, dan bukti objek sebelum menyimpan.
                                </AlertDescription>
                            </Alert>
                        )}
                        <div className="space-y-1.5">
                            <Label htmlFor="transfer-manifest-number">Nomor manifest</Label>
                            <Input id="transfer-manifest-number" value={transferForm.manifestNumber} onChange={(e) => setTransferForm({ ...transferForm, manifestNumber: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="transfer-destination">Tujuan</Label>
                            <Input id="transfer-destination" value={transferForm.destination} onChange={(e) => setTransferForm({ ...transferForm, destination: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="transfer-description">Keterangan</Label>
                            <Textarea id="transfer-description" value={transferForm.description} onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })} />
                        </div>
                        {transferForm.items.map((item, index) => (
                            <div key={index} className="grid gap-2 rounded border p-3">
                                <ArchivePicker
                                    value={item.arsipId}
                                    onChange={(arsipId) => {
                                        const items = [...transferForm.items]
                                        items[index] = { ...item, arsipId, appraisalDecisionId: '', objectUri: '', objectSha256: '' }
                                        setTransferForm({ ...transferForm, items })
                                    }}
                                    label={`Arsip ${index + 1}`}
                                />
                                <PermanentDecisionPicker
                                    arsipId={item.arsipId}
                                    value={item.appraisalDecisionId}
                                    onChange={(appraisalDecisionId) => {
                                        const items = [...transferForm.items]
                                        items[index] = { ...item, appraisalDecisionId }
                                        setTransferForm({ ...transferForm, items })
                                    }}
                                />
                                <VerifiedAttachmentPicker
                                    archiveIds={[item.arsipId]}
                                    value={item.objectUri.startsWith('attachment:') ? item.objectUri.slice(11) : ''}
                                    label="Objek arsip digital terverifikasi"
                                    onChange={(attachment) => {
                                        const items = [...transferForm.items]
                                        items[index] = { ...item, objectUri: attachment.uri, objectSha256: attachment.sha256 }
                                        setTransferForm({ ...transferForm, items })
                                    }}
                                />
                                {item.objectSha256 && <p className="break-all font-mono text-xs text-muted-foreground">SHA-256: {item.objectSha256}</p>}
                                {transferForm.items.length > 1 && (
                                    <Button type="button" variant="ghost" onClick={() => setTransferForm({ ...transferForm, items: transferForm.items.filter((_, itemIndex) => itemIndex !== index) })}>
                                        <Trash2 className="mr-2 h-4 w-4" />Hapus baris
                                    </Button>
                                )}
                            </div>
                        ))}
                        <Button type="button" variant="outline" onClick={() => setTransferForm({ ...transferForm, items: [...transferForm.items, { arsipId: '', appraisalDecisionId: '', objectUri: '', objectSha256: '' }] })}>
                            <Plus className="mr-2 h-4 w-4" />Tambah arsip
                        </Button>
                    </div>
                    <DialogFooter sticky>
                        <Button variant="outline" disabled={saving} onClick={() => setTransferOpen(false)}>Batal</Button>
                        <Button
                            disabled={
                                saving
                                || transferForm.manifestNumber.trim().length < 3
                                || transferForm.destination.trim().length < 5
                                || transferForm.items.some((item) => !item.arsipId || !item.appraisalDecisionId || !item.objectUri || !item.objectSha256)
                            }
                            onClick={createTransfer}
                        >
                            Buat manifest
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(selectedTransfer)} onOpenChange={(open) => { if (!saving && !open) setSelectedTransfer(null) }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Manifest {selectedTransfer?.manifestNumber}</DialogTitle>
                        <DialogDescription>{selectedTransfer?.destination} · {STATUS_LABELS[selectedTransfer?.status] || selectedTransfer?.status}</DialogDescription>
                    </DialogHeader>
                    {selectedTransfer && (
                        <div className="space-y-4 py-2">
                            <div className="space-y-2">
                                <h3 className="font-semibold">Daftar arsip dan checksum ({selectedTransfer.items?.length || 0})</h3>
                                {selectedTransfer.items?.map((item) => (
                                    <div key={item.id} className="rounded border p-3 text-sm">
                                        <Link className="text-primary underline" to={`/arsip/detail/${item.arsipId}`}>Arsip {shortId(item.arsipId)}</Link>
                                        <p className="mt-1"><EvidenceLocator uri={item.objectUri} /></p>
                                        <p className="mt-1 break-all font-mono text-xs text-muted-foreground">SHA-256: {item.objectSha256}</p>
                                        <p className="mt-1 break-all font-mono text-xs text-muted-foreground">Keputusan: {item.appraisalDecisionId}</p>
                                    </div>
                                ))}
                            </div>
                            <div className="space-y-2">
                                <h3 className="font-semibold">Riwayat serah terima ({selectedTransfer.events?.length || 0})</h3>
                                {selectedTransfer.events?.length ? selectedTransfer.events.map((event) => (
                                    <div key={event.id} className="rounded border p-3 text-sm">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <Badge variant="outline">{event.eventType === 'handover' ? 'Serah terima' : 'Penerimaan'}</Badge>
                                            <span className="text-xs text-muted-foreground">{formatTimestamp(event.eventAt)}</span>
                                        </div>
                                        <p className="mt-2">{event.referenceNumber} · {event.counterparty}</p>
                                        <p className="mt-1"><EvidenceLocator uri={event.documentUri} /></p>
                                        <p className="mt-1 break-all font-mono text-xs text-muted-foreground">SHA-256: {event.documentSha256}</p>
                                    </div>
                                )) : <p className="text-sm text-muted-foreground">Belum ada peristiwa serah terima.</p>}
                            </div>
                            <div className="space-y-2">
                                <h3 className="font-semibold">Riwayat pembatalan ({selectedTransfer.cancellations?.length || 0})</h3>
                                {selectedTransfer.cancellations?.length ? selectedTransfer.cancellations.map((request) => (
                                    <div key={request.id} className="rounded border p-3 text-sm">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <Badge variant={request.status === 'approved' ? 'danger' : request.status === 'rejected' ? 'muted' : 'warning'}>
                                                {request.status === 'approved' ? 'Disetujui' : request.status === 'rejected' ? 'Ditolak' : 'Menunggu telaah'}
                                            </Badge>
                                            <span className="text-xs text-muted-foreground">{formatTimestamp(request.requestedAt)}</span>
                                        </div>
                                        <p className="mt-2 whitespace-pre-line"><b>Alasan:</b> {request.reason}</p>
                                        <p className="mt-1 break-all font-mono text-xs text-muted-foreground">Pemohon: {request.requestedBy}</p>
                                        {request.reviewNote && <p className="mt-2"><b>Catatan reviewer:</b> {request.reviewNote}</p>}
                                        {request.reviewedBy && <p className="mt-1 break-all font-mono text-xs text-muted-foreground">Reviewer: {request.reviewedBy} · {formatTimestamp(request.reviewedAt)}</p>}
                                    </div>
                                )) : <p className="text-sm text-muted-foreground">Belum ada permintaan pembatalan.</p>}
                            </div>
                            {canOperate && selectedTransfer.status === 'draft' && (
                                <div className="grid gap-3 rounded border border-amber-300 p-3">
                                    <Alert><Trash2 className="h-4 w-4" /><AlertTitle>Ajukan pembatalan manifest</AlertTitle><AlertDescription>Pembatalan hanya tersedia sebelum serah terima dan harus disetujui pejabat berbeda. Riwayat manifest tetap dipertahankan.</AlertDescription></Alert>
                                    <Textarea aria-label="Alasan pembatalan" value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} placeholder="Alasan pembatalan (minimal 20 karakter)" />
                                    <Button type="button" variant="outline" disabled={saving || cancellationReason.trim().length < 20} onClick={requestTransferCancellation}>Ajukan pembatalan</Button>
                                </div>
                            )}
                            {canOperate && pendingCancellation && (
                                <div className="grid gap-3 rounded border border-amber-300 p-3">
                                    <Alert><ShieldCheck className="h-4 w-4" /><AlertTitle>Telaah pembatalan</AlertTitle><AlertDescription>Reviewer harus berbeda dari pemohon. Persetujuan melepaskan reservasi arsip sehingga manifest pengganti dapat dibuat.</AlertDescription></Alert>
                                    {pendingCancellation.requestedBy === user?.id ? (
                                        <p className="text-sm text-muted-foreground">Anda adalah pemohon. Minta pejabat lain menelaah permintaan ini.</p>
                                    ) : (
                                        <>
                                            <Select value={cancellationReview.verdict} onValueChange={(verdict) => setCancellationReview({ ...cancellationReview, verdict })}>
                                                <SelectTrigger aria-label="Keputusan pembatalan"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="approved">Setujui pembatalan</SelectItem>
                                                    <SelectItem value="rejected">Tolak pembatalan</SelectItem>
                                                </SelectContent>
                                            </Select>
                                            <Textarea aria-label="Catatan penelaahan pembatalan" value={cancellationReview.note} onChange={(event) => setCancellationReview({ ...cancellationReview, note: event.target.value })} placeholder="Catatan penelaahan (minimal 10 karakter)" />
                                            <Button type="button" disabled={saving || cancellationReview.note.trim().length < 10} onClick={() => reviewTransferCancellation(pendingCancellation.id)}>Simpan keputusan pembatalan</Button>
                                        </>
                                    )}
                                </div>
                            )}
                            {transferCanAdvance && canOperate && (() => {
                                const handoverEvent = selectedTransfer.events?.find((event) => event.eventType === 'handover')
                                const isSelfHandoverAck = transferEventMode === 'acknowledgement'
                                    && Boolean(handoverEvent?.actorId && user?.id && handoverEvent.actorId === user.id)
                                if (isSelfHandoverAck) {
                                    return (
                                        <div className="grid gap-3 rounded border border-amber-300 p-3">
                                            <Alert><ArchiveRestore className="h-4 w-4" /><AlertTitle>Pemisahan tugas penerimaan</AlertTitle><AlertDescription>Anda adalah pencatat serah terima manifest ini. Bukti penerimaan wajib dicatat oleh pejabat lain yang berbeda.</AlertDescription></Alert>
                                        </div>
                                    )
                                }
                                return (
                                    <div className="grid gap-3 rounded border p-3">
                                        <Alert><ArchiveRestore className="h-4 w-4" /><AlertTitle>{transferEventMode === 'handover' ? 'Catat serah terima' : 'Catat bukti penerimaan'}</AlertTitle><AlertDescription>{transferEventMode === 'handover' ? 'Tahap berikutnya baru dapat dicatat setelah serah terima tersimpan.' : 'Penerimaan wajib dicatat pejabat berbeda dan akan memfinalkan arsip sebagai executed.'}</AlertDescription></Alert>
                                        <div className="space-y-1.5">
                                            <Label htmlFor="transfer-event-time">Waktu</Label>
                                            <Input id="transfer-event-time" type="datetime-local" value={transferEvent.eventAt} onChange={(e) => setTransferEvent({ ...transferEvent, eventAt: e.target.value })} />
                                        </div>
                                        <Input aria-label="Nomor referensi" placeholder="Nomor referensi" value={transferEvent.referenceNumber} onChange={(e) => setTransferEvent({ ...transferEvent, referenceNumber: e.target.value })} />
                                        <Input aria-label="Pihak penerima" placeholder="Pihak penerima" value={transferEvent.counterparty} onChange={(e) => setTransferEvent({ ...transferEvent, counterparty: e.target.value })} />
                                        <VerifiedAttachmentPicker
                                            archiveIds={selectedTransfer.items?.map((item) => item.arsipId) || []}
                                            value={transferEvent.documentAttachmentId}
                                            label={transferEventMode === 'handover' ? 'Berita acara terverifikasi' : 'Bukti penerimaan terverifikasi'}
                                            onChange={(attachment) => setTransferEvent({
                                                ...transferEvent,
                                                documentAttachmentId: attachment.attachmentId,
                                                documentUri: attachment.uri,
                                                documentSha256: attachment.sha256,
                                            })}
                                        />
                                        {transferEvent.documentSha256 && <p className="break-all font-mono text-xs text-muted-foreground">SHA-256: {transferEvent.documentSha256}</p>}
                                        <Textarea aria-label="Catatan serah terima" placeholder="Catatan" value={transferEvent.notes} onChange={(e) => setTransferEvent({ ...transferEvent, notes: e.target.value })} />
                                    </div>
                                )
                            })()}
                            {selectedTransfer.status === 'acknowledged' && <Alert><CheckCircle2 className="h-4 w-4 text-success" /><AlertTitle>Penyerahan selesai</AlertTitle><AlertDescription>Manifest, arsip, checksum, serah terima, dan bukti penerimaan telah lengkap dan bersifat append-only.</AlertDescription></Alert>}
                            {selectedTransfer.status === 'cancelled' && <Alert><Trash2 className="h-4 w-4" /><AlertTitle>Manifest dibatalkan</AlertTitle><AlertDescription>Reservasi arsip telah dilepas. Manifest dan bukti pembatalan tetap tersimpan untuk audit.</AlertDescription></Alert>}
                        </div>
                    )}
                    <DialogFooter sticky>
                        <Button variant="outline" disabled={saving} onClick={() => setSelectedTransfer(null)}>Tutup</Button>
                        {selectedTransfer?.status === 'cancelled' && canOperate && <Button variant="outline" onClick={openReplacementTransfer}><History className="mr-2 h-4 w-4" />Buat manifest pengganti</Button>}
                        {transferCanAdvance && canOperate && !(transferEventMode === 'acknowledgement' && selectedTransfer?.events?.some((event) => event.eventType === 'handover' && event.actorId && event.actorId === user?.id)) && (
                            <Button
                                disabled={saving || !transferEvent.eventAt || !transferEvent.referenceNumber.trim() || !transferEvent.counterparty.trim() || !transferEvent.documentAttachmentId || !/^[0-9a-fA-F]{64}$/.test(transferEvent.documentSha256)}
                                onClick={recordTransferEvent}
                            >
                                <ArchiveRestore className="mr-2 h-4 w-4" />Simpan peristiwa
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
