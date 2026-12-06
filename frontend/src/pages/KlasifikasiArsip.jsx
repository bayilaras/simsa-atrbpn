import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from "@/components/ui/button"
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { ChevronRight, ChevronDown, Search, Plus, Edit2, Trash2, FolderTree, Book, Building2, Folder, GitBranch, LockKeyhole } from 'lucide-react'
import { api } from '@/services/api'
import regulatoryRuleSetService from '@/services/regulatory-rule-set.service'
import { useAuth } from '@/context/AuthContext'
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from '@/hooks/use-toast'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { pesanGalat } from '@/lib/pesan-galat'

// Tree Node Component
function TreeNode({ node, level = 0, onEdit, onDelete, editable }) {
    const [isOpen, setIsOpen] = useState(level < 1) // Auto-expand first level
    const hasChildren = node.children && node.children.length > 0

    return (
        <div className="select-none animate-in fade-in slide-in-from-left-2 duration-300">
            <div
                className={`flex flex-wrap items-center gap-2 py-3 px-3 border-b border-border/50 hover:bg-muted/50 group transition-all
          ${level === 0 ? 'bg-muted/30 font-semibold' : ''}`}
                style={{ paddingLeft: `${Math.min(level, 4) * 16 + 12}px` }}
            >
                <div className="w-5 flex justify-center shrink-0">
                    {hasChildren ? (
                        <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? 'Ciutkan' : 'Buka'} sub-klasifikasi ${node.kode}`}
                            onClick={() => setIsOpen(!isOpen)}
                            className="p-0.5 hover:bg-muted rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {isOpen ? (
                                <ChevronDown aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                            ) : (
                                <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                            )}
                        </button>
                    ) : (
                        <span className="w-4" />
                    )}
                </div>

                <Badge variant="outline" className="font-mono text-xs shrink-0 bg-background/50 text-foreground">
                    {node.kode}
                </Badge>

                <span className="min-w-0 flex-1 text-sm font-medium text-foreground/90 truncate" title={node.jenis}>
                    {node.jenis}
                </span>

                {node.keterangan && (
                    <span className="text-xs text-muted-foreground truncate max-w-[200px] hidden sm:block">
                        {node.keterangan}
                    </span>
                )}

                {editable && (
                    <div className="flex gap-1 shrink-0 ml-2">
                        <Button variant="ghost" size="icon" aria-label={`Edit ${node.kode}`} className="h-7 w-7 hover:bg-blue-50 dark:hover:bg-blue-500/15 hover:text-blue-600 dark:hover:text-blue-400" onClick={() => onEdit(node)}>
                            <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Nonaktifkan ${node.kode}`} className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={() => onDelete(node)}>
                            <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                )}
            </div>

            {hasChildren && isOpen && (
                <div>
                    {node.children.map((child) => (
                        <TreeNode
                            key={child.id || child.sourceRecordKey || child.kode}
                            node={child}
                            level={level + 1}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            editable={editable}
                        />
                    ))}
                </div>
            )}
        </div>
    )
}

function filterKlasifikasiTree(nodes, query) {
    if (!query) return nodes
    const lowerQuery = query.toLowerCase()

    return (nodes || []).reduce((acc, node) => {
        const matches = (node.kode || '').toLowerCase().includes(lowerQuery) ||
            (node.jenis || '').toLowerCase().includes(lowerQuery)
        const filteredChildren = node.children
            ? filterKlasifikasiTree(node.children, query)
            : []

        if (matches || filteredChildren.length > 0) {
            acc.push({ ...node, children: filteredChildren })
        }
        return acc
    }, [])
}

function flattenTree(nodes, result = []) {
    for (const node of nodes || []) {
        result.push(node)
        flattenTree(node.children, result)
    }
    return result
}

