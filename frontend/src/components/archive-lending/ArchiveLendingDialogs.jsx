import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { TableCell, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Search, Plus, ArrowLeftRight, Loader2, AlertTriangle, CheckCircle2, Calendar, RotateCcw, Box, FileText, User, Building, X } from 'lucide-react'
import { formatTanggalSingkat } from '@/lib/format-tanggal'
import { batasAwalPerpanjangan, galatPerpanjangan } from '@/lib/peminjaman-arsip'

const STATUS_CONFIG = {
    borrowed: { label: 'Dipinjam', variant: 'default', icon: ArrowLeftRight, className: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-200 border-blue-200' },
    overdue: { label: 'Terlambat', variant: 'destructive', icon: AlertTriangle, className: '' },
    returned: { label: 'Dikembalikan', variant: 'secondary', icon: CheckCircle2, className: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200 border-emerald-200' },
}

const TYPE_CONFIG = {
    arsip: { label: 'Per Arsip', variant: 'outline', icon: FileText, className: 'border-indigo-200 text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15' },
    box: { label: 'Per Box', variant: 'secondary', icon: Box, className: 'border-orange-200 text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-500/15' },
}

function StatusBadge({ status }) {
    const config = STATUS_CONFIG[status] || STATUS_CONFIG.borrowed
    const Icon = config.icon
    return (
        <Badge variant={config.variant} className={`flex items-center gap-1 w-fit ${config.className}`}>
            <Icon className="h-3 w-3" />
            {config.label}
        </Badge>
    )
}

export function LendingRow({ item, onReturn, onExtend }) {
    const isOverdue = item.status === 'overdue'
    const typeConfig = TYPE_CONFIG[item.lendingType] || TYPE_CONFIG.arsip
    const TypeIcon = typeConfig.icon

    return (
        <TableRow className={`group hover:bg-muted/30 transition-colors ${isOverdue ? 'bg-destructive/10 hover:bg-destructive/15' : ''}`}>
            <TableCell data-label="Tipe">
                <div className="flex items-center gap-2">
                    <div className={`p-1.5 rounded-full ${item.lendingType === 'arsip' ? 'bg-indigo-100 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' : 'bg-orange-100 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400'}`}>
                        <TypeIcon className="h-3.5 w-3.5" />
                    </div>
                    <span className="text-sm font-medium">
                        {item.lendingType === 'arsip' ? 'Arsip' : 'Box'}
                    </span>
                </div>
            </TableCell>
            <TableCell data-label="ID Arsip/Lokasi" className="font-medium">
                <code className="text-xs bg-muted px-1.5 py-0.5 rounded border border-border">
                    {item.lendingType === 'arsip'
                        ? item.arsip?.noArsip || item.arsip?.nomorBerkas || item.arsipId || '—'
                        : item.storageLocation?.code || item.storageLocationId || '—'}
                </code>
                <p className="mt-1 text-xs text-muted-foreground break-words">
                    {item.lendingType === 'arsip' ? item.arsip?.uraianBerkas : item.storageLocation?.name}
                </p>
            </TableCell>
            <TableCell data-label="Peminjam">
                <div className="flex items-center gap-2">
                    <User className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="text-sm">{item.borrowerName}</span>
                </div>
            </TableCell>
            <TableCell data-label="Unit Kerja">
                <div className="flex items-center gap-2">
                    <Building className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{item.departmentUnit || '-'}</span>
                </div>
            </TableCell>
            <TableCell data-label="Tgl Pinjam" className="text-sm text-muted-foreground">
                {formatTanggalSingkat(item.borrowDate)}
            </TableCell>
            <TableCell data-label="Jatuh Tempo">
                <div className={`flex flex-col ${isOverdue ? 'text-destructive font-semibold' : 'text-sm'}`}>
                    <span>{formatTanggalSingkat(item.dueDate)}</span>
                    {isOverdue && <span className="text-xs flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Terlambat!</span>}
                </div>
            </TableCell>
            <TableCell data-label="Status">
                <StatusBadge status={isOverdue ? 'overdue' : item.status} />
            </TableCell>
            <TableCell data-label="Aksi" className="text-right">
                <div className="flex justify-end gap-1 opacity-80 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                    {['borrowed', 'overdue'].includes(item.status) && (
                        <>
                            <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => onExtend(item)}>
                                <Calendar className="h-3.5 w-3.5" />
                                <span className="sr-only sm:not-sr-only">Perpanjang</span>
                            </Button>
                            <Button size="sm" className="h-8 text-xs gap-1" onClick={() => onReturn(item)}>
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span className="sr-only sm:not-sr-only">Kembalikan</span>
                            </Button>
                        </>
                    )}
                    {item.status === 'returned' && item.returnDate && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            {formatTanggalSingkat(item.returnDate)}
                        </span>
                    )}
                </div>
            </TableCell>
        </TableRow>
    )
}

