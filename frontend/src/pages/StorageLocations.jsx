import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ChevronRight, ChevronDown, Search, Plus, Edit2, Trash2, MapPin, Loader2, QrCode, Building2, Archive, Package, Download, Layers, AlertCircle, RefreshCw } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import storageLocationService from '@/services/storage-location.service'
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from '@/hooks/use-toast'
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope'
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope'
import { pesanGalat } from '@/lib/pesan-galat'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { Link } from 'react-router-dom'
import { rincianArsipLokasi, tautanArsipLokasi } from '@/components/arsip/lokasi-simpan'
import { bacaBilanganBulat } from '@/lib/isian-angka'

// Level configuration
const LEVEL_CONFIG = {
    gedung: { label: 'Gedung', icon: Building2, color: 'bg-blue-500', borderColor: 'border-l-blue-500', bgColor: 'bg-blue-100 dark:bg-blue-500/15', textColor: 'text-blue-700 dark:text-blue-300' },
    ruang: { label: 'Ruang', icon: MapPin, color: 'bg-green-500', borderColor: 'border-l-green-500', bgColor: 'bg-green-100 dark:bg-green-500/15', textColor: 'text-green-700 dark:text-green-300' },
    rak: { label: 'Rak', icon: Layers, color: 'bg-yellow-500', borderColor: 'border-l-yellow-500', bgColor: 'bg-yellow-100 dark:bg-yellow-500/15', textColor: 'text-yellow-700 dark:text-yellow-300' },
    box: { label: 'Box', icon: Package, color: 'bg-purple-500', borderColor: 'border-l-purple-500', bgColor: 'bg-purple-100 dark:bg-purple-500/15', textColor: 'text-purple-700 dark:text-purple-300' },
}

