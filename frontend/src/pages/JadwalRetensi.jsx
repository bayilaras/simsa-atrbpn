import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from "@/components/ui/button"
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Search, Plus, Clock, FileText, FolderOpen, CheckCircle2, Archive, Trash, GitBranch, LockKeyhole } from 'lucide-react'
import { api } from '@/services/api'
import regulatoryRuleSetService from '@/services/regulatory-rule-set.service'
import { useAuth } from '@/context/AuthContext'
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from '@/hooks/use-toast'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { pesanGalat } from '@/lib/pesan-galat'
import { TreeNode, JraFormDialog } from '@/components/jra/JraTreeAndDialog'
import { filterJraTree, flattenTree } from '@/components/jra/jra-tree-helpers'

const EMPTY_JRA_FORM = {
    kode: '',
    uraian: '',
    retensiAktif: '',
    retensiInaktif: '',
    keterangan: '',
    parentKode: '',
    parentItemId: '__root__',
    kategori: '',
    activeMonths: '',
    inactiveMonths: '',
    calculationMode: 'manual',
    dispositionCode: 'manual_review',
    triggerGuidance: '',
    sourcePage: '',
    isSelectable: true,
}

export default function JadwalRetensi() {
    const { user } = useAuth()
    const [searchParams] = useSearchParams()
    const ruleSetId = searchParams.get('ruleSetId') || ''
    const requestedDraftMode = searchParams.get('mode') === 'draft'
    const [activeTab, setActiveTab] = useState('fasilitatif')
    const [searchQuery, setSearchQuery] = useState('')
    const [treeData, setTreeData] = useState([])
    const [loading, setLoading] = useState(true)
    // Gagal dimuat tidak boleh tampak sebagai "belum ada data".
    const [gagalMuat, setGagalMuat] = useState(false)
    const [ruleSet, setRuleSet] = useState(null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editMode, setEditMode] = useState(false)
    const [currentItem, setCurrentItem] = useState(null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const { toast } = useToast()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()
    const [formData, setFormData] = useState(EMPTY_JRA_FORM)

    // Fetch tree data
    const treeSeqRef = useRef(0)
    const fetchData = useCallback(async () => {
        const seq = ++treeSeqRef.current
        setLoading(true)
        try {
            const response = await api.get(`/api/jra`, { format: 'tree', tipe: activeTab, ruleSetId })
            if (seq !== treeSeqRef.current) return
            if (response.success) {
                setTreeData(response.data)
                setGagalMuat(false)
            } else {
                setGagalMuat(true)
            }
        } catch (error) {
            if (seq !== treeSeqRef.current) return
            console.error('Gagal memuat data JRA:', error)
            setGagalMuat(true)
        } finally {
            if (seq === treeSeqRef.current) setLoading(false)
        }
    }, [activeTab, ruleSetId])

    useEffect(() => {
        async function loadTree() {
            await fetchData()
        }
        void loadTree()
    }, [fetchData])

    useEffect(() => {
        let cancelled = false
        const loadRuleSet = async () => {
            try {
                const response = ruleSetId
                    ? await regulatoryRuleSetService.getById(ruleSetId)
                    : await regulatoryRuleSetService.getActive('jra')
                if (!cancelled) setRuleSet(response.data || null)
            } catch (error) {
                console.error('Gagal memuat versi JRA:', error)
                if (!cancelled) setRuleSet(null)
            }
        }
        void loadRuleSet()
        return () => { cancelled = true }
    }, [ruleSetId])

    const editable = Boolean(user?.role === 'super_admin' && ruleSetId && requestedDraftMode && ruleSet?.status === 'draft')

    const filteredData = useMemo(() => {
        return filterJraTree(treeData, searchQuery)
    }, [treeData, searchQuery])

    const parentOptions = useMemo(
        () => flattenTree(treeData, []).filter((node) => !currentItem || node.id !== currentItem.id),
        [treeData, currentItem],
    )

    const selectedParent = useMemo(
        () => parentOptions.find((node) => String(node.id) === formData.parentItemId),
        [parentOptions, formData.parentItemId],
    )

    const resetForm = () => {
        setFormData(EMPTY_JRA_FORM)
        setEditMode(false)
        setCurrentItem(null)
        setSaveError('')
    }

    // Handle save
    const handleSave = async () => {
        if (saving) return
        setSaving(true)
        setSaveError('')
        try {
            if (editMode && currentItem) {
                const response = await api.put(`/api/jra/items/${currentItem.id}`, {
                    uraian: formData.uraian,
                    retensiAktif: formData.retensiAktif,
                    retensiInaktif: formData.retensiInaktif,
                    keterangan: formData.keterangan,
                    kategori: formData.kategori,
                    activeMonths: formData.activeMonths === '' ? null : Number(formData.activeMonths),
                    inactiveMonths: formData.inactiveMonths === '' ? null : Number(formData.inactiveMonths),
                    calculationMode: formData.calculationMode,
                    dispositionCode: formData.dispositionCode,
                    triggerGuidance: formData.triggerGuidance || null,
                    sourcePage: formData.sourcePage ? Number(formData.sourcePage) : null,
                    isSelectable: formData.isSelectable,
                    ruleSetId,
                })
                if (response?.success === false) throw new Error(response.message || '')
                void fetchData()
            } else {
                const response = await api.post('/api/jra', {
                    ...formData,
                    parentItemId: undefined,
                    parentKode: selectedParent?.kode || null,
                    activeMonths: formData.activeMonths === '' ? null : Number(formData.activeMonths),
                    inactiveMonths: formData.inactiveMonths === '' ? null : Number(formData.inactiveMonths),
                    sourcePage: formData.sourcePage ? Number(formData.sourcePage) : null,
                    ruleSetId,
                    tipe: activeTab,
                    level: selectedParent ? Number(selectedParent.level || 0) + 1 : 0,
                })
                if (response?.success === false) throw new Error(response.message || '')
                void fetchData()
            }
            toast({ title: editMode ? 'JRA berhasil diperbarui' : 'JRA berhasil ditambahkan' })
            setDialogOpen(false)
            resetForm()
        } catch (error) {
            console.error(error)
            // Dialog tetap terbuka dengan alasan penolakan agar isian dapat diperbaiki.
            setSaveError(pesanGalat(error, 'JRA belum dapat disimpan. Coba lagi.'))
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
            uraian: node.uraian,
            retensiAktif: node.retensiAktif || '',
            retensiInaktif: node.retensiInaktif || '',
            keterangan: node.keterangan || '',
            parentKode: node.parentKode || '',
            parentItemId: '__root__',
            kategori: node.kategori || '',
            activeMonths: node.activeMonths ?? '',
            inactiveMonths: node.inactiveMonths ?? '',
            calculationMode: node.calculationMode || 'manual',
            dispositionCode: node.dispositionCode || 'manual_review',
            triggerGuidance: node.triggerGuidance || '',
            sourcePage: node.sourcePage || '',
            isSelectable: node.isSelectable !== false,
        })
        setDialogOpen(true)
    }

    const handleDelete = async (node) => {
        const setuju = await konfirmasi({
            judul: 'Nonaktifkan JRA?',
            pesan: `JRA "${node.kode} - ${node.uraian}" akan dinonaktifkan pada rancangan ini.`,
            aksi: 'Nonaktifkan',
            batal: 'Batal',
            berbahaya: true,
        })
        if (!setuju) return

        try {
            const response = await api.delete(`/api/jra/items/${node.id}?ruleSetId=${encodeURIComponent(ruleSetId)}`)
            if (response?.success === false) throw new Error(response.message || '')
            toast({ title: 'JRA berhasil dinonaktifkan' })
            void fetchData()
        } catch (error) {
            console.error(error)
            toast({
                variant: 'destructive',
                title: 'Gagal menonaktifkan JRA',
                description: pesanGalat(error, 'JRA belum dapat dinonaktifkan. Coba lagi.'),
            })
        }
    }

    const handleAddNew = () => {
        resetForm()
        setDialogOpen(true)
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <span className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg inline-flex">
                            <Clock className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        </span>
                        Jadwal Retensi Arsip (JRA)
                    </h1>
                    <p className="text-muted-foreground">
                        Master data jadwal retensi sesuai {ruleSet?.regulationNumber || 'versi aturan yang aktif'}
                    </p>
                </div>
                {editable && (
                    <Button onClick={handleAddNew} className="h-9 shadow-sm">
                        <Plus className="mr-2 h-4 w-4" />
                        Tambah JRA
                    </Button>
                )}
            </div>

            <Alert>
                {editable ? <GitBranch className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
                <AlertTitle>
                    {editable ? `Mengedit draft ${ruleSet?.version || ''}` : `Versi ${ruleSet?.version || 'aktif'} hanya-baca`}
                </AlertTitle>
                <AlertDescription className="gap-2 sm:flex sm:items-center sm:justify-between">
                    <div className="space-y-1">
                        <span className="block">{editable
                            ? 'Perubahan hanya memengaruhi draft ini. Jalankan validasi sebelum mengaktifkannya.'
                            : 'Versi yang telah diterbitkan tidak dapat diubah. Buat draft revisi melalui halaman Versi Aturan.'}</span>
                        {ruleSet?.metadata?.identifierSemantics && (
                            <span className="block text-xs text-muted-foreground">
                                Catatan identitas: {ruleSet.metadata.identifierSemantics}.
                            </span>
                        )}
                    </div>
                    <Button variant="outline" size="sm" asChild>
                        <Link to="/master/regulatory-rules?instrument=jra">Kelola versi aturan</Link>
                    </Button>
                </AlertDescription>
            </Alert>

            {/* Legend / Info Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="shadow-sm border-l-4 border-l-blue-400">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Retensi Aktif</CardTitle>
                        <div className="p-1.5 bg-blue-100 dark:bg-blue-500/15 rounded-full">
                            <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">Jangka waktu penyimpanan arsip di unit pengolah (arsip aktif).</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-orange-400">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Retensi Inaktif</CardTitle>
                        <div className="p-1.5 bg-orange-100 dark:bg-orange-500/15 rounded-full">
                            <Archive className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">Jangka waktu penyimpanan di pusat arsip (arsip inaktif).</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-indigo-400">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Permanen</CardTitle>
                        <div className="p-1.5 bg-indigo-100 dark:bg-indigo-500/15 rounded-full">
                            <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">Arsip bernilai guna abadi yang wajib dilestarikan.</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-red-400">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Musnah</CardTitle>
                        <div className="p-1.5 bg-red-100 dark:bg-red-500/15 rounded-full">
                            <Trash className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <p className="text-xs text-muted-foreground">Arsip yang dapat dimusnahkan setelah masa retensi habis.</p>
                    </CardContent>
                </Card>
            </div>

            {/* Main Content */}
            <Card className="shadow-sm border-border/60">
                <CardHeader className="pb-4 bg-muted/20">
                    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full sm:w-auto">
                            <TabsList className="bg-muted/50 p-1">
                                <TabsTrigger value="fasilitatif" className="gap-2">
                                    <FileText className="h-4 w-4" />
                                    Fasilitatif
                                </TabsTrigger>
                                <TabsTrigger value="substantif" className="gap-2">
                                    <FolderOpen className="h-4 w-4" />
                                    Substantif
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>

                        <div className="relative w-full sm:w-72 sm:max-w-full">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                aria-label="Cari kode atau uraian JRA"
                                placeholder="Cari kode atau uraian JRA..."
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
                        <GagalMuatDaftar judul="Daftar JRA gagal dimuat" onCobaLagi={fetchData} />
                    ) : filteredData.length === 0 ? (
                        <div className="text-center py-16 text-muted-foreground">
                            <div className="p-4 bg-muted/50 rounded-full w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                                <Search className="h-8 w-8 opacity-20" />
                            </div>
                            <h3 className="text-lg font-medium mb-1">Tidak ditemukan</h3>
                            <p className="text-sm opacity-80">{searchQuery ? 'Tidak ada data JRA yang cocok dengan pencarian' : 'Belum ada data JRA'}</p>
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

            <JraFormDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                editMode={editMode}
                activeTab={activeTab}
                formData={formData}
                setFormData={setFormData}
                parentOptions={parentOptions}
                saving={saving}
                saveError={saveError}
                onSave={handleSave}
            />

            {dialogKonfirmasi}
        </div>
    )
}