export function ReturnLendingDialog({
    open,
    onOpenChange,
    selectedItem,
    returnNotes,
    setReturnNotes,
    pendingAction,
    onConfirm,
}) {
    const busy = pendingAction === 'return'
    return (
        <Dialog open={open} onOpenChange={(nextOpen) => {
            if (!busy) {
                onOpenChange(nextOpen)
                if (!nextOpen) setReturnNotes('')
            }
        }}>
            <DialogContent showCloseButton={!busy} aria-busy={busy} className="sm:max-w-[400px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <RotateCcw className="h-5 w-5 text-emerald-600" />
                        Kembalikan Arsip
                    </DialogTitle>
                    <DialogDescription>
                        Konfirmasi pengembalian arsip yang dipinjam oleh <span className="font-medium text-foreground">{selectedItem?.borrowerName}</span>
                    </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                        <Label htmlFor="notes">Catatan Kondisi (opsional)</Label>
                        <Textarea
                            id="notes"
                            value={returnNotes}
                            onChange={(e) => setReturnNotes(e.target.value)}
                            placeholder="Contoh: Arsip kembali dalam kondisi baik"
                            rows={3}
                        />
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => { onOpenChange(false); setReturnNotes('') }}>Batal</Button>
                    <Button type="button" disabled={busy} onClick={onConfirm}>
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                        {busy ? 'Menyimpan…' : 'Konfirmasi Pengembalian'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export function ExtendLendingDialog({
    open,
    onOpenChange,
    selectedItem,
    hariIni,
    newDueDate,
    setNewDueDate,
    extendError,
    setExtendError,
    pendingAction,
    onConfirm,
}) {
    const busy = pendingAction === 'extend'
    return (
        <Dialog open={open} onOpenChange={(nextOpen) => !busy && onOpenChange(nextOpen)}>
            <DialogContent showCloseButton={!busy} aria-busy={busy} className="sm:max-w-[400px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Calendar className="h-5 w-5 text-blue-600" />
                        Perpanjang Peminjaman
                    </DialogTitle>
                    <DialogDescription>
                        Perpanjang jatuh tempo peminjaman oleh <span className="font-medium text-foreground">{selectedItem?.borrowerName}</span>
                    </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                    <div className="bg-muted px-4 py-3 rounded-md text-sm">
                        <div className="flex justify-between mb-1">
                            <span className="text-muted-foreground">Jatuh Tempo Saat Ini:</span>
                            <span className="font-medium">{selectedItem?.dueDate ? formatTanggalSingkat(selectedItem.dueDate) : '-'}</span>
                        </div>
                    </div>
                    <div className="grid gap-2">
                        <Label htmlFor="newDueDate">Tanggal Jatuh Tempo Baru</Label>
                        <Input
                            id="newDueDate"
                            type="date"
                            min={batasAwalPerpanjangan(selectedItem?.dueDate, hariIni)}
                            value={newDueDate}
                            onChange={(e) => {
                                setNewDueDate(e.target.value)
                                setExtendError(galatPerpanjangan(e.target.value, selectedItem?.dueDate, hariIni))
                            }}
                            aria-invalid={extendError ? true : undefined}
                            aria-describedby={extendError ? 'newDueDate-error' : undefined}
                        />
                        {extendError && (
                            <p id="newDueDate-error" role="alert" className="text-sm text-destructive">{extendError}</p>
                        )}
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Batal</Button>
                    <Button type="button" disabled={busy} onClick={onConfirm}>
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                        {busy ? 'Menyimpan…' : 'Perpanjang'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export function BorrowLendingDialog({
    open,
    onOpenChange,
    borrowForm,
    setBorrowForm,
    onLendingTypeChange,
    targetLabel,
    onClearTarget,
    targetQuery,
    onTargetQueryChange,
    targetLoading,
    targetResults,
    onSelectTarget,
    hariIni,
    borrowDueDateError,
    pendingAction,
    onConfirm,
}) {
    const busy = pendingAction === 'borrow'
    return (
        <Dialog open={open} onOpenChange={(nextOpen) => !busy && onOpenChange(nextOpen)}>
            <DialogContent showCloseButton={!busy} aria-busy={busy} className="sm:max-w-[550px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Plus className="h-5 w-5 text-indigo-600" />
                        Catat Peminjaman Baru
                    </DialogTitle>
                    <DialogDescription>
                        Isi formulir untuk mencatat peminjaman arsip fisik atau box arsip
                    </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                    <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-4 sm:gap-4">
                        <Label htmlFor="lending-type" className="text-left sm:text-right">Tipe</Label>
                        <Select
                            value={borrowForm.lendingType}
                            onValueChange={onLendingTypeChange}
                        >
                            <SelectTrigger id="lending-type" className="w-full sm:col-span-3">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="arsip">
                                    <div className="flex items-center gap-2">
                                        <FileText className="h-4 w-4" /> Per Arsip
                                    </div>
                                </SelectItem>
                                <SelectItem value="box">
                                    <div className="flex items-center gap-2">
                                        <Box className="h-4 w-4" /> Per Box
                                    </div>
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-4 sm:gap-4">
                        <p className="text-left text-sm font-medium leading-none sm:pt-2 sm:text-right">{borrowForm.lendingType === 'arsip' ? 'Arsip' : 'Boks'}</p>
                        <div className="space-y-2 sm:col-span-3">
                            {targetLabel ? (
                                <div className="flex items-center gap-2 text-sm bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-100 rounded-md px-3 py-2">
                                    {borrowForm.lendingType === 'arsip' ? <FileText className="h-4 w-4 shrink-0" /> : <Box className="h-4 w-4 shrink-0" />}
                                    <span className="truncate">{targetLabel}</span>
                                    <Button variant="ghost" size="sm" className="h-9 w-9 p-0 ml-auto text-muted-foreground hover:text-destructive" onClick={onClearTarget} aria-label="Hapus arsip atau lokasi yang dipilih">
                                        <X className="h-4 w-4" />
                                    </Button>
                                </div>
                            ) : (
                                <>
                                    <div className="relative">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            id="lending-target-search"
                                            aria-label={borrowForm.lendingType === 'arsip' ? 'Cari arsip yang akan dipinjam' : 'Cari boks yang akan dipinjam'}
                                            value={targetQuery}
                                            onChange={(e) => onTargetQueryChange(e.target.value)}
                                            className="pl-9"
                                            placeholder={borrowForm.lendingType === 'arsip'
                                                ? 'Cari nomor berkas atau uraian arsip (min. 3 huruf)'
                                                : 'Cari kode atau nama boks (min. 3 huruf)'}
                                        />
                                    </div>
                                    {targetLoading && (
                                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            Sedang mencari...
                                        </div>
                                    )}
                                    {!targetLoading && targetResults.length > 0 && (
                                        <div className="border rounded-md max-h-40 overflow-y-auto bg-background shadow-sm">
                                            {targetResults.map((item) => {
                                                const title = borrowForm.lendingType === 'arsip'
                                                    ? (item.nomorBerkas || 'Tanpa Nomor')
                                                    : item.code
                                                const subtitle = borrowForm.lendingType === 'arsip'
                                                    ? (item.uraianBerkas || '-')
                                                    : `${item.name || '-'} · Boks`
                                                return (
                                                    <button
                                                        type="button"
                                                        key={item.id}
                                                        className="w-full border-b p-3 text-left text-sm last:border-0 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                                        onClick={() => onSelectTarget(item, `${title} — ${subtitle}`)}
                                                    >
                                                        <div className="font-medium">{title}</div>
                                                        <div className="text-xs text-muted-foreground truncate">{subtitle}</div>
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                    {!targetLoading && targetQuery.trim().length >= 3 && targetResults.length === 0 && (
                                        <p className="text-xs text-muted-foreground">Tidak ada hasil yang cocok</p>
                                    )}
                                </>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-4 sm:gap-4">
                        <Label htmlFor="lending-borrower" className="text-left sm:text-right">Peminjam</Label>
                        <div className="relative sm:col-span-3">
                            <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                id="lending-borrower"
                                value={borrowForm.borrowerName}
                                onChange={(e) => setBorrowForm({ ...borrowForm, borrowerName: e.target.value })}
                                className="pl-9"
                                placeholder="Nama lengkap peminjam"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-4 sm:gap-4">
                        <Label htmlFor="lending-unit" className="text-left sm:text-right">Unit Kerja</Label>
                        <div className="relative sm:col-span-3">
                            <Building className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                id="lending-unit"
                                value={borrowForm.departmentUnit}
                                onChange={(e) => setBorrowForm({ ...borrowForm, departmentUnit: e.target.value })}
                                className="pl-9"
                                placeholder="Divisi / Unit asal peminjam"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-4 sm:gap-4">
                        <Label htmlFor="lending-due-date" className="text-left sm:text-right">Jatuh Tempo</Label>
                        <div className="space-y-1.5 sm:col-span-3">
                            <Input
                                id="lending-due-date"
                                type="date"
                                min={hariIni}
                                value={borrowForm.dueDate}
                                onChange={(e) => setBorrowForm({ ...borrowForm, dueDate: e.target.value })}
                                className="w-full"
                                aria-invalid={borrowDueDateError ? true : undefined}
                                aria-describedby={borrowDueDateError ? 'lending-due-date-error' : undefined}
                            />
                            {borrowDueDateError && (
                                <p id="lending-due-date-error" role="alert" className="text-sm text-destructive">{borrowDueDateError}</p>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-4 sm:gap-4">
                        <Label htmlFor="lending-purpose" className="text-left sm:pt-2 sm:text-right">Tujuan</Label>
                        <Textarea
                            id="lending-purpose"
                            value={borrowForm.purpose}
                            onChange={(e) => setBorrowForm({ ...borrowForm, purpose: e.target.value })}
                            className="w-full sm:col-span-3"
                            placeholder="Untuk keperluan apa arsip dipinjam?"
                            rows={2}
                        />
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Batal</Button>
                    <Button type="button" disabled={busy} onClick={onConfirm}>
                        {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                        {busy ? 'Menyimpan…' : 'Simpan Peminjaman'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
