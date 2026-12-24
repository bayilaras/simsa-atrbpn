import { Link } from 'react-router-dom'
import {
    ArrowLeft, Send, Edit, Archive, Clock,
    CheckCircle, AlertCircle, Loader2, Eye, MoreHorizontal,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TindakLanjutMenu } from '@/components/surat/TindakLanjutMenu'
import { CatatanArsipAlur } from '@/components/surat/TahapAlurSurat'

export function SuratKeluarHeroHeader({
    surat,
    approvalStatusLabel,
    isAdmin,
    canEdit,
    canArchive,
    onBack,
    onEdit,
    onTautkan,
    onArchive,
}) {
    return (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 p-6 md:p-8 text-white shadow-xl">
            {/* Background Pattern */}
            <div className="absolute inset-0 opacity-10">
                <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full blur-3xl transform translate-x-1/2 -translate-y-1/2" />
                <div className="absolute bottom-0 left-0 w-48 h-48 bg-white rounded-full blur-3xl transform -translate-x-1/2 translate-y-1/2" />
            </div>

            <div className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="flex items-start gap-4 min-w-0">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="text-white/80 hover:text-white hover:bg-white/10 shrink-0"
                        aria-label="Kembali ke halaman sebelumnya"
                        title="Kembali ke halaman sebelumnya"
                        onClick={onBack}
                    >
                        <ArrowLeft aria-hidden="true" className="h-5 w-5" />
                    </Button>
                    <div className="flex items-center gap-4 min-w-0">
                        <div className="bg-white/20 p-3 rounded-xl backdrop-blur-sm shrink-0 hidden sm:flex">
                            <Send className="h-8 w-8" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                                <h1 className="text-xl md:text-2xl font-bold">Detail Surat Keluar</h1>
                                <Badge className="border-0 bg-white/20 text-white hover:bg-white/20">
                                    {approvalStatusLabel}
                                </Badge>
                            </div>
                            <p className="font-mono text-white/90 text-sm md:text-base truncate">{surat.nomorSurat}</p>
                        </div>
                    </div>
                </div>

                {/* Desktop Actions */}
                {(isAdmin || (surat.aksiDiizinkan || []).length > 0) && (
                    <div className="hidden md:flex flex-wrap gap-2 shrink-0">
                        {canEdit && (
                            <Button
                                variant="secondary"
                                className="bg-white/20 hover:bg-white/30 text-white border-0 backdrop-blur-sm"
                                onClick={onEdit}
                            >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit
                            </Button>
                        )}
                        <TindakLanjutMenu
                            jenis="surat_keluar"
                            surat={surat}
                            aksiDiizinkan={surat.aksiDiizinkan || []}
                            onTautkan={onTautkan}
                            variant="secondary"
                            className="bg-white/20 hover:bg-white/30 text-white border-0 backdrop-blur-sm"
                        />
                        {canArchive && (
                            <Button
                                className="bg-white text-blue-700 hover:bg-white/90"
                                onClick={onArchive}
                            >
                                <Archive className="mr-2 h-4 w-4" />
                                Arsipkan
                            </Button>
                        )}
                    </div>
                )}

                {/* Mobile Actions */}
                {(isAdmin && (canEdit || canArchive) || (surat.aksiDiizinkan || []).length > 0) && (
                    <div className="md:hidden flex flex-wrap gap-2">
                        {canEdit && (
                            <Button
                                variant="secondary"
                                size="sm"
                                className="bg-white/20 hover:bg-white/30 text-white border-0 flex-1"
                                onClick={onEdit}
                            >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit
                            </Button>
                        )}
                        <TindakLanjutMenu
                            jenis="surat_keluar"
                            surat={surat}
                            aksiDiizinkan={surat.aksiDiizinkan || []}
                            onTautkan={onTautkan}
                            variant="secondary"
                            className="bg-white/20 hover:bg-white/30 text-white border-0"
                        />
                        {canArchive && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        variant="secondary"
                                        size="icon"
                                        className="bg-white/20 hover:bg-white/30 text-white border-0"
                                        aria-label="Aksi lain"
                                    >
                                        <MoreHorizontal className="h-4 w-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={onArchive}>
                                        <Archive className="mr-2 h-4 w-4" />
                                        Arsipkan
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}

export function SuratKeluarSidebar({
    surat,
    aksesMelalui,
    namaUnit,
    approvalStatus,
    approvalStatusLabel,
    isAdmin,
    canEdit,
    canArchive,
    canSubmitApproval,
    namaPembuatDigantikan,
    approvers,
    isCurrentApprover,
    approvalHistory,
    formatDate,
    formatRelativeTime,
    onOpenApproval,
    onEdit,
    onArchive,
}) {
    return (
        <div className="min-w-0 space-y-6">
            {/* Status Card */}
            <Card className="shadow-sm overflow-hidden">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Status</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                    {/* Approval Status */}
                    <div className={`flex items-center gap-3 p-3 rounded-xl transition-colors ${approvalStatus === 'approved'
                        ? 'bg-green-50 dark:bg-green-950/30 border border-green-100 dark:border-green-900/50'
                        : approvalStatus === 'rejected'
                            ? 'bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50'
                            : 'bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50'
                        }`}>
                        <div className={`p-2 rounded-full ${approvalStatus === 'approved'
                            ? 'bg-green-100 dark:bg-green-900/50'
                            : approvalStatus === 'rejected'
                                ? 'bg-red-100 dark:bg-red-900/50'
                                : 'bg-amber-100 dark:bg-amber-900/50'
                            }`}>
                            {approvalStatus === 'approved' ? (
                                <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />
                            ) : approvalStatus === 'rejected' ? (
                                <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
                            ) : (
                                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                            )}
                        </div>
                        <div>
                            <p className={`font-medium text-sm ${approvalStatus === 'approved'
                                ? 'text-green-700 dark:text-green-300'
                                : approvalStatus === 'rejected'
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-amber-700 dark:text-amber-300'
                                }`}>
                                {approvalStatusLabel}
                            </p>
                            <p className="text-xs text-muted-foreground">Status persetujuan surat</p>
                        </div>
                    </div>

                    {/* Archive Status */}
                    <div className={`flex items-center gap-3 p-3 rounded-xl transition-colors ${surat.isArchived
                        ? 'bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50'
                        : 'bg-muted/50 border border-border'
                        }`}>
                        <div className={`p-2 rounded-full ${surat.isArchived
                            ? 'bg-blue-100 dark:bg-blue-900/50'
                            : 'bg-muted'
                            }`}>
                            <Archive className={`h-4 w-4 ${surat.isArchived
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-muted-foreground'
                                }`} />
                        </div>
                        <div>
                            <p className={`font-medium text-sm ${surat.isArchived
                                ? 'text-blue-700 dark:text-blue-300'
                                : 'text-muted-foreground'
                                }`}>
                                {surat.isArchived ? 'Sudah Diarsipkan' : 'Belum Diarsipkan'}
                            </p>
                            <p className="text-xs text-muted-foreground">Status arsip</p>
                        </div>
                    </div>

                    {surat.isArchived && surat.arsipId && aksesMelalui === 'owner' && (
                        <Button variant="outline" className="w-full" size="sm" asChild>
                            <Link to={`/arsip/detail/${encodeURIComponent(surat.arsipId)}`}>
                                <Eye className="mr-2 h-4 w-4" />
                                Lihat di Arsip
                            </Link>
                        </Button>
                    )}
                </CardContent>
            </Card>

            {/* Metadata Card */}
            <Card className="shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Metadata</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm pt-0">
                    <div className="flex justify-between items-start">
                        <span className="text-muted-foreground">Dibuat pada</span>
                        <div className="text-right">
                            <span className="block">{formatDate(surat.createdAt)}</span>
                            <span className="text-xs text-muted-foreground">{formatRelativeTime(surat.createdAt)}</span>
                        </div>
                    </div>
                    <Separator />
                    <div className="flex justify-between items-start">
                        <span className="text-muted-foreground">Diubah pada</span>
                        <div className="text-right">
                            <span className="block">{formatDate(surat.updatedAt)}</span>
                            <span className="text-xs text-muted-foreground">{formatRelativeTime(surat.updatedAt)}</span>
                        </div>
                    </div>
                    {namaUnit && (
                        <>
                            <Separator />
                            <div className="flex justify-between gap-3">
                                <span className="shrink-0 text-muted-foreground">Unit Kerja</span>
                                <span className="min-w-0 text-right font-medium break-words">{namaUnit}</span>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>

            {/* Approval Workflow */}
            {isAdmin && (
                <Card className="shadow-sm">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">Alur Persetujuan</CardTitle>
                        <CardDescription>
                            Persetujuan internal ini tidak menggunakan tanda tangan elektronik BSrE/PSrE.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 pt-0">
                        {canSubmitApproval && (
                            <Button
                                className="w-full"
                                disabled={approvers.length === 0}
                                onClick={() => onOpenApproval('submit')}
                            >
                                <Send className="mr-2 h-4 w-4" />
                                Ajukan Persetujuan
                            </Button>
                        )}
                        {namaPembuatDigantikan && (
                            <p className="text-xs text-muted-foreground">
                                Pembuat surat ({namaPembuatDigantikan}) sudah tidak aktif atau tidak lagi bertugas di unit ini. Anda mengajukan atas nama pembuat.
                            </p>
                        )}
                        {canSubmitApproval && approvers.length === 0 && (
                            <p className="text-xs text-amber-700 dark:text-amber-300">
                                Belum ada administrator aktif lain yang dapat menjadi penyetuju pada unit ini.
                            </p>
                        )}
                        {isCurrentApprover && (
                            <div className="grid grid-cols-2 gap-2">
                                <Button onClick={() => onOpenApproval('approve')}>
                                    <CheckCircle className="mr-2 h-4 w-4" /> Setujui
                                </Button>
                                <Button variant="destructive" onClick={() => onOpenApproval('reject')}>
                                    <AlertCircle className="mr-2 h-4 w-4" /> Tolak
                                </Button>
                            </div>
                        )}
                        {approvalStatus === 'pending' && !isCurrentApprover && (
                            <p className="text-sm text-muted-foreground">
                                Surat sedang menunggu keputusan penyetuju yang ditunjuk.
                            </p>
                        )}
                        {approvalStatus === 'approved' && !surat.isArchived && !surat.alurArsip?.melaluiRangkaian && (
                            <p className="text-sm text-emerald-700 dark:text-emerald-300">
                                Persetujuan final selesai. Surat sudah dapat diregistrasikan ke modul Arsip.
                            </p>
                        )}
                        <CatatanArsipAlur surat={surat} />
                        {approvalHistory.length > 0 && (
                            <div className="space-y-2 border-t pt-3">
                                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Riwayat</p>
                                {approvalHistory.map((item, index) => (
                                    <div key={`${item.createdAt}-${index}`} className="rounded-md border p-2 text-xs">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-semibold">{item.action}</span>
                                            <span className="text-muted-foreground">{formatDate(item.createdAt)}</span>
                                        </div>
                                        <p>{item.userName || item.userRole || '-'}</p>
                                        {item.notes && <p className="mt-1 text-muted-foreground whitespace-pre-line">{item.notes}</p>}
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* Quick Actions Card - Admin only */}
            {isAdmin && (canEdit || canArchive) && (
                <Card className="shadow-sm">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">Aksi Cepat</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 pt-0">
                        {canEdit && (
                            <Button
                                variant="outline"
                                className="w-full justify-start hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 dark:hover:bg-blue-950/30 dark:hover:text-blue-300 transition-colors"
                                onClick={onEdit}
                            >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit Surat
                            </Button>
                        )}
                        {canArchive && (
                            <Button
                                variant="outline"
                                className="w-full justify-start hover:bg-purple-50 hover:text-purple-700 hover:border-purple-200 dark:hover:bg-purple-950/30 dark:hover:text-purple-300 dark:hover:border-purple-800 transition-colors"
                                onClick={onArchive}
                            >
                                <Archive className="mr-2 h-4 w-4" />
                                Arsipkan
                            </Button>
                        )}
                    </CardContent>
                </Card>
            )}
        </div>
    )
}

export function SuratKeluarApprovalDialog({
    approvalAction,
    approvalBusy,
    onClose,
    approvers,
    selectedApproverId,
    setSelectedApproverId,
    approvalNotes,
    setApprovalNotes,
    onConfirm,
}) {
    return (
        <Dialog
            open={Boolean(approvalAction)}
            onOpenChange={(open) => {
                if (!open && !approvalBusy) onClose()
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {approvalAction === 'submit'
                            ? 'Ajukan Persetujuan'
                            : approvalAction === 'approve'
                                ? 'Setujui Surat'
                                : 'Tolak Surat'}
                    </DialogTitle>
                    <DialogDescription>
                        Keputusan dan catatan akan disimpan sebagai riwayat alur surat.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                    {approvalAction === 'submit' && (
                        <div className="space-y-2">
                            <Label htmlFor="approval-approver">Penyetuju</Label>
                            <select
                                id="approval-approver"
                                data-slot="select-trigger"
                                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50"
                                value={selectedApproverId}
                                onChange={(event) => setSelectedApproverId(event.target.value)}
                                disabled={approvalBusy}
                            >
                                <option value="">Pilih administrator aktif</option>
                                {approvers.map(approver => (
                                    <option key={approver.id} value={approver.id}>
                                        {approver.name} ({approver.role})
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                    <div className="space-y-2">
                        <Label htmlFor="approval-notes">
                            {approvalAction === 'reject' ? 'Alasan penolakan' : 'Catatan (opsional)'}
                        </Label>
                        <Textarea
                            id="approval-notes"
                            rows={4}
                            maxLength={2000}
                            value={approvalNotes}
                            onChange={(event) => setApprovalNotes(event.target.value)}
                            disabled={approvalBusy}
                            placeholder={approvalAction === 'reject'
                                ? 'Jelaskan bagian yang harus diperbaiki.'
                                : 'Tambahkan catatan telaah bila diperlukan.'}
                        />
                    </div>
                </div>
                <DialogFooter>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={approvalBusy}
                        onClick={onClose}
                    >
                        Batal
                    </Button>
                    <Button
                        type="button"
                        variant={approvalAction === 'reject' ? 'destructive' : 'default'}
                        disabled={
                            approvalBusy
                            || (approvalAction === 'submit' && !selectedApproverId)
                            || (approvalAction === 'reject' && !approvalNotes.trim())
                        }
                        onClick={onConfirm}
                    >
                        {approvalBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Simpan
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
