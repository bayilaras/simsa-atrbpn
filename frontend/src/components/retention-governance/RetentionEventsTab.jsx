import { useState } from 'react'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import { Link } from 'react-router-dom'
import { FileCheck2, History, Loader2, Plus } from 'lucide-react'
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
} from './RetentionGovernancePickers'
import {
    EMPTY_EVENT,
    formatTimestamp,
    listFrom,
    shortId,
} from './retention-governance-helpers'

export function RetentionEventsTab({
    user,
    canOperate,
    eventStatus,
    onStatusChange,
    eventList,
}) {
    const { toast } = useToast()
    const [saving, jalankanSimpan] = useKunciSimpan()
    const [eventOpen, setEventOpen] = useState(false)
    const [eventForm, setEventForm] = useState(EMPTY_EVENT)
    const [verifyEvent, setVerifyEvent] = useState(null)
    const [verification, setVerification] = useState({ verdict: 'verified', note: '' })
    const [eventHistoryArchive, setEventHistoryArchive] = useState(null)
    const [eventHistoryRows, setEventHistoryRows] = useState([])
    const [eventHistoryCurrent, setEventHistoryCurrent] = useState(null)
    const [eventHistoryLoading, setEventHistoryLoading] = useState(false)
    const [eventHistoryError, setEventHistoryError] = useState('')

    const events = eventList.rows

    const run = async (operation, successMessage) => {
        const hasil = await jalankanSimpan(async () => {
            try {
                await operation()
                toast({ title: successMessage, description: 'Perubahan dan aktornya telah dicatat pada jejak audit.' })
                eventList.reload()
                return true
            } catch (error) {
                toast({ title: 'Tindakan belum berhasil', description: error.message, variant: 'destructive' })
                return false
            }
        })
        return Boolean(hasil)
    }

    const createEvent = async () => {
        const ok = await run(() => retentionGovernanceService.createRetentionEvent(eventForm), 'Peristiwa retensi dicatat')
        if (ok) {
            setEventOpen(false)
            setEventForm(EMPTY_EVENT)
        }
    }

    const openEventCorrection = (entry) => {
        const event = entry?.event || entry
        setEventForm({
            arsipId: event.arsipId,
            eventType: event.eventType,
            eventDate: event.eventDate,
            label: event.label,
            evidenceUri: event.evidenceUri,
            evidenceSha256: event.evidenceSha256,
            correctsEventId: event.id,
            correctionReason: '',
        })
        setEventOpen(true)
    }

    const openEventHistory = async (entry) => {
        const event = entry?.event || entry
        setEventHistoryArchive({
            id: event.arsipId,
            label: event.nomorBerkas || shortId(event.arsipId),
        })
        setEventHistoryRows([])
        setEventHistoryCurrent(null)
        setEventHistoryError('')
        setEventHistoryLoading(true)
        try {
            const response = await retentionGovernanceService.listArchiveRetentionEvents(event.arsipId)
            setEventHistoryRows(listFrom(response))
            setEventHistoryCurrent(response.currentVerified || null)
        } catch (error) {
            setEventHistoryError(error.message || 'Riwayat revisi tidak dapat dimuat.')
        } finally {
            setEventHistoryLoading(false)
        }
    }

    const verifySelectedEvent = async () => {
        const event = verifyEvent?.event || verifyEvent
        const ok = await run(
            () => retentionGovernanceService.verifyRetentionEvent(event.id, verification),
            verification.verdict === 'verified' ? 'Bukti pemicu diverifikasi' : 'Bukti pemicu ditolak',
        )
        if (ok) {
            setVerifyEvent(null)
            setVerification({ verdict: 'verified', note: '' })
        }
    }

    return (
        <>
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <CardTitle>Verifikasi Peristiwa Retensi</CardTitle>
                        <CardDescription>Retensi baru dihitung setelah bukti peristiwa disahkan reviewer berbeda.</CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Select value={eventStatus} onValueChange={onStatusChange}>
                            <SelectTrigger aria-label="Saring status peristiwa" className="w-40"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="pending">Menunggu</SelectItem>
                                <SelectItem value="verified">Terverifikasi</SelectItem>
                                <SelectItem value="rejected">Ditolak</SelectItem>
                            </SelectContent>
                        </Select>
                        {canOperate && (
                            <Button onClick={() => { setEventForm(EMPTY_EVENT); setEventOpen(true) }}>
                                <Plus className="mr-2 h-4 w-4" />Catat peristiwa
                            </Button>
                        )}
                    </div>
                </CardHeader>
                <CardContent className="px-0 sm:px-6">
                    {eventList.loading ? (
                        <TableSkeleton rows={4} columns={5} />
                    ) : eventList.error && events.length === 0 ? (
                        <GagalMuatDaftar judul="Daftar peristiwa retensi gagal dimuat" onCobaLagi={eventList.reload} />
                    ) : (
                        <Table responsive>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Arsip</TableHead>
                                    <TableHead>Peristiwa</TableHead>
                                    <TableHead>Tanggal</TableHead>
                                    <TableHead>Revisi</TableHead>
                                    <TableHead className="text-right">Tindakan</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {events.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                                            Belum ada peristiwa retensi pada penyaring ini.
                                        </TableCell>
                                    </TableRow>
                                ) : events.map((entry) => {
                                    const event = entry.event || entry
                                    const selfReview = event.actorId === user?.id
                                    return (
                                        <TableRow key={event.id}>
                                            <TableCell data-label="Arsip">
                                                <Link className="font-mono text-xs text-primary hover:underline" to={`/arsip/detail/${event.arsipId}`}>
                                                    {event.nomorBerkas || shortId(event.arsipId)}
                                                </Link>
                                            </TableCell>
                                            <TableCell data-label="Peristiwa">
                                                {event.label || event.eventType}
                                                {event.verdict && <Badge variant="outline" className="ml-2">{event.verdict === 'verified' ? 'Sah' : 'Ditolak'}</Badge>}
                                            </TableCell>
                                            <TableCell data-label="Tanggal">{event.eventDate}</TableCell>
                                            <TableCell data-label="Revisi">{event.revision}</TableCell>
                                            <TableCell data-label="Tindakan" className="text-right">
                                                <div className="flex flex-wrap justify-end gap-2">
                                                    <Button size="sm" variant="ghost" onClick={() => openEventHistory(entry)}><History className="mr-1 h-4 w-4" />Riwayat</Button>
                                                    {canOperate && <Button size="sm" variant="outline" onClick={() => openEventCorrection(entry)}>Koreksi</Button>}
                                                    {canOperate && !event.verdict && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={selfReview}
                                                            title={selfReview ? 'Pencatat harus diverifikasi petugas lain' : 'Periksa bukti'}
                                                            onClick={() => setVerifyEvent(entry)}
                                                        >
                                                            Verifikasi
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    )
                                })}
                            </TableBody>
                        </Table>
                    )}
                    <PaginationControls resource={eventList} />
                </CardContent>
            </Card>

            <Dialog open={eventOpen} onOpenChange={(open) => { if (!saving) { setEventOpen(open); if (!open) setEventForm(EMPTY_EVENT) } }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{eventForm.correctsEventId ? 'Koreksi peristiwa retensi' : 'Catat peristiwa retensi'}</DialogTitle>
                        <DialogDescription>Peristiwa belum memulai perhitungan sebelum diverifikasi petugas berbeda. Revisi lama tetap disimpan sebagai bukti.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-3 py-4">
                        <ArchivePicker value={eventForm.arsipId} onChange={(arsipId) => setEventForm({ ...eventForm, arsipId })} label="Berkas arsip" />
                        <div className="space-y-1.5">
                            <Label htmlFor="retention-event-type">Jenis</Label>
                            <Select value={eventForm.eventType} onValueChange={(value) => setEventForm({ ...eventForm, eventType: value })}>
                                <SelectTrigger id="retention-event-type"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="kegiatan_selesai">Kegiatan selesai</SelectItem>
                                    <SelectItem value="berkas_ditutup">Berkas ditutup</SelectItem>
                                    <SelectItem value="serah_terima">Serah terima</SelectItem>
                                    <SelectItem value="penetapan">Penetapan</SelectItem>
                                    <SelectItem value="lainnya">Lainnya</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="retention-event-date">Tanggal</Label>
                            <Input id="retention-event-date" type="date" value={eventForm.eventDate} onChange={(e) => setEventForm({ ...eventForm, eventDate: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="retention-event-label">Label</Label>
                            <Input id="retention-event-label" value={eventForm.label} onChange={(e) => setEventForm({ ...eventForm, label: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="retention-event-evidence-uri">Lokator bukti</Label>
                            <Input id="retention-event-evidence-uri" value={eventForm.evidenceUri} onChange={(e) => setEventForm({ ...eventForm, evidenceUri: e.target.value })} placeholder="https://, urn:, atau attachment:" />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="retention-event-sha256">SHA-256</Label>
                            <Input id="retention-event-sha256" className="font-mono text-xs" value={eventForm.evidenceSha256} onChange={(e) => setEventForm({ ...eventForm, evidenceSha256: e.target.value })} />
                        </div>
                        {eventForm.correctsEventId && (
                            <div className="space-y-1.5">
                                <Label htmlFor="retention-event-correction-reason">Alasan koreksi</Label>
                                <Textarea id="retention-event-correction-reason" minLength={10} value={eventForm.correctionReason || ''} onChange={(e) => setEventForm({ ...eventForm, correctionReason: e.target.value })} placeholder="Jelaskan kesalahan pada revisi sebelumnya." />
                            </div>
                        )}
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={saving} onClick={() => setEventOpen(false)}>Batal</Button>
                        <Button disabled={saving || Boolean(eventForm.correctsEventId && (eventForm.correctionReason || '').trim().length < 10)} onClick={createEvent}>
                            {eventForm.correctsEventId ? 'Simpan koreksi' : 'Simpan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(verifyEvent)} onOpenChange={(open) => { if (!saving && !open) setVerifyEvent(null) }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Verifikasi bukti pemicu</DialogTitle>
                        <DialogDescription>Periksa dokumen dan checksum sebelum memberi keputusan.</DialogDescription>
                    </DialogHeader>
                    {verifyEvent && (() => {
                        const event = verifyEvent.event || verifyEvent
                        return (
                            <div className="space-y-3 rounded border p-3 text-sm">
                                <p><b>{event.label}</b> · {event.eventDate} · revisi {event.revision}</p>
                                <p><EvidenceLocator uri={event.evidenceUri} /></p>
                                <p className="break-all font-mono text-xs text-muted-foreground">SHA-256: {event.evidenceSha256}</p>
                                <p className="text-xs break-all text-muted-foreground">Pencatat: {event.actorId}</p>
                                {event.correctionReason && <p><b>Alasan koreksi:</b> {event.correctionReason}</p>}
                            </div>
                        )
                    })()}
                    <div className="grid gap-3 py-4">
                        <Select value={verification.verdict} onValueChange={(value) => setVerification({ ...verification, verdict: value })}>
                            <SelectTrigger aria-label="Keputusan verifikasi"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="verified">Bukti sah</SelectItem>
                                <SelectItem value="rejected">Tolak bukti</SelectItem>
                            </SelectContent>
                        </Select>
                        <Textarea aria-label="Catatan verifikasi" minLength={10} placeholder="Catatan verifikasi (minimal 10 karakter)" value={verification.note} onChange={(e) => setVerification({ ...verification, note: e.target.value })} />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={saving} onClick={() => setVerifyEvent(null)}>Batal</Button>
                        <Button disabled={saving || verification.note.trim().length < 10 || (verifyEvent?.event || verifyEvent)?.actorId === user?.id} onClick={verifySelectedEvent}>
                            <FileCheck2 className="mr-2 h-4 w-4" aria-hidden="true" />Simpan verifikasi
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(eventHistoryArchive)} onOpenChange={(open) => !open && setEventHistoryArchive(null)}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>Riwayat tanggal mulai hitung retensi · {eventHistoryArchive?.label}</DialogTitle>
                        <DialogDescription>Semua revisi dipertahankan bersama bukti, checksum, pencatat, dan hasil verifikasinya.</DialogDescription>
                    </DialogHeader>
                    {eventHistoryLoading ? (
                        <div role="status" className="flex min-h-40 items-center justify-center">
                            <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
                            <span className="sr-only">Memuat riwayat peristiwa retensi…</span>
                        </div>
                    ) : eventHistoryError ? (
                        <Alert variant="destructive"><AlertTitle>Riwayat tidak dapat dimuat</AlertTitle><AlertDescription>{eventHistoryError}</AlertDescription></Alert>
                    ) : eventHistoryRows.length === 0 ? (
                        <p className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">Belum ada peristiwa retensi untuk arsip ini.</p>
                    ) : (
                        <div className="space-y-3">
                            {eventHistoryRows.map((entry) => {
                                const event = entry.event || entry
                                const eventVerification = entry.verification || null
                                const currentEventId = eventHistoryCurrent?.event?.id || eventHistoryCurrent?.id
                                const isCurrent = event.id === currentEventId
                                return (
                                    <div key={event.id} className={`rounded border p-4 text-sm ${isCurrent ? 'border-success/50 bg-success/5' : ''}`}>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Badge variant="outline">Revisi {event.revision}</Badge>
                                                <span className="font-semibold">{event.label || event.eventType}</span>
                                                {isCurrent && <Badge variant="success">Pemicu aktif</Badge>}
                                            </div>
                                            <Badge variant={eventVerification?.verdict === 'verified' ? 'success' : eventVerification?.verdict === 'rejected' ? 'danger' : 'muted'}>
                                                {eventVerification?.verdict === 'verified' ? 'Bukti sah' : eventVerification?.verdict === 'rejected' ? 'Bukti ditolak' : 'Menunggu verifikasi'}
                                            </Badge>
                                        </div>
                                        <div className="mt-3 grid gap-1 sm:grid-cols-2">
                                            <p><b>Tanggal peristiwa:</b> {event.eventDate}</p>
                                            <p><b>Dicatat:</b> {formatTimestamp(event.createdAt)}</p>
                                            <p className="sm:col-span-2"><b>Pencatat:</b> <span className="font-mono text-xs break-all">{event.actorId}</span></p>
                                        </div>
                                        <div className="mt-3 rounded bg-muted p-3">
                                            <p><EvidenceLocator uri={event.evidenceUri} /></p>
                                            <p className="mt-2 break-all font-mono text-xs text-muted-foreground">SHA-256 bukti: {event.evidenceSha256}</p>
                                        </div>
                                        {event.correctsEventId && <p className="mt-3 text-xs text-muted-foreground">Mengoreksi peristiwa {event.correctsEventId}</p>}
                                        {event.correctionReason && <p className="mt-1"><b>Alasan koreksi:</b> {event.correctionReason}</p>}
                                        {eventVerification && (
                                            <div className="mt-3 border-t pt-3">
                                                <p><b>Catatan verifikasi:</b> {eventVerification.note}</p>
                                                <p className="mt-1 text-xs text-muted-foreground">Verifier: {eventVerification.verifierId} · {formatTimestamp(eventVerification.verifiedAt)}</p>
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                    <DialogFooter sticky><Button variant="outline" onClick={() => setEventHistoryArchive(null)}>Tutup</Button></DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