// Tree Node Component
function TreeNode({ node, level = 0, unitKerjaId, onEdit, onDelete, onGenerateQR, onAddChild }) {
    const [isOpen, setIsOpen] = useState(level < 2)
    const hasChildren = node.children && node.children.length > 0
    const config = LEVEL_CONFIG[node.level] || LEVEL_CONFIG.box
    const rincianArsip = rincianArsipLokasi(node)
    const Icon = config.icon

    return (
        <div className="select-none animate-in fade-in slide-in-from-left-2 duration-300">
            <div
                className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3 px-3 border-b border-border/50 hover:bg-muted/50 group transition-all"
                style={{ paddingLeft: `${Math.min(level, 4) * 16 + 12}px` }}
            >
                {/* Di layar sempit baris dibagi dua: nama lokasi utuh di atas, jumlah dan aksi di bawah. */}
                <div className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-0">
                <div className="w-5 flex justify-center shrink-0">
                    {hasChildren ? (
                        <button
                            type="button"
                            onClick={() => setIsOpen(!isOpen)}
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? 'Ciutkan' : 'Buka'} isi ${config.label} ${node.name || node.nama || ''}`.trim()}
                            className="p-0.5 hover:bg-muted rounded text-muted-foreground transition-colors"
                        >
                            {isOpen ? (
                                <ChevronDown aria-hidden="true" className="h-4 w-4" />
                            ) : (
                                <ChevronRight aria-hidden="true" className="h-4 w-4" />
                            )}
                        </button>
                    ) : (
                        <span className="w-4" />
                    )}
                </div>

                <div className={`shrink-0 p-1.5 rounded-md ${config.bgColor}`}>
                    <Icon className={`h-4 w-4 ${config.textColor}`} />
                </div>

                <Badge variant="outline" className="shrink-0 font-mono text-xs text-foreground bg-background/50">
                    {node.code}
                </Badge>

                <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground/90 sm:truncate" title={node.name}>{node.name}</span>
                </div>

                <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
                {node.level === 'box' ? (
                    <Badge variant="secondary" className="text-xs h-6">
                        <span className="text-muted-foreground mr-1">Isi:</span>
                        <span className="font-bold">{node.currentCount || 0}</span>
                        <span className="text-muted-foreground mx-1">/</span>
                        <span>{node.capacity || '∞'}</span>
                    </Badge>
                ) : (
                    <Badge variant="secondary" className="text-xs h-6" title="Termasuk arsip di sub-lokasi">
                        <span className="text-muted-foreground mr-1">Arsip:</span>
                        <span className="font-bold">{node.arsipCount || 0}</span>
                    </Badge>
                )}

                {rincianArsip && (node.arsipCount || 0) > 0 && (
                    <span className="hidden text-xs text-muted-foreground md:inline">{rincianArsip}</span>
                )}

                <div className="flex gap-1">
                    <Button asChild variant="ghost" size="icon" className="h-7 w-7 hover:bg-muted" title="Lihat arsip di lokasi ini">
                        <Link to={tautanArsipLokasi(node, unitKerjaId)} aria-label={`Lihat arsip di lokasi ${node.code}`}>
                            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    </Button>
                    {node.level !== 'box' && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 hover:text-indigo-600 dark:hover:text-indigo-400" onClick={() => onAddChild(node)} title="Tambah Sub-lokasi" aria-label={`Tambah sub-lokasi di ${node.code}`}>
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                    )}
                    <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-muted" onClick={() => onGenerateQR(node)} title="QR Code" aria-label={`QR Code lokasi ${node.code}`}>
                        <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-blue-50 dark:hover:bg-blue-500/15 hover:text-blue-600 dark:hover:text-blue-400" onClick={() => onEdit(node)} title="Edit" aria-label={`Edit lokasi ${node.code}`}>
                        <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={() => onDelete(node)} title="Hapus" aria-label={`Hapus lokasi ${node.code}`}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                </div>
                </div>
            </div>

            {hasChildren && isOpen && (
                <div>
                    {node.children.map((child) => (
                        <TreeNode
                            key={child.id}
                            node={child}
                            level={level + 1}
                            unitKerjaId={unitKerjaId}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            onGenerateQR={onGenerateQR}
                            onAddChild={onAddChild}
                        />
                    ))}
                </div>
            )}
        </div>
    )
}

// QR Code Dialog
function QRCodeDialog({ open, onOpenChange, location, qrData, loading, error, onRetry }) {
    if (!location) return null

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[400px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <QrCode className="h-5 w-5 text-primary" />
                        QR Code - {location.code}
                    </DialogTitle>
                    <DialogDescription>{location.name}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col items-center gap-4 py-6 bg-muted/20 rounded-lg mt-2">
                    {qrData?.qrDataUrl ? (
                        <>
                            <div className="bg-white p-4 rounded-xl shadow-sm border">
                                <img src={qrData.qrDataUrl} alt="QR Code" className="w-48 h-48" />
                            </div>
                            <p className="text-sm text-muted-foreground text-center px-4">
                                Scan QR Code ini untuk melihat detail lokasi penyimpanan.
                            </p>
                            <Button
                                className="w-full max-w-xs gap-2"
                                onClick={() => {
                                    const link = document.createElement('a')
                                    link.href = qrData.qrDataUrl
                                    link.download = `qr-${location.code}.png`
                                    link.click()
                                }}
                            >
                                <Download className="h-4 w-4" />
                                Unduh Kode QR
                            </Button>
                        </>
                    ) : loading ? (
                        <div className="py-12 flex flex-col items-center gap-2">
                            <Loader2 className="h-8 w-8 animate-spin text-primary" />
                            <p className="text-sm text-muted-foreground">Membuat QR Code...</p>
                        </div>
                    ) : error ? (
                        <div className="flex flex-col items-center gap-3 px-4">
                            <p role="alert" className="text-sm text-destructive text-center">{error}</p>
                            <Button variant="outline" onClick={onRetry}>Coba lagi</Button>
                        </div>
                    ) : null}
                </div>
            </DialogContent>
        </Dialog>
    )
}

// Main Page Component
export default function StorageLocations() {
    const { user } = useAuth()
    const unitScope = useRequiredUnitKerjaScope(user)
    const unitKerjaId = unitScope.unitKerjaId
    const { toast } = useToast()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()

    const [treeData, setTreeData] = useState([])
    const [loading, setLoading] = useState(true)
    // Muat yang gagal tidak boleh tampil sebagai "belum ada data".
    const [loadError, setLoadError] = useState(false)
    const [saving, setSaving] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editMode, setEditMode] = useState(false)
    const [currentItem, setCurrentItem] = useState(null)
    const [parentItem, setParentItem] = useState(null)
    const [qrDialogOpen, setQrDialogOpen] = useState(false)
    const [qrLocation, setQrLocation] = useState(null)
    const [qrData, setQrData] = useState(null)
    const [qrLoading, setQrLoading] = useState(false)
    const [qrError, setQrError] = useState('')
    const qrRequest = useRef(0)
    const treeRequestRef = useRef(0)

    const [formData, setFormData] = useState({
        code: '',
        name: '',
        level: 'gedung',
        description: '',
        capacity: '',
    })

    // Fetch tree data
    const fetchData = useCallback(async () => {
        if (!unitKerjaId) return
        const seq = ++treeRequestRef.current
        setLoading(true)
        setLoadError(false)
        try {
            const response = await storageLocationService.getTree(unitKerjaId)
            if (seq !== treeRequestRef.current) return
            if (!response?.success || !Array.isArray(response.data)) {
                throw new Error('Data lokasi penyimpanan tidak lengkap.')
            }
            setTreeData(response.data)
        } catch (error) {
            if (seq !== treeRequestRef.current) return
            console.error('Gagal memuat data lokasi:', error)
            setTreeData([])
            setLoadError(true)
        } finally {
            if (seq === treeRequestRef.current) setLoading(false)
        }
    }, [unitKerjaId])

    useEffect(() => {
        if (unitKerjaId) {
            fetchData()
        } else {
            treeRequestRef.current += 1
            setTreeData([])
            setLoadError(false)
            setLoading(false)
        }
    }, [fetchData, unitKerjaId])

    // Filter tree based on search
    const filterTree = useCallback(function filterTree(nodes, query) {
        if (!query) return nodes
        const lowerQuery = query.toLowerCase()

        return (nodes || []).reduce((acc, node) => {
            const matches = (node.code || '').toLowerCase().includes(lowerQuery) ||
                (node.name || '').toLowerCase().includes(lowerQuery)
            const filteredChildren = node.children ? filterTree(node.children, query) : []

            if (matches || filteredChildren.length > 0) {
                acc.push({ ...node, children: filteredChildren })
            }
            return acc
        }, [])
    }, [])

    const filteredData = useMemo(() => filterTree(treeData, searchQuery), [filterTree, treeData, searchQuery])

    // Get next level for child
    const getNextLevel = (parentLevel) => {
        const levels = ['gedung', 'ruang', 'rak', 'box']
        const idx = levels.indexOf(parentLevel)
        return idx < levels.length - 1 ? levels[idx + 1] : null
    }

    // Handle save
    const handleSave = async () => {
        if (!unitKerjaId || saving) return
        // Kapasitas hanya berlaku untuk box; isian teks diubah menjadi bilangan di sini.
        const kapasitas = formData.level === 'box'
            ? bacaBilanganBulat(formData.capacity, { label: 'Kapasitas', min: 1 })
            : { kosong: true }
        if (kapasitas.galat) {
            toast({ variant: 'destructive', title: 'Kapasitas tidak valid', description: kapasitas.galat })
            return
        }
        // Mengosongkan kapasitas box yang pernah diisi mengirim null (tanpa batas).
        // Untuk lokasi baru, isian kosong cukup tidak dikirim.
        const kosongkanKapasitas = kapasitas.kosong && editMode && currentItem?.capacity != null && formData.level === 'box'
        setSaving(true)
        try {
            const data = {
                ...formData,
                unitKerjaId,
                capacity: kosongkanKapasitas ? null : (kapasitas.kosong ? undefined : kapasitas.nilai),
            }

            if (editMode && currentItem) {
                // Do NOT send parentId on edit — the service does a wholesale update and
                // a null parentId would detach the node and re-parent it to the root.
                await storageLocationService.update(currentItem.id, data, unitKerjaId)
                toast({ title: 'Lokasi berhasil diperbarui' })
            } else {
                data.parentId = parentItem?.id || null
                await storageLocationService.create(data)
                toast({ title: 'Lokasi berhasil ditambahkan' })
            }
            fetchData()
            setDialogOpen(false)
            resetForm()
        } catch (error) {
            console.error(error)
            toast({
                variant: 'destructive',
                title: 'Gagal menyimpan data',
                description: pesanGalat(error, 'Terjadi kesalahan'),
            })
        } finally {
            setSaving(false)
        }
    }

    const handleEdit = (node) => {
        setEditMode(true)
        setCurrentItem(node)
        setParentItem(null)
        setFormData({
            code: node.code,
            name: node.name,
            level: node.level,
            description: node.description || '',
            capacity: node.capacity?.toString() || '',
        })
        setDialogOpen(true)
    }

    const handleAddChild = (parent) => {
        const nextLevel = getNextLevel(parent.level)
        if (!nextLevel) return

        setEditMode(false)
        setCurrentItem(null)
        setParentItem(parent)
        setFormData({
            code: '',
            name: '',
            level: nextLevel,
            description: '',
            capacity: '',
        })
        setDialogOpen(true)
    }

    const handleDelete = async (node) => {
        if (!unitKerjaId) return
        const setuju = await konfirmasi({
            judul: 'Hapus lokasi penyimpanan?',
            pesan: `Lokasi "${node.code} - ${node.name}" akan dihapus dari daftar.`,
            aksi: 'Hapus',
            batal: 'Batal',
            berbahaya: true,
        })
        if (!setuju) return

        try {
            await storageLocationService.delete(node.id, unitKerjaId)
            toast({ title: 'Lokasi berhasil dihapus' })
            fetchData()
        } catch (error) {
            console.error(error)
            toast({
                variant: 'destructive',
                title: 'Gagal menghapus lokasi',
                description: pesanGalat(error, 'Terjadi kesalahan'),
            })
        }
    }

    const handleGenerateQR = async (node) => {
        if (!unitKerjaId) return
        const request = ++qrRequest.current
        setQrLocation(node)
        setQrData(null)
        setQrError('')
        setQrLoading(true)
        setQrDialogOpen(true)

        try {
            const response = await storageLocationService.generateQR(node.id, unitKerjaId)
            if (request !== qrRequest.current) return
            if (!response.success || !response.data?.qrDataUrl) {
                throw new Error('QR Code tidak tersedia. Coba lagi.')
            }
            setQrData(response.data)
        } catch (error) {
            if (request === qrRequest.current) {
                setQrError(error.message || 'QR Code gagal dibuat. Coba lagi.')
            }
        } finally {
            if (request === qrRequest.current) setQrLoading(false)
        }
    }

    const handleQRDialogChange = (open) => {
        setQrDialogOpen(open)
        if (!open) {
            qrRequest.current += 1
            setQrLoading(false)
        }
    }

    const resetForm = () => {
        setFormData({ code: '', name: '', level: 'gedung', description: '', capacity: '' })
        setEditMode(false)
        setCurrentItem(null)
        setParentItem(null)
    }

    const handleAddNew = () => {
        if (!unitKerjaId) return
        resetForm()
        setDialogOpen(true)
    }

    if (!unitKerjaId) {
        return (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg">
                            <MapPin className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                        </div>
                        Lokasi Penyimpanan
                    </h1>
                    <p className="text-muted-foreground">Kelola hierarki lokasi penyimpanan arsip fisik</p>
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
                            <MapPin className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        </span>
                        Lokasi Penyimpanan
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola hierarki lokasi penyimpanan arsip fisik (Gedung, Ruang, Rak, Box)
                    </p>
                </div>
                <Button onClick={handleAddNew} className="h-9 shadow-sm">
                    <Plus className="mr-2 h-4 w-4" />
                    Tambah Lokasi
                </Button>
            </div>

            <RequiredUnitKerjaScope scope={unitScope} disabled={loading || dialogOpen || qrDialogOpen} />

            {/* Stats Overview */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {Object.entries(LEVEL_CONFIG).map(([key, config]) => {
                    const count = treeData.reduce((acc, node) => {
                        const countLevel = (n) => {
                            let c = n.level === key ? 1 : 0
                            if (n.children) n.children.forEach(ch => c += countLevel(ch))
                            return c
                        }
                        return acc + countLevel(node)
                    }, 0)
                    const Icon = config.icon

                    return (
                        <Card key={key} className={`shadow-sm border-l-4 ${config.borderColor}`}>
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                                    <Icon className={`h-4 w-4 ${config.textColor}`} /> {config.label}
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className={`text-2xl font-bold ${config.textColor}`}>{loadError ? '—' : count}</div>
                            </CardContent>
                        </Card>
                    )
                })}
            </div>

            {/* Main Content */}
            <Card className="shadow-sm border-border/60">
                <CardHeader className="pb-4 bg-muted/20">
                    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="relative w-full sm:max-w-md">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            <Input
                                aria-label="Cari kode atau nama lokasi penyimpanan"
                                placeholder="Cari kode atau nama lokasi..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="pl-9 bg-background focus:bg-background"
                            />
                        </div>
                    </div>
                </CardHeader>

                <CardContent className="p-0">
                    {loading ? (
                        <div className="p-4 space-y-2">
                            {[1, 2, 3, 4, 5].map(i => (
                                <Skeleton key={i} className="h-12 w-full" />
                            ))}
                        </div>
                    ) : loadError ? (
                        <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                            <AlertCircle className="h-8 w-8 text-destructive" aria-hidden="true" />
                            <p className="font-medium">Gagal memuat lokasi penyimpanan</p>
                            <p className="text-sm text-muted-foreground">Data lokasi yang tersimpan tidak berubah. Periksa koneksi Anda lalu coba lagi.</p>
                            <Button variant="outline" onClick={fetchData}>
                                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Coba lagi
                            </Button>
                        </div>
                    ) : filteredData.length === 0 ? (
                        <div className="text-center py-16 text-muted-foreground">
                            <div className="p-4 bg-muted/50 rounded-full w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                                <MapPin className="h-8 w-8 opacity-20" />
                            </div>
                            <h3 className="text-lg font-medium mb-1">Tidak ditemukan</h3>
                            <p className="text-sm opacity-80">{searchQuery ? 'Tidak ada lokasi yang cocok dengan pencarian' : 'Belum ada data lokasi penyimpanan'}</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border/50">
                            {filteredData.map((node) => (
                                <TreeNode
                                    key={node.id}
                                    node={node}
                                    unitKerjaId={unitKerjaId}
                                    onEdit={handleEdit}
                                    onDelete={handleDelete}
                                    onGenerateQR={handleGenerateQR}
                                    onAddChild={handleAddChild}
                                />
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Create/Edit Dialog */}
            <Dialog open={dialogOpen} onOpenChange={(next) => { if (!saving) setDialogOpen(next) }}>
                <DialogContent className="sm:max-w-[500px]">
                    <DialogHeader>
                        <DialogTitle>
                            {editMode ? 'Edit Lokasi' : parentItem ? `Tambah ${LEVEL_CONFIG[formData.level]?.label}` : 'Tambah Lokasi Baru'}
                        </DialogTitle>
                        <DialogDescription>
                            {editMode
                                ? `Ubah data lokasi ${currentItem?.code ?? ''}`.trim()
                                : parentItem ? `Di dalam: ${parentItem.code} - ${parentItem.name}` : 'Buat lokasi penyimpanan baru'}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="level" className="sm:text-right">Level</Label>
                            {/* Level tidak pernah dipilih bebas: lokasi tanpa induk selalu gedung,
                                sub-lokasi mengikuti induknya, dan level lokasi lama tidak diubah. */}
                            <Select
                                value={formData.level}
                                onValueChange={(v) => setFormData({ ...formData, level: v })}
                                disabled
                            >
                                <SelectTrigger id="level" className="sm:col-span-3">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {Object.entries(LEVEL_CONFIG)
                                        .filter(([key]) => editMode || parentItem || key === 'gedung')
                                        .map(([key, config]) => (
                                            <SelectItem key={key} value={key}>
                                                <div className="flex items-center gap-2">
                                                    <config.icon className="h-4 w-4" /> {config.label}
                                                </div>
                                            </SelectItem>
                                        ))}
                                </SelectContent>
                            </Select>
                            {!editMode && !parentItem && (
                                <p className="text-xs text-muted-foreground sm:col-span-3 sm:col-start-2">
                                    Lokasi paling atas selalu gedung. Ruang, rak, dan box ditambahkan lewat tombol + pada lokasi induknya.
                                </p>
                            )}
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="code" className="sm:text-right">Kode</Label>
                            <Input
                                id="code"
                                value={formData.code}
                                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                                className="sm:col-span-3 font-mono"
                                placeholder="Contoh: G1-R2-RAK3-B15"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="name" className="sm:text-right">Nama</Label>
                            <Input
                                id="name"
                                value={formData.name}
                                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                className="sm:col-span-3"
                                placeholder="Nama lokasi"
                            />
                        </div>

                        {formData.level === 'box' && (
                            <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                                <Label htmlFor="capacity" className="sm:text-right">Kapasitas</Label>
                                <Input
                                    id="capacity"
                                    type="number"
                                    inputMode="numeric"
                                    min="1"
                                    value={formData.capacity}
                                    onChange={(e) => setFormData({ ...formData, capacity: e.target.value })}
                                    className="sm:col-span-3"
                                    placeholder="Jumlah maksimum arsip"
                                />
                            </div>
                        )}

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-start sm:gap-4">
                            <Label htmlFor="description" className="sm:pt-2 sm:text-right">Keterangan</Label>
                            <Textarea
                                id="description"
                                value={formData.description}
                                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                className="sm:col-span-3"
                                placeholder="Deskripsi lokasi (opsional)"
                                rows={3}
                            />
                        </div>
                    </div>

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
                            Batal
                        </Button>
                        <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90">
                            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                            {saving ? 'Menyimpan…' : editMode ? 'Simpan Perubahan' : 'Tambah'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {dialogKonfirmasi}

            {/* QR Code Dialog */}
            <QRCodeDialog
                open={qrDialogOpen}
                onOpenChange={handleQRDialogChange}
                location={qrLocation}
                qrData={qrData}
                loading={qrLoading}
                error={qrError}
                onRetry={() => handleGenerateQR(qrLocation)}
            />
        </div>
    )
}
