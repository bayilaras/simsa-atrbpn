import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Search, Plus, ArrowLeftRight, AlertTriangle, Clock, CheckCircle2, FileText } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import archiveLendingService from '@/services/archive-lending.service'
import arsipService from '@/services/arsip.service'
import storageLocationService from '@/services/storage-location.service'
import { TableSkeleton } from '@/components/skeletons'
import { useAuth } from '@/context/AuthContext'
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope'
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope'
import { usePaginatedResource } from '@/hooks/use-paginated-resource'
import { hariIniJakarta } from '@/lib/tindak-lanjut'
import { galatJatuhTempo, galatPerpanjangan, idDariAlamat } from '@/lib/peminjaman-arsip'
import {
    BorrowLendingDialog,
    ExtendLendingDialog,
    LendingRow,
    ReturnLendingDialog,
} from '@/components/archive-lending/ArchiveLendingDialogs'

const EMPTY_BORROW_FORM = {
    lendingType: 'arsip',
    arsipId: '',
    storageLocationId: '',
    borrowerName: '',
    departmentUnit: '',
    dueDate: '',
    purpose: '',
}

// The list services differ: some already unwrap the { success, data } envelope, some do not.
const toList = (res) => (Array.isArray(res) ? res : res?.data ?? [])

export default function ArchiveLending() {
    const { user } = useAuth()
    const { toast } = useToast()
    const [searchParams, setSearchParams] = useSearchParams()
    const requiredScope = useRequiredUnitKerjaScope(user)
    const requestedUnit = searchParams.get('unitKerjaId') || ''
    // Only Super Admin can choose a unit; URL input never overrides an assigned mandate.
    const unitKerjaId = requiredScope.isSuperAdmin
        ? (requiredScope.unitKerjaList.some(unit => unit.id === requestedUnit) ? requestedUnit : '')
        : requiredScope.unitKerjaId
    const unitScope = {
        ...requiredScope,
        unitKerjaId,
        selectedUnitKerjaId: unitKerjaId,
        setSelectedUnitKerjaId: requiredScope.isSuperAdmin ? value => setSearchParams(previous => {
            const next = new URLSearchParams(previous)
            if (value) next.set('unitKerjaId', value)
            else next.delete('unitKerjaId')
            return next
        }) : requiredScope.setSelectedUnitKerjaId,
    }
    const activeTab = searchParams.get('status') === 'overdue' ? 'overdue'
        : searchParams.get('status') === 'returned' ? 'history' : 'active'
    const setActiveTab = value => setSearchParams(previous => {
        const next = new URLSearchParams(previous)
        next.set('status', value === 'overdue' ? 'overdue' : value === 'history' ? 'returned' : 'borrowed')
        return next
    })
    const [statsSnapshot, setStatsSnapshot] = useState(null)
    const [statsRevision, setStatsRevision] = useState(0)
    const [searchQuery, setSearchQuery] = useState('')
    const [debouncedSearch, setDebouncedSearch] = useState('')
    const [returnDialogOpen, setReturnDialogOpen] = useState(false)
    const [extendDialogOpen, setExtendDialogOpen] = useState(false)
    const [borrowDialogOpen, setBorrowDialogOpen] = useState(false)
    const [selectedItem, setSelectedItem] = useState(null)
    const [returnNotes, setReturnNotes] = useState('')
    const [newDueDate, setNewDueDate] = useState('')
    const [extendError, setExtendError] = useState('')
    const [borrowForm, setBorrowForm] = useState(EMPTY_BORROW_FORM)
    // Saringan dari tautan kartu Peminjaman di halaman detail arsip.
    const arsipIdFilter = idDariAlamat(searchParams.get('arsipId'))
    const lokasiIdFilter = arsipIdFilter ? '' : idDariAlamat(searchParams.get('storageLocationId'))
    const clearTargetFilter = () => setSearchParams(previous => {
        const next = new URLSearchParams(previous)
        next.delete('arsipId')
        next.delete('storageLocationId')
        return next
    })
    // Batas bawah isian tanggal mengikuti hari ini menurut WIB, sama dengan server.
    const hariIni = hariIniJakarta()
    const borrowDueDateError = galatJatuhTempo(borrowForm.dueDate, hariIni)
    // Arsip / storage-location picker inside the borrow dialog
    const [targetQuery, setTargetQuery] = useState('')
    const [targetResults, setTargetResults] = useState([])
    const [targetLabel, setTargetLabel] = useState('')
    const [targetLoading, setTargetLoading] = useState(false)
    const [pendingAction, setPendingAction] = useState(null)
    const targetSearchSeq = useRef(0)
    const targetDebounceRef = useRef(null)

    useEffect(() => () => {
        if (targetDebounceRef.current) clearTimeout(targetDebounceRef.current)
    }, [])

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300)
        return () => clearTimeout(timer)
    }, [searchQuery])

    const status = activeTab === 'active' ? 'borrowed' : activeTab === 'overdue' ? 'overdue' : 'returned'
    const fetchPage = useCallback(async ({ page, limit }) => {
        const response = await archiveLendingService.getAll({
            unitKerjaId, status, search: debouncedSearch, page, limit,
            ...(arsipIdFilter ? { arsipId: arsipIdFilter } : {}),
            ...(lokasiIdFilter ? { storageLocationId: lokasiIdFilter } : {}),
        })
        if (!response.success || !Array.isArray(response.data)) {
            throw new Error('Daftar peminjaman belum dapat dimuat. Coba lagi.')
        }
        return response
    }, [unitKerjaId, status, debouncedSearch, arsipIdFilter, lokasiIdFilter])
    const resource = usePaginatedResource(fetchPage, {
        queryKey: `${unitKerjaId}:${status}:${debouncedSearch}:${arsipIdFilter}:${lokasiIdFilter}`, enabled: Boolean(unitKerjaId), pageSize: 50,
    })
    const searchPending = searchQuery.trim() !== debouncedSearch
    const data = searchPending ? [] : resource.rows
    const loading = searchPending || resource.loading
    const loadError = searchPending ? null : resource.error
    const targetFilterLabel = arsipIdFilter
        ? data[0]?.arsip?.nomorBerkas || ''
        : lokasiIdFilter ? data[0]?.storageLocation?.code || '' : ''
    const fetchData = resource.reload
    const fetchStats = useCallback(() => setStatsRevision(value => value + 1), [])
    const stats = statsSnapshot?.unitKerjaId === unitKerjaId && statsSnapshot.revision === statsRevision
        ? statsSnapshot.data : null

    useEffect(() => {
        if (!unitKerjaId) return
        let active = true
        archiveLendingService.getStats(unitKerjaId)
            .then(response => {
                if (active) setStatsSnapshot({ unitKerjaId, revision: statsRevision, data: response.success ? response.data : null })
            })
            .catch(() => {
                if (active) setStatsSnapshot({ unitKerjaId, revision: statsRevision, data: null })
            })
        return () => { active = false }
    }, [unitKerjaId, statsRevision])

    // Return handler
    const handleReturn = async () => {
        const actionUnitKerjaId = selectedItem?.unitKerjaId || unitKerjaId
        if (!selectedItem || !actionUnitKerjaId || pendingAction) return
        setPendingAction('return')
        try {
            await archiveLendingService.return(selectedItem.id, actionUnitKerjaId, returnNotes)
            toast({ title: 'Berhasil', description: 'Arsip berhasil dikembalikan' })
            setReturnDialogOpen(false)
            setReturnNotes('')
            fetchData()
            fetchStats()
        } catch (error) {
            toast({ title: 'Gagal mengembalikan arsip', description: error.message, variant: 'destructive' })
        } finally {
            setPendingAction(null)
        }
    }

    // Extend handler
    const handleExtend = async () => {
        const actionUnitKerjaId = selectedItem?.unitKerjaId || unitKerjaId
        if (!selectedItem || !actionUnitKerjaId || pendingAction) return
        if (!newDueDate) {
            toast({ title: 'Data belum lengkap', description: 'Tanggal jatuh tempo baru wajib diisi', variant: 'destructive' })
            return
        }
        // Pesannya tampil di bawah isian tanggal; server menolak tanggal yang sama.
        const galatTanggal = galatPerpanjangan(newDueDate, selectedItem.dueDate)
        if (galatTanggal) {
            setExtendError(galatTanggal)
            return
        }
        setPendingAction('extend')
        try {
            await archiveLendingService.extend(selectedItem.id, actionUnitKerjaId, newDueDate)
            toast({ title: 'Berhasil', description: 'Tanggal jatuh tempo berhasil diperpanjang' })
            setExtendDialogOpen(false)
            setNewDueDate('')
            fetchData()
            fetchStats()
        } catch (error) {
            toast({ title: 'Gagal memperpanjang', description: error.message, variant: 'destructive' })
        } finally {
            setPendingAction(null)
        }
    }

    const resetBorrowForm = () => {
        setBorrowForm(EMPTY_BORROW_FORM)
        setTargetQuery('')
        setTargetResults([])
        setTargetLabel('')
    }

    // Borrow handler
    const handleBorrow = async () => {
        if (!unitKerjaId || pendingAction) return
        const isArsip = borrowForm.lendingType === 'arsip'
        const targetId = isArsip ? borrowForm.arsipId : borrowForm.storageLocationId

        if (!targetId) {
            toast({
                title: 'Data belum lengkap',
                description: isArsip ? 'Pilih arsip dari hasil pencarian' : 'Pilih lokasi/box dari hasil pencarian',
                variant: 'destructive',
            })
            return
        }
        if (!borrowForm.borrowerName.trim()) {
            toast({ title: 'Data belum lengkap', description: 'Nama peminjam wajib diisi', variant: 'destructive' })
            return
        }
        if (!borrowForm.dueDate) {
            toast({ title: 'Data belum lengkap', description: 'Tanggal jatuh tempo wajib diisi', variant: 'destructive' })
            return
        }
        // Pesannya sudah tampil di bawah isian tanggal.
        if (galatJatuhTempo(borrowForm.dueDate)) {
            document.getElementById('lending-due-date')?.focus()
            return
        }

        // The backend rejects an empty string for the unused id, so only the relevant one is sent.
        const payload = {
            unitKerjaId,
            lendingType: borrowForm.lendingType,
            borrowerName: borrowForm.borrowerName.trim(),
            departmentUnit: borrowForm.departmentUnit,
            dueDate: borrowForm.dueDate,
            purpose: borrowForm.purpose,
            ...(isArsip ? { arsipId: targetId } : { storageLocationId: targetId }),
        }

        setPendingAction('borrow')
        try {
            await archiveLendingService.borrow(payload)
            toast({ title: 'Berhasil', description: 'Peminjaman berhasil dicatat' })
            setBorrowDialogOpen(false)
            resetBorrowForm()
            fetchData()
            fetchStats()
        } catch (error) {
            toast({ title: 'Gagal mencatat peminjaman', description: error.message, variant: 'destructive' })
        } finally {
            setPendingAction(null)
        }
    }

    // Borrow target picker — the backend requires a UUID, so the id must come from a real record
    const searchTarget = async (query, lendingType) => {
        const seq = ++targetSearchSeq.current
        if (!unitKerjaId || query.trim().length < 3) {
            setTargetResults([])
            setTargetLoading(false)
            return
        }
        setTargetLoading(true)
        try {
            const res = lendingType === 'arsip'
                ? await arsipService.search({ q: query, limit: 5, unitKerjaId })
                // Hanya boks yang dapat dipinjam; gedung, ruang, dan rak ditolak server.
                : await storageLocationService.getAll({ search: query, limit: 5, unitKerjaId, level: 'box' })
            if (seq !== targetSearchSeq.current) return
            setTargetResults(toList(res))
        } catch (error) {
            if (seq !== targetSearchSeq.current) return
            setTargetResults([])
            toast({ title: 'Gagal mencari data', description: error.message, variant: 'destructive' })
        } finally {
            if (seq === targetSearchSeq.current) setTargetLoading(false)
        }
    }

    const handleTargetQueryChange = (value) => {
        setTargetQuery(value)
        if (targetDebounceRef.current) clearTimeout(targetDebounceRef.current)
        if (value.trim().length < 3) {
            void searchTarget(value, borrowForm.lendingType)
            return
        }
        targetDebounceRef.current = setTimeout(() => {
            void searchTarget(value, borrowForm.lendingType)
        }, 300)
    }

    const selectTarget = (item, label) => {
        setBorrowForm(f => f.lendingType === 'arsip'
            ? { ...f, arsipId: item.id, storageLocationId: '' }
            : { ...f, storageLocationId: item.id, arsipId: '' })
        setTargetLabel(label)
        setTargetResults([])
        setTargetQuery('')
    }

    const clearTarget = () => {
        setBorrowForm(f => ({ ...f, arsipId: '', storageLocationId: '' }))
        setTargetLabel('')
        setTargetQuery('')
        setTargetResults([])
    }

    const handleLendingTypeChange = (value) => {
        setBorrowForm(f => ({ ...f, lendingType: value, arsipId: '', storageLocationId: '' }))
        setTargetLabel('')
        setTargetQuery('')
        setTargetResults([])
    }

    const openReturnDialog = (item) => {
        setSelectedItem(item)
        setReturnNotes('')
        setReturnDialogOpen(true)
    }

    const openExtendDialog = (item) => {
        setSelectedItem(item)
        setNewDueDate(item.dueDate)
        setExtendError('')
        setExtendDialogOpen(true)
    }

    if (!unitKerjaId) {
        return (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg">
                            <ArrowLeftRight className="h-6 w-6 text-indigo-600" />
                        </div>
                        Peminjaman Arsip
                    </h1>
                    <p className="text-muted-foreground">Kelola sirkulasi peminjaman dan pengembalian arsip fisik</p>
                </div>
                <RequiredUnitKerjaScope scope={unitScope} disabled={unitScope.loading} />
            </div>
        )
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <span className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg inline-flex">
                            <ArrowLeftRight className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        </span>
                        Peminjaman Arsip
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola sirkulasi peminjaman dan pengembalian arsip fisik
                    </p>
                </div>
                <Button onClick={() => setBorrowDialogOpen(true)} className="h-9 shadow-sm">
                    <Plus className="mr-2 h-4 w-4" />
                    Catat Peminjaman
                </Button>
            </div>

            <RequiredUnitKerjaScope scope={unitScope} disabled={loading || Boolean(pendingAction) || borrowDialogOpen || returnDialogOpen || extendDialogOpen} />

            {/* Stats */}
            {stats && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Sedang Dipinjam</CardTitle>
                            <div className="p-2 bg-blue-100 dark:bg-blue-500/15 rounded-full">
                                <ArrowLeftRight className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{stats.borrowed}</div>
                            <p className="text-xs text-muted-foreground mt-1">Arsip aktif dipinjam</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-red-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Terlambat</CardTitle>
                            <div className="p-2 bg-red-100 dark:bg-red-500/15 rounded-full">
                                <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-red-600 dark:text-red-400">{stats.overdue}</div>
                            <p className="text-xs text-muted-foreground mt-1">Melewati jatuh tempo</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-emerald-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Dikembalikan</CardTitle>
                            <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-full">
                                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.returned}</div>
                            <p className="text-xs text-muted-foreground mt-1">Riwayat pengembalian</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-slate-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Total Sirkulasi</CardTitle>
                            <div className="p-2 bg-muted rounded-full">
                                <Clock className="h-4 w-4 text-muted-foreground" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-foreground">{stats.total}</div>
                            <p className="text-xs text-muted-foreground mt-1">Total transaksi</p>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Main Content */}
            <Card className="shadow-sm border-border/60">
                <CardHeader className="pb-4 bg-muted/20">
                    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full sm:w-auto">
                            <TabsList className="w-full sm:w-auto">
                                <TabsTrigger value="active" className="gap-2">
                                    <ArrowLeftRight className="h-4 w-4" />
                                    Dipinjam
                                </TabsTrigger>
                                <TabsTrigger value="overdue" className="gap-2 text-destructive data-[state=active]:text-destructive">
                                    <AlertTriangle className="h-4 w-4" />
                                    Terlambat
                                </TabsTrigger>
                                <TabsTrigger value="history" className="gap-2">
                                    <CheckCircle2 className="h-4 w-4" />
                                    Riwayat
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>

                        <div className="relative w-full sm:w-72 sm:max-w-full">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Cari peminjam, nomor arsip..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                maxLength={255}
                                aria-label="Cari peminjaman"
                                className="pl-9 bg-background"
                            />
                        </div>
                    </div>
                    {(arsipIdFilter || lokasiIdFilter) && (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-800 dark:border-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-200">
                            <p className="min-w-0 flex-1 break-words">
                                {arsipIdFilter ? 'Hanya menampilkan peminjaman satu arsip' : 'Hanya menampilkan peminjaman satu boks'}
                                {targetFilterLabel ? `: ${targetFilterLabel}` : ''}. Pindah tab untuk melihat status lainnya.
                            </p>
                            <Button type="button" variant="outline" size="sm" className="h-8 bg-background" onClick={clearTargetFilter}>
                                Tampilkan semua
                            </Button>
                        </div>
                    )}
                </CardHeader>

                <CardContent className="p-0">
                    <Table responsive>
                        <TableHeader className="bg-muted/50">
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="w-[120px]">Tipe</TableHead>
                                <TableHead className="w-[180px]">ID Arsip/Lokasi</TableHead>
                                <TableHead>Peminjam</TableHead>
                                <TableHead>Unit Kerja</TableHead>
                                <TableHead className="w-[150px]">Tgl Pinjam</TableHead>
                                <TableHead className="w-[150px]">Jatuh Tempo</TableHead>
                                <TableHead className="w-[140px]">Status</TableHead>
                                <TableHead className="w-[200px] text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="p-0">
                                        <TableSkeleton rows={5} columns={8} />
                                    </TableCell>
                                </TableRow>
                            ) : loadError ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="p-6">
                                        <div role="alert" className="space-y-3 text-center text-destructive">
                                            <p>{loadError.message || 'Gagal memuat daftar peminjaman.'}</p>
                                            <Button variant="outline" onClick={fetchData}>Coba lagi</Button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                                        <div className="flex flex-col items-center justify-center gap-2">
                                            <FileText className="h-8 w-8 opacity-20" />
                                            <p>{searchQuery ? 'Tidak ada hasil yang cocok' : 'Tidak ada data peminjaman'}</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : data.map((item) => (
                                <LendingRow
                                    key={item.id}
                                    item={item}
                                    onReturn={openReturnDialog}
                                    onExtend={openExtendDialog}
                                />
                            ))}
                        </TableBody>
                    </Table>
                    <nav aria-label="Halaman peminjaman" className="flex flex-wrap items-center justify-between gap-3 border-t p-4">
                        <p role="status" className="text-sm text-muted-foreground">
                            {loading ? 'Memuat daftar…' : loadError ? 'Daftar belum tersedia.' : `${resource.total} peminjaman · Halaman ${resource.page} dari ${resource.totalPages}`}
                        </p>
                        <div className="flex gap-2">
                            <Button variant="outline" disabled={loading || Boolean(loadError) || resource.page <= 1} onClick={() => resource.setPage(resource.page - 1)}>Sebelumnya</Button>
                            <Button variant="outline" disabled={loading || Boolean(loadError) || resource.page >= resource.totalPages} onClick={() => resource.setPage(resource.page + 1)}>Berikutnya</Button>
                        </div>
                    </nav>
                </CardContent>
            </Card>

            <ReturnLendingDialog
                open={returnDialogOpen}
                onOpenChange={setReturnDialogOpen}
                selectedItem={selectedItem}
                returnNotes={returnNotes}
                setReturnNotes={setReturnNotes}
                pendingAction={pendingAction}
                onConfirm={handleReturn}
            />

            <ExtendLendingDialog
                open={extendDialogOpen}
                onOpenChange={setExtendDialogOpen}
                selectedItem={selectedItem}
                hariIni={hariIni}
                newDueDate={newDueDate}
                setNewDueDate={setNewDueDate}
                extendError={extendError}
                setExtendError={setExtendError}
                pendingAction={pendingAction}
                onConfirm={handleExtend}
            />

            <BorrowLendingDialog
                open={borrowDialogOpen}
                onOpenChange={setBorrowDialogOpen}
                borrowForm={borrowForm}
                setBorrowForm={setBorrowForm}
                onLendingTypeChange={handleLendingTypeChange}
                targetLabel={targetLabel}
                onClearTarget={clearTarget}
                targetQuery={targetQuery}
                onTargetQueryChange={handleTargetQueryChange}
                targetLoading={targetLoading}
                targetResults={targetResults}
                onSelectTarget={selectTarget}
                hariIni={hariIni}
                borrowDueDateError={borrowDueDateError}
                pendingAction={pendingAction}
                onConfirm={handleBorrow}
            />
        </div>
    )
}