// Main Page Component
export default function KlasifikasiArsip() {
    const { user } = useAuth()
    const [searchParams] = useSearchParams()
    const ruleSetId = searchParams.get('ruleSetId') || ''
    const requestedDraftMode = searchParams.get('mode') === 'draft'
    const [activeTab, setActiveTab] = useState('fasilitatif')
    const [scopeFilter, setScopeFilter] = useState('kementerian')
    const [searchQuery, setSearchQuery] = useState('')
    const [treeData, setTreeData] = useState([])
    const [loading, setLoading] = useState(true)
    // Gagal dimuat tidak boleh tampak sebagai "belum ada data".
    const [gagalMuat, setGagalMuat] = useState(false)
    const [stats, setStats] = useState(null)
    const [ruleSet, setRuleSet] = useState(null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editMode, setEditMode] = useState(false)
    const [currentItem, setCurrentItem] = useState(null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const { toast } = useToast()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()
    const [formData, setFormData] = useState({
        kode: '',
        sourceCode: '',
        sourceRecordKey: '',
        jenis: '',
        keterangan: '',
        parentKode: '',
        parentItemId: '__root__',
        kategori: '',
        organizationalScope: 'kementerian',
        sourcePage: '',
        isSelectable: true,
    })

    // Fetch tree data
    const treeSeqRef = useRef(0)
    const statsSeqRef = useRef(0)
    const fetchData = useCallback(async () => {
        const seq = ++treeSeqRef.current
        setLoading(true)
        try {
            const response = await api.get(`/api/klasifikasi`, { format: 'tree', tipe: activeTab, ruleSetId, scope: scopeFilter })
            if (seq !== treeSeqRef.current) return
            if (response.success) {
                setTreeData(response.data)
                setGagalMuat(false)
            } else {
                setGagalMuat(true)
            }
        } catch (error) {
            if (seq !== treeSeqRef.current) return
            console.error('Gagal memuat data klasifikasi:', error)
            setGagalMuat(true)
        } finally {
            if (seq === treeSeqRef.current) setLoading(false)
        }
    }, [activeTab, ruleSetId, scopeFilter])

    // Fetch stats
    const fetchStats = useCallback(async () => {
        const seq = ++statsSeqRef.current
        try {
            const response = await api.get('/api/klasifikasi/stats', { ruleSetId, scope: scopeFilter })
            if (seq !== statsSeqRef.current) return
            if (response.success) {
                setStats(response.data)
            }
        } catch (error) {
            if (seq !== statsSeqRef.current) return
            console.error('Error fetching stats:', error)
        }
    }, [ruleSetId, scopeFilter])

    useEffect(() => {
        async function loadTree() {
            await fetchData()
        }
        void loadTree()
    }, [fetchData])

    useEffect(() => {
        async function loadStats() {
            await fetchStats()
        }
        void loadStats()
    }, [fetchStats])

    useEffect(() => {
        let cancelled = false
        const loadRuleSet = async () => {
            try {
                const response = ruleSetId
                    ? await regulatoryRuleSetService.getById(ruleSetId)
                    : await regulatoryRuleSetService.getActive('klasifikasi')
                if (!cancelled) setRuleSet(response.data || null)
            } catch (error) {
                console.error('Gagal memuat versi klasifikasi:', error)
                if (!cancelled) setRuleSet(null)
            }
        }
        loadRuleSet()
        return () => { cancelled = true }
    }, [ruleSetId])

    const editable = Boolean(user?.role === 'super_admin' && ruleSetId && requestedDraftMode && ruleSet?.status === 'draft')

    const filteredData = useMemo(() => {
        return filterKlasifikasiTree(treeData, searchQuery)
    }, [treeData, searchQuery])

    const parentOptions = useMemo(
        () => flattenTree(treeData, []).filter((node) => !currentItem || node.id !== currentItem.id),
        [treeData, currentItem],
    )

    const selectedParent = useMemo(
        () => parentOptions.find((node) => String(node.id) === formData.parentItemId),
        [parentOptions, formData.parentItemId],
    )

    // Handle create/edit
    const handleSave = async () => {
        if (saving) return
        setSaving(true)
        setSaveError('')
        try {
            if (editMode && currentItem) {
                // Update
                const response = await api.put(`/api/klasifikasi/items/${currentItem.id}`, {
                    jenis: formData.jenis,
                    keterangan: formData.keterangan,
                    kategori: formData.kategori,
                    sourceCode: formData.sourceCode || formData.kode,
                    sourceRecordKey: formData.sourceRecordKey || undefined,
                    organizationalScope: formData.organizationalScope,
                    sourcePage: formData.sourcePage ? Number(formData.sourcePage) : null,
                    isSelectable: formData.isSelectable,
                    ruleSetId,
                })
                if (response?.success === false) throw new Error(response.message || '')
                fetchData()
                fetchStats()
            } else {
                // Create
                const response = await api.post('/api/klasifikasi', {
                    ...formData,
                    parentItemId: undefined,
                    parentKode: selectedParent?.kode || null,
                    sourceCode: formData.sourceCode || formData.kode,
                    sourceRecordKey: formData.sourceRecordKey || undefined,
                    sourcePage: formData.sourcePage ? Number(formData.sourcePage) : null,
                    ruleSetId,
                    tipe: activeTab,
                    level: selectedParent ? Number(selectedParent.level || 0) + 1 : 0,
                })
                if (response?.success === false) throw new Error(response.message || '')
                fetchData()
                fetchStats()
            }
            toast({ title: editMode ? 'Klasifikasi berhasil diperbarui' : 'Klasifikasi berhasil ditambahkan' })
            setDialogOpen(false)
            resetForm()
        } catch (error) {
            console.error(error)
            // Dialog tetap terbuka dengan alasan penolakan agar isian dapat diperbaiki.
            setSaveError(pesanGalat(error, 'Klasifikasi belum dapat disimpan. Coba lagi.'))
        } finally {
            setSaving(false)
        }
    }

    const handleEdit = (node) => {
        setSaveError('')
        setEditMode(true)
        setCurrentItem(node)
        setFormData({
            kode: node.kode,
            sourceCode: node.sourceCode || node.kode,
            sourceRecordKey: node.sourceRecordKey || '',
            jenis: node.jenis,
            keterangan: node.keterangan || '',
            parentKode: node.parentKode || '',
            parentItemId: '__root__',
            kategori: node.kategori || '',
            organizationalScope: node.organizationalScope || 'kementerian',
            sourcePage: node.sourcePage || '',
            isSelectable: node.isSelectable !== false,
        })
        setDialogOpen(true)
    }

    const handleDelete = async (node) => {
        const setuju = await konfirmasi({
            judul: 'Nonaktifkan klasifikasi?',
            pesan: `Klasifikasi "${node.kode} - ${node.jenis}" akan dinonaktifkan pada rancangan ini.`,
            aksi: 'Nonaktifkan',
            batal: 'Batal',
            berbahaya: true,
        })
        if (!setuju) return

        try {
            const response = await api.delete(`/api/klasifikasi/items/${node.id}?ruleSetId=${encodeURIComponent(ruleSetId)}`)
            if (response?.success === false) throw new Error(response.message || '')
            toast({ title: 'Klasifikasi berhasil dinonaktifkan' })
            fetchData()
            fetchStats()
        } catch (error) {
            console.error(error)
            toast({
                variant: 'destructive',
                title: 'Gagal menonaktifkan klasifikasi',
                description: pesanGalat(error, 'Klasifikasi belum dapat dinonaktifkan. Coba lagi.'),
            })
        }
    }

    const resetForm = () => {
        setFormData({
            kode: '',
            sourceCode: '',
            sourceRecordKey: '',
            jenis: '',
            keterangan: '',
            parentKode: '',
            parentItemId: '__root__',
            kategori: '',
            organizationalScope: scopeFilter,
            sourcePage: '',
            isSelectable: true,
        })
        setEditMode(false)
        setCurrentItem(null)
        setSaveError('')
    }

    const handleAddNew = () => {
        resetForm()
        setFormData((current) => ({ ...current, organizationalScope: scopeFilter }))
        setDialogOpen(true)
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <span className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg inline-flex">
                            <FolderTree className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        </span>
                        Klasifikasi Arsip
                    </h1>
                    <p className="text-muted-foreground">
                        Master data klasifikasi arsip sesuai {ruleSet?.regulationNumber || 'versi aturan yang aktif'}
                    </p>
                </div>
                {editable && (
                    <Button onClick={handleAddNew} className="h-9 shadow-sm">
                        <Plus className="mr-2 h-4 w-4" />
                        Tambah Klasifikasi
                    </Button>
                )}
            </div>

            <Alert>
                {editable ? <GitBranch className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
                <AlertTitle>
                    {editable ? `Mengedit draft ${ruleSet?.version || ''}` : `Versi ${ruleSet?.version || 'aktif'} hanya-baca`}
                </AlertTitle>
                <AlertDescription className="gap-2 sm:flex sm:items-center sm:justify-between">
                    <span>{editable
                        ? 'Perubahan hanya memengaruhi draft ini. Jalankan validasi sebelum mengaktifkannya.'
                        : 'Versi yang telah diterbitkan tidak dapat diubah. Buat draft revisi melalui halaman Versi Aturan.'}</span>
                    <Button variant="outline" size="sm" asChild>
                        <Link to="/master/regulatory-rules?instrument=klasifikasi">Kelola versi aturan</Link>
                    </Button>
                </AlertDescription>
            </Alert>

            {/* Stats Cards */}
            {stats && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Card className="shadow-sm border-l-4 border-l-slate-400">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Total Klasifikasi</CardTitle>
                            <div className="p-1.5 bg-muted rounded-full">
                                <Folder className="h-3.5 w-3.5 text-muted-foreground" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-foreground">{stats.total}</div>
                            <p className="text-xs text-muted-foreground mt-1">Total seluruh kode</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-blue-400">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Fasilitatif</CardTitle>
                            <div className="p-1.5 bg-blue-100 dark:bg-blue-500/15 rounded-full">
                                <Book className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">{stats.fasilitatif}</div>
                            <p className="text-xs text-muted-foreground mt-1">{stats.rootFasilitatif} kategori utama</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-emerald-400">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Substantif</CardTitle>
                            <div className="p-1.5 bg-emerald-100 dark:bg-emerald-500/15 rounded-full">
                                <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.substantif}</div>
                            <p className="text-xs text-muted-foreground mt-1">{stats.rootSubstantif} kategori utama</p>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Main Content */}
            <Card className="shadow-sm border-border/60">
                <CardHeader className="pb-4 bg-muted/20">
                    <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between flex-wrap">
                        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full sm:w-auto">
                            <TabsList className="bg-muted/50 p-1">
                                <TabsTrigger value="fasilitatif" className="gap-2">
                                    <Book className="h-4 w-4" />
                                    Fasilitatif
                                </TabsTrigger>
                                <TabsTrigger value="substantif" className="gap-2">
                                    <Building2 className="h-4 w-4" />
                                    Substantif
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>

                        <Select value={scopeFilter} onValueChange={setScopeFilter}>
                            <SelectTrigger className="w-full sm:w-48" aria-label="Lingkup organisasi">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="kementerian">Kementerian</SelectItem>
                                <SelectItem value="kanwil">Kantor Wilayah</SelectItem>
                                <SelectItem value="kantah">Kantor Pertanahan</SelectItem>
                            </SelectContent>
                        </Select>

                        <div className="relative w-full sm:w-72 sm:max-w-full">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                aria-label="Cari kode atau jenis klasifikasi"
                                placeholder="Cari kode atau jenis..."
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
                    ) : gagalMuat ? (
                        <GagalMuatDaftar judul="Daftar klasifikasi gagal dimuat" onCobaLagi={fetchData} />
                    ) : filteredData.length === 0 ? (
                        <div className="text-center py-16 text-muted-foreground">
                            <div className="p-4 bg-muted/50 rounded-full w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                                <FolderTree className="h-8 w-8 opacity-20" />
                            </div>
                            <h3 className="text-lg font-medium mb-1">Tidak ditemukan</h3>
                            <p className="text-sm opacity-80">{searchQuery ? 'Tidak ada klasifikasi yang cocok dengan pencarian' : 'Belum ada data klasifikasi'}</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border/50">
                            {filteredData.map((node) => (
                                <TreeNode
                                    key={node.id || node.sourceRecordKey || node.kode}
                                    node={node}
                                    onEdit={handleEdit}
                                    onDelete={handleDelete}
                                    editable={editable}
                                />
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Create/Edit Dialog */}
            <Dialog open={dialogOpen} onOpenChange={(next) => { if (!saving) setDialogOpen(next) }}>
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-xl">
                            <span className="p-1.5 bg-primary/10 rounded-md inline-flex">
                                <Edit2 className="h-5 w-5 text-primary" aria-hidden="true" />
                            </span>
                            {editMode ? 'Edit Klasifikasi' : 'Tambah Klasifikasi Baru'}
                        </DialogTitle>
                        <DialogDescription>
                            {editMode
                                ? 'Perbarui data klasifikasi arsip'
                                : `Tambahkan klasifikasi baru ke kategori ${activeTab}`
                            }
                        </DialogDescription>
                    </DialogHeader>

                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="kode" className="sm:text-right font-medium">Kode</Label>
                            <Input
                                id="kode"
                                value={formData.kode}
                                onChange={(e) => setFormData({ ...formData, kode: e.target.value })}
                                className="sm:col-span-3 font-mono"
                                disabled={editMode}
                                placeholder="Contoh: PR.01"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="jenis" className="sm:text-right font-medium">Jenis</Label>
                            <Input
                                id="jenis"
                                value={formData.jenis}
                                onChange={(e) => setFormData({ ...formData, jenis: e.target.value })}
                                className="sm:col-span-3"
                                placeholder="Nama jenis klasifikasi"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="sourceCode" className="sm:text-right font-medium">Kode sumber</Label>
                            <Input
                                id="sourceCode"
                                value={formData.sourceCode}
                                onChange={(e) => setFormData({ ...formData, sourceCode: e.target.value })}
                                className="sm:col-span-3 font-mono"
                                placeholder="Kode sebagaimana tercetak pada sumber"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="sourceRecordKey" className="sm:text-right font-medium">Identitas baris</Label>
                            <Input
                                id="sourceRecordKey"
                                value={formData.sourceRecordKey}
                                onChange={(e) => setFormData({ ...formData, sourceRecordKey: e.target.value })}
                                className="sm:col-span-3 font-mono text-xs"
                                placeholder="Unik dalam versi; kosongkan untuk dibuat server"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="parentKode" className="sm:text-right font-medium">Induk</Label>
                            {editMode ? (
                                <Input id="parentKode" value={formData.parentKode || 'Root'} className="sm:col-span-3 font-mono" disabled />
                            ) : (
                                <Select
                                    value={formData.parentItemId}
                                    onValueChange={(value) => setFormData({ ...formData, parentItemId: value })}
                                >
                                    <SelectTrigger id="parentKode" className="sm:col-span-3">
                                        <SelectValue placeholder="Pilih induk" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="__root__">Tingkat teratas (tanpa induk)</SelectItem>
                                        {parentOptions.map((parent) => (
                                            <SelectItem key={parent.id || parent.sourceRecordKey} value={String(parent.id)}>
                                                {parent.kode} — {parent.jenis}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="kategori" className="sm:text-right font-medium">Kategori</Label>
                            <Input
                                id="kategori"
                                value={formData.kategori}
                                onChange={(e) => setFormData({ ...formData, kategori: e.target.value })}
                                className="sm:col-span-3"
                                placeholder="Kategori utama (opsional)"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="organizationalScope" className="sm:text-right font-medium">Lingkup</Label>
                            <Select
                                value={formData.organizationalScope}
                                onValueChange={(value) => setFormData({ ...formData, organizationalScope: value })}
                            >
                                <SelectTrigger id="organizationalScope" className="sm:col-span-3"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="kementerian">Kementerian</SelectItem>
                                    <SelectItem value="kanwil">Kantor Wilayah</SelectItem>
                                    <SelectItem value="kantah">Kantor Pertanahan</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="sourcePage" className="sm:text-right font-medium">Halaman sumber</Label>
                            <Input
                                id="sourcePage"
                                type="number"
                                min="1"
                                value={formData.sourcePage}
                                onChange={(e) => setFormData({ ...formData, sourcePage: e.target.value })}
                                className="sm:col-span-3"
                                placeholder="Nomor halaman PDF resmi"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                            <Label htmlFor="isSelectable" className="sm:text-right font-medium">Dapat dipilih</Label>
                            <Select
                                value={formData.isSelectable ? 'yes' : 'no'}
                                onValueChange={(value) => setFormData({ ...formData, isSelectable: value === 'yes' })}
                            >
                                <SelectTrigger id="isSelectable" className="sm:col-span-3"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="yes">Ya, butir arsip</SelectItem>
                                    <SelectItem value="no">Tidak, hanya simpul hierarki</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-4 sm:items-start sm:gap-4">
                            <Label htmlFor="keterangan" className="sm:pt-2 sm:text-right font-medium">Keterangan</Label>
                            <Textarea
                                id="keterangan"
                                value={formData.keterangan}
                                onChange={(e) => setFormData({ ...formData, keterangan: e.target.value })}
                                className="sm:col-span-3"
                                placeholder="Deskripsi klasifikasi"
                                rows={3}
                            />
                        </div>
                    </div>

                    <DialogFooter sticky>
                        {/* Di dalam footer yang menempel agar alasan penolakan terlihat tanpa menggulir. */}
                        {saveError && (
                            <p role="alert" className="min-w-full rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{saveError}</p>
                        )}
                        <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
                            Batal
                        </Button>
                        <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary/90">
                            {saving ? 'Menyimpan…' : editMode ? 'Simpan Perubahan' : 'Tambah'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {dialogKonfirmasi}
        </div>
    )
}
