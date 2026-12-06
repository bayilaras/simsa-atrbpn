import { useCallback, useEffect, useRef, useState } from 'react'
import { archiveUploadError } from '@/lib/archive-upload'
import { Loader2, Search, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FormField } from '@/components/ui/form-field'
import { Textarea } from '@/components/ui/textarea'
import {
    Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import api from '@/services/api'
import { uploadArsipAttachment } from '@/services/arsip-attachment-upload.service'
import { arsipService } from '@/services/arsip.service'
import { MEDIA_OPTIONS } from './constants'
import { useAppConfig } from '@/context/app-config-context'
import { FileAvailabilityNotice } from '@/components/FileAvailabilityNotice'
import { FileScanStatus } from '@/components/FileScanStatus'

const MINIMUM_DPI = { paper: 300, cartographic: 400, photo: 600 }

export default function ArsipElektronikForm({ open, onOpenChange, form, setForm, onSubmit, menyimpan = false }) {
    const { capabilities } = useAppConfig()
    const [pickerOpen, setPickerOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [archives, setArchives] = useState([])
    const [selectedArchive, setSelectedArchive] = useState(null)
    const [attachments, setAttachments] = useState([])
    const [loadedArsipId, setLoadedArsipId] = useState('')
    const [loadingArchives, setLoadingArchives] = useState(false)
    const [loadingAttachments, setLoadingAttachments] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [error, setError] = useState('')
    const [prevSessionKey, setPrevSessionKey] = useState(`${open}:${form.arsipId || ''}`)
    const sessionKey = `${open}:${form.arsipId || ''}`
    if (prevSessionKey !== sessionKey) {
        setPrevSessionKey(sessionKey)
        if (!open || !form.arsipId) {
            setSelectedArchive(null)
            setAttachments([])
            setLoadedArsipId('')
            setLoadingAttachments(false)
            setError('')
        } else {
            setAttachments([])
            setLoadedArsipId('')
        }
    }
    const attachmentRequest = useRef(null)
    // Hanya jawaban pencarian terbaru yang boleh mengisi daftar pilihan.
    const urutanCari = useRef(0)

    const cancelAttachmentRequest = useCallback(() => {
        attachmentRequest.current?.controller.abort()
        attachmentRequest.current = null
    }, [])

    useEffect(() => {
        if (!pickerOpen) return
        const urutan = ++urutanCari.current
        const terbaru = () => urutan === urutanCari.current
        const timer = window.setTimeout(async () => {
            setLoadingArchives(true)
            try {
                const result = await arsipService.search({ q: search, limit: 10 })
                if (terbaru()) setArchives(result.data || [])
            } catch (requestError) {
                if (terbaru()) setError(requestError.message || 'Gagal mencari arsip')
            } finally {
                if (terbaru()) setLoadingArchives(false)
            }
        }, 250)
        return () => {
            window.clearTimeout(timer)
            // Pencarian yang masih berjalan menjadi usang begitu kata kunci
            // berubah atau pemilih ditutup.
            urutanCari.current += 1
        }
    }, [pickerOpen, search])

    const loadAttachments = useCallback(async (arsipId) => {
        cancelAttachmentRequest()
        const request = { controller: new AbortController() }
        attachmentRequest.current = request
        const current = () => attachmentRequest.current === request && !request.controller.signal.aborted
        setLoadingAttachments(true)
        setError('')
        try {
            const result = await api.get(`/api/upload/arsip/${encodeURIComponent(arsipId)}`, {}, { signal: request.controller.signal })
            if (!current()) return
            setAttachments(result.data || [])
            setLoadedArsipId(arsipId)
        } catch (requestError) {
            if (!current()) return
            setError(requestError.message || 'Gagal memuat lampiran arsip')
        } finally {
            if (current()) {
                attachmentRequest.current = null
                setLoadingAttachments(false)
            }
        }
    }, [cancelAttachmentRequest])

    useEffect(() => {
        if (open && form.arsipId) {
            async function runLoad() {
                await loadAttachments(form.arsipId)
            }
            void runLoad()
        }
        // Each archive/dialog lifetime owns its requests, including later status
        // refreshes. Late results must never populate the next archive's picker.
        return cancelAttachmentRequest
    }, [open, form.arsipId, loadAttachments, cancelAttachmentRequest])

    const chooseArchive = (archive) => {
        setSelectedArchive(archive)
        setForm(current => ({ ...current, arsipId: archive.id, fileAttachmentId: '' }))
        setPickerOpen(false)
        setError('')
    }

    const uploadControlledAttachment = async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file || !form.arsipId || uploading || !capabilities.fileUploads) return
        const validationError = archiveUploadError(file)
        if (validationError) { setError(validationError); return }

        setUploading(true)
        setError('')
        try {
            const arsipId = form.arsipId
            const result = await uploadArsipAttachment(arsipId, file)
            const attachment = result.data
            cancelAttachmentRequest()
            setLoadingAttachments(false)
            setLoadedArsipId(arsipId)
            setAttachments(current => [attachment, ...current.filter(item => item.id !== attachment.id)])
            setForm(current => current.arsipId === arsipId ? { ...current, fileAttachmentId: attachment.id } : current)
        } catch (requestError) {
            setError(requestError.message || 'Unggah lampiran gagal')
        } finally {
            setUploading(false)
        }
    }

    const minimumDpi = MINIMUM_DPI[form.scanCategory] || 300
    const visibleAttachments = loadedArsipId === form.arsipId ? attachments : []
    const selectedAttachment = visibleAttachments.find(item => item.id === form.fileAttachmentId)

    return (
        <>
            <Dialog open={open} onOpenChange={value => { if (!uploading && !menyimpan) onOpenChange(value) }}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Registrasi Arsip Elektronik Terkendali</DialogTitle>
                        <DialogDescription className="sr-only">
                            Formulir registrasi bitstream terkendali dan metadata digitalisasi arsip elektronik.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <p className="text-sm font-medium leading-none">Arsip induk *</p>
                            <div className="flex items-stretch gap-2">
                                <div className="min-w-0 flex-1 rounded-md border bg-muted/20 p-3 text-sm">
                                    {selectedArchive ? (
                                        <>
                                            <p className="font-medium">{selectedArchive.nomorBerkas || selectedArchive.id}</p>
                                            <p className="truncate text-muted-foreground">{selectedArchive.uraianBerkas || '-'}</p>
                                        </>
                                    ) : (
                                        <p className="text-muted-foreground">Belum ada arsip dipilih</p>
                                    )}
                                </div>
                                <Button type="button" variant="outline" className="h-auto shrink-0" disabled={uploading || menyimpan} onClick={() => setPickerOpen(true)}>
                                    <Search className="mr-2 h-4 w-4" aria-hidden="true" /> Cari
                                </Button>
                            </div>
                        </div>

                        {form.arsipId && (
                            <div className="space-y-2 rounded-lg border p-3">
                                <Label htmlFor="arsip-elektronik-lampiran">Bitstream/lampiran terkendali *</Label>
                                <FileAvailabilityNotice />
                                <Select
                                    value={form.fileAttachmentId || ''}
                                    onValueChange={(value) => setForm(current => ({ ...current, fileAttachmentId: value }))}
                                >
                                    <SelectTrigger id="arsip-elektronik-lampiran">
                                        <SelectValue placeholder={loadingAttachments ? 'Memuat lampiran...' : 'Pilih lampiran'} />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {visibleAttachments.map(attachment => (
                                            <SelectItem key={attachment.id} value={attachment.id}>
                                                {attachment.fileName || attachment.id} ({attachment.sha256?.slice(0, 10) || 'hash belum ada'}…)
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                {selectedAttachment && <FileScanStatus
                                    key={selectedAttachment.id}
                                    entityType="arsip"
                                    entityId={form.arsipId}
                                    status={selectedAttachment.malwareScanStatus}
                                    onRefresh={() => loadAttachments(form.arsipId)}
                                />}
                                <div className="flex min-w-0 items-center gap-2">
                                    <Input
                                        type="file"
                                        aria-label="Unggah lampiran arsip PDF"
                                        accept=".pdf,application/pdf"
                                        disabled={uploading || !capabilities.fileUploads}
                                        onChange={uploadControlledAttachment}
                                    />
                                    {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    PDF maksimal 10 MB. Dokumen diperiksa otomatis sebelum dapat dibuka atau diunduh.
                                </p>
                            </div>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2">
                            <FormField label="Sumber rekod *" className="min-w-0">
                                {({ id }) => (
                                    <Select value={form.sourceType} onValueChange={(value) => setForm(current => ({ ...current, sourceType: value }))}>
                                        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="digitized">Hasil alih media/pemindaian</SelectItem>
                                            <SelectItem value="born_digital">Tercipta secara digital</SelectItem>
                                            <SelectItem value="received">Diterima secara digital</SelectItem>
                                        </SelectContent>
                                    </Select>
                                )}
                            </FormField>
                            <FormField label="Jumlah halaman" className="min-w-0">
                                {({ id }) => (
                                    <Input id={id} type="number" min="1" value={form.jumlahHalaman}
                                        onChange={(event) => setForm(current => ({ ...current, jumlahHalaman: event.target.value }))} />
                                )}
                            </FormField>
                        </div>

                        {form.sourceType === 'digitized' && (
                            <div className="grid items-start gap-3 rounded-lg border p-3 sm:grid-cols-3">
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="arsip-elektronik-kategori-pindai">Kategori pindai</Label>
                                    <Select value={form.scanCategory} onValueChange={(value) => setForm(current => ({
                                        ...current,
                                        scanCategory: value,
                                        resolusiDPI: String(MINIMUM_DPI[value] || 300),
                                    }))}>
                                        <SelectTrigger id="arsip-elektronik-kategori-pindai"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="paper">Kertas (≥300 DPI)</SelectItem>
                                            <SelectItem value="cartographic">Kartografi (≥400 DPI)</SelectItem>
                                            <SelectItem value="photo">Foto (≥600 DPI)</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="arsip-elektronik-resolusi">Resolusi (DPI)</Label>
                                    <Input id="arsip-elektronik-resolusi" type="number" min={minimumDpi} max="2400" value={form.resolusiDPI}
                                        aria-describedby="arsip-elektronik-resolusi-bantuan"
                                        onChange={(event) => setForm(current => ({ ...current, resolusiDPI: event.target.value }))} />
                                    <p id="arsip-elektronik-resolusi-bantuan" className="text-xs text-muted-foreground">Minimal {minimumDpi} DPI</p>
                                </div>
                                <div className="min-w-0 space-y-1.5">
                                    <Label htmlFor="arsip-elektronik-kedalaman-warna">Kedalaman warna (bit)</Label>
                                    <Input id="arsip-elektronik-kedalaman-warna" type="number" min="24" max="64" value={form.colorDepth}
                                        aria-describedby="arsip-elektronik-kedalaman-warna-bantuan"
                                        onChange={(event) => setForm(current => ({ ...current, colorDepth: event.target.value }))} />
                                    <p id="arsip-elektronik-kedalaman-warna-bantuan" className="text-xs text-muted-foreground">Minimal 24-bit</p>
                                </div>
                            </div>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2">
                            <FormField label="Media asal" className="min-w-0">
                                {({ id }) => (
                                    <Select value={form.mediaAsal} onValueChange={(value) => setForm(current => ({ ...current, mediaAsal: value }))}>
                                        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            {MEDIA_OPTIONS.map(media => <SelectItem key={media} value={media}>{media}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                )}
                            </FormField>
                            <FormField label="Tanggal digitalisasi" className="min-w-0">
                                {({ id }) => (
                                    <Input id={id} type="date" value={form.tanggalDigitalisasi}
                                        onChange={(event) => setForm(current => ({ ...current, tanggalDigitalisasi: event.target.value }))} />
                                )}
                            </FormField>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                            <FormField label="Alat digitalisasi" className="min-w-0">
                                {({ id }) => (
                                    <Input id={id} value={form.alatDigitalisasi} placeholder="Merek/tipe scanner"
                                        onChange={(event) => setForm(current => ({ ...current, alatDigitalisasi: event.target.value }))} />
                                )}
                            </FormField>
                            <FormField label="Perangkat lunak" className="min-w-0">
                                {({ id }) => (
                                    <Input id={id} value={form.softwareDigitalisasi} placeholder="Nama dan versi"
                                        onChange={(event) => setForm(current => ({ ...current, softwareDigitalisasi: event.target.value }))} />
                                )}
                            </FormField>
                        </div>

                        <FormField label="Catatan proses/konversi">
                            {({ id }) => (
                                <Textarea id={id} value={form.catatanKonversi} placeholder="Provenans, QC, atau perubahan format"
                                    onChange={(event) => setForm(current => ({ ...current, catatanKonversi: event.target.value }))} />
                            )}
                        </FormField>

                        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
                    </div>
                    <DialogFooter sticky>
                        <Button variant="outline" disabled={uploading || menyimpan} onClick={() => onOpenChange(false)}>Batal</Button>
                        <Button onClick={onSubmit} disabled={!form.fileAttachmentId || uploading || menyimpan}>
                            {menyimpan
                                ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                                : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}
                            {menyimpan ? 'Menyimpan…' : 'Registrasikan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Pilih Arsip Induk</DialogTitle>
                        <DialogDescription className="sr-only">
                            Cari dan pilih arsip induk yang akan diregistrasikan berkas elektroniknya.
                        </DialogDescription>
                    </DialogHeader>
                    <Input aria-label="Cari arsip induk" value={search} onChange={(event) => setSearch(event.target.value)}
                        placeholder="Cari nomor berkas atau uraian..." />
                    <div className="max-h-[min(360px,50dvh)] overflow-y-auto rounded-md border">
                        {loadingArchives ? (
                            <div role="status" className="flex items-center justify-center gap-2 p-8 text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat arsip
                            </div>
                        ) : archives.length === 0 ? (
                            <p className="p-8 text-center text-muted-foreground">Arsip tidak ditemukan</p>
                        ) : archives.map(archive => (
                            <button key={archive.id} type="button" onClick={() => chooseArchive(archive)}
                                className="block w-full border-b p-3 text-left transition-colors last:border-0 hover:bg-muted">
                                <p className="font-medium">{archive.nomorBerkas || archive.id}</p>
                                <p className="text-sm text-muted-foreground">{archive.uraianBerkas || '-'}</p>
                                <p className="mt-1 text-xs text-muted-foreground">{archive.kodeKlasifikasi || '-'} · {archive.tahun || '-'}</p>
                            </button>
                        ))}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    )
}
