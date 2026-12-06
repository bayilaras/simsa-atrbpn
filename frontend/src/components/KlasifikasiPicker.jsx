import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import api from '@/services/api'
import { useAuth } from '@/context/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ChevronRight, Clock, FolderTree, Loader2, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { filterJraPickerItems, filterKlasifikasiPickerItems } from '@/lib/klasifikasi-picker-search'
import {
    catalogueLoadError,
    hasRuleItemId,
    isSameRuleItem,
    RESULT_PAGE_SIZE,
    ruleItemIdentity,
} from '@/components/klasifikasi-picker/klasifikasi-picker-helpers'
import {
    CatalogueLoadError,
    KlasifikasiItem,
    KlasifikasiJraRightPanel,
    KlasifikasiPickerFooter,
} from '@/components/klasifikasi-picker/KlasifikasiPickerPanels'

// Jumlah butir JRA yang dirender sekaligus di tab "Semua".
export const BATAS_JRA_SEMUA = 100

export function KlasifikasiPicker({ value, onChange, label = 'Pilih Klasifikasi Arsip', id, selectedClassification, selectedRetention, disabled = false }) {
    const { user } = useAuth()
    const canManageCatalogue = user?.role === 'super_admin'
    const [open, setOpen] = useState(false)
    const [activeTab, setActiveTab] = useState('all')
    const [allData, setAllData] = useState([])
    const [loading, setLoading] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [visibleResultLimit, setVisibleResultLimit] = useState(RESULT_PAGE_SIZE)
    const [selectedItem, setSelectedItem] = useState(null)
    const [error, setError] = useState(null)
    const [confirmedSelection, setConfirmedSelection] = useState(null)
    const classificationRequest = useRef(0)
    const suggestionRequest = useRef(0)
    const allJraRequest = useRef(0)
    const tabChoice = useRef(0)
    const displayedClassification = selectedClassification !== undefined ? selectedClassification
        : confirmedSelection?.classification?.kode === value ? confirmedSelection.classification : null
    const displayedRetention = selectedRetention !== undefined ? selectedRetention
        : confirmedSelection?.classification?.kode === value ? confirmedSelection.retention : null

    const [suggestedJRA, setSuggestedJRA] = useState([])
    const [jraMappings, setJraMappings] = useState([])
    const [allJRA, setAllJRA] = useState([])
    const [selectedJRA, setSelectedJRA] = useState(null)
    const [loadingSuggestions, setLoadingSuggestions] = useState(false)
    const [loadingAllJRA, setLoadingAllJRA] = useState(false)
    const [showJRAPanel, setShowJRAPanel] = useState(false)
    const [jraTab, setJraTab] = useState('suggested')
    const [jraSearchQuery, setJraSearchQuery] = useState('')
    const [jraErrors, setJraErrors] = useState({ suggested: null, all: null })
    const jraError = jraErrors[jraTab]
    const loadingJRA = jraTab === 'all' ? loadingAllJRA : loadingSuggestions
    const selectedCode = selectedItem?.kode
    const selectedIdentity = ruleItemIdentity(selectedItem)
    const classificationReady = hasRuleItemId(selectedItem) && allData.some(item => isSameRuleItem(item, selectedItem) && item.isSelectable !== false)
    const retentionReady = hasRuleItemId(selectedJRA) && selectedJRA.isSelectable !== false

    const fetchData = useCallback(async () => {
        const request = ++classificationRequest.current
        setLoading(true)
        setError(null)
        setAllData([])
        try {
            const result = await api.get('/api/klasifikasi', {}, { cache: 'no-cache' })
            if (request !== classificationRequest.current) return
            if (result.success && Array.isArray(result.data)) {
                setAllData(result.data)
                setSelectedItem(current => {
                    if (!current) return current
                    const matches = result.data.filter(item => item.isSelectable !== false && (hasRuleItemId(current)
                        ? isSameRuleItem(item, current)
                        : item.kode === current.kode
                            && (!current.tipe || item.tipe === current.tipe)
                            && (!current.organizationalScope || item.organizationalScope === current.organizationalScope)))
                    return matches.length === 1 ? matches[0] : current
                })
            } else {
                throw Object.assign(new Error('Gagal memuat data klasifikasi'), { data: result, status: 200 })
            }
        } catch (err) {
            if (request !== classificationRequest.current) return
            console.error('Error fetching klasifikasi:', err)
            setAllData([])
            setError(catalogueLoadError(err, 'Data klasifikasi belum dapat dimuat. Silakan coba lagi.'))
        } finally {
            if (request === classificationRequest.current) setLoading(false)
        }
    }, [])

    useEffect(() => {
        if (open) {
            fetchData()
        }
        return () => { classificationRequest.current += 1 }
    }, [fetchData, open])

    const fetchSuggestedJRA = useCallback(async (kode) => {
        const request = ++suggestionRequest.current
        const requestedTabChoice = tabChoice.current
        setLoadingSuggestions(true)
        setSuggestedJRA([])
        setJraMappings([])
        setShowJRAPanel(true)
        setJraErrors((previous) => ({ ...previous, suggested: null }))
        try {
            const result = await api.get(`/api/mapping/suggest-jra/${encodeURIComponent(kode)}`)
            if (request !== suggestionRequest.current) return
            if (result.success) {
                setSuggestedJRA(result.suggestedJRA || [])
                setJraMappings(result.mappings || [])
                setShowJRAPanel(true)
                if (requestedTabChoice === tabChoice.current) {
                    setJraTab(result.suggestedJRA?.length ? 'suggested' : 'all')
                }
            } else {
                throw Object.assign(new Error('Gagal memuat saran JRA'), { data: result, status: 200 })
            }
        } catch (err) {
            if (request !== suggestionRequest.current) return
            console.error('Error fetching JRA suggestions:', err)
            setJraErrors((previous) => ({ ...previous, suggested: catalogueLoadError(err, 'Saran jadwal retensi belum dapat dimuat. Silakan coba lagi.') }))
        } finally {
            if (request === suggestionRequest.current) setLoadingSuggestions(false)
        }
    }, [])

    useEffect(() => {
        if (open && selectedCode) fetchSuggestedJRA(selectedCode)
        return () => { suggestionRequest.current += 1 }
    }, [fetchSuggestedJRA, open, selectedCode, selectedIdentity])

    const fetchAllJRA = useCallback(async () => {
        const request = ++allJraRequest.current
        setLoadingAllJRA(true)
        setAllJRA([])
        setJraErrors((previous) => ({ ...previous, all: null }))
        try {
            const result = await api.get('/api/jra', {}, { cache: 'no-cache' })
            if (request !== allJraRequest.current) return
            if (result.success && Array.isArray(result.data)) {
                setAllJRA(result.data || [])
            } else {
                throw Object.assign(new Error('Gagal memuat JRA'), { data: result, status: 200 })
            }
        } catch (err) {
            if (request !== allJraRequest.current) return
            console.error('Error fetching all JRA:', err)
            setJraErrors((previous) => ({ ...previous, all: catalogueLoadError(err, 'Jadwal retensi belum dapat dimuat. Silakan coba lagi.') }))
        } finally {
            if (request === allJraRequest.current) setLoadingAllJRA(false)
        }
    }, [])

    useEffect(() => {
        if (open && jraTab === 'all') {
            fetchAllJRA()
        }
        return () => { allJraRequest.current += 1 }
    }, [fetchAllJRA, open, jraTab])

    const filteredData = useMemo(
        () => filterKlasifikasiPickerItems(allData, activeTab, searchQuery),
        [allData, activeTab, searchQuery],
    )
    const visibleData = useMemo(
        () => filteredData.slice(0, visibleResultLimit),
        [filteredData, visibleResultLimit],
    )

    const counts = useMemo(() => ({
        all: allData.length,
        fasilitatif: allData.filter(d => d.tipe === 'fasilitatif').length,
        substantif: allData.filter(d => d.tipe === 'substantif').length,
    }), [allData])

    const { groupedJRA, leafJRA } = useMemo(() => ({
        groupedJRA: suggestedJRA.filter(j => j.isSelectable === false),
        leafJRA: suggestedJRA.filter(j => j.isSelectable !== false),
    }), [suggestedJRA])

    const jraDisplayItems = useMemo(() => {
        const items = []
        const parentMap = new Map()
        for (const group of groupedJRA) {
            parentMap.set(group.kode, group)
        }
        const usedParents = new Set()
        const sortedLeaves = [...leafJRA].sort((a, b) => (a.kode || '').localeCompare(b.kode || ''))

        for (const leaf of sortedLeaves) {
            if (leaf.parentKode && parentMap.has(leaf.parentKode) && !usedParents.has(leaf.parentKode)) {
                usedParents.add(leaf.parentKode)
                items.push({ type: 'header', item: parentMap.get(leaf.parentKode) })
            }
            items.push({ type: 'leaf', item: leaf })
        }
        return items
    }, [groupedJRA, leafJRA])

    const filteredAllJRA = useMemo(() => {
        if (jraTab !== 'all') return []
        return filterJraPickerItems(allJRA, jraSearchQuery)
    }, [allJRA, jraTab, jraSearchQuery])

    const [jumlahJraTampil, setJumlahJraTampil] = useState(BATAS_JRA_SEMUA)
    const aturPencarianJra = (kata) => {
        setJraSearchQuery(kata)
        setJumlahJraTampil(BATAS_JRA_SEMUA)
    }
    const jraTampil = useMemo(() => filteredAllJRA.slice(0, jumlahJraTampil), [filteredAllJRA, jumlahJraTampil])
    const jraTersembunyi = filteredAllJRA.length - jraTampil.length

    const handleActiveTabChange = (nextTab) => {
        setActiveTab(nextTab)
        setSearchQuery('')
        setVisibleResultLimit(RESULT_PAGE_SIZE)
    }

    const handleSearchChange = (event) => {
        setSearchQuery(event.target.value)
        setVisibleResultLimit(RESULT_PAGE_SIZE)
    }

    const handleClearSearch = () => {
        setSearchQuery('')
        setVisibleResultLimit(RESULT_PAGE_SIZE)
    }

    const handleSelect = (item) => {
        if (disabled || item.isSelectable === false || isSameRuleItem(item, selectedItem)) return
        suggestionRequest.current += 1
        allJraRequest.current += 1
        tabChoice.current += 1
        setSelectedItem(item)
        setSelectedJRA(null)
        setLoadingAllJRA(false)
        setJraTab('suggested')
        aturPencarianJra('')
    }

    const canConfirm = classificationReady && retentionReady && !loading && !loadingJRA && !error && !jraError && !disabled

    const handleConfirm = () => {
        if (canConfirm) {
            onChange(selectedItem.kode, selectedItem, selectedJRA)
            setConfirmedSelection({ classification: selectedItem, retention: selectedJRA })
            handleOpenChange(false)
        }
    }

    const handleOpenChange = (nextOpen) => {
        if (nextOpen && disabled) return
        classificationRequest.current += 1
        suggestionRequest.current += 1
        allJraRequest.current += 1
        tabChoice.current += 1
        if (nextOpen) {
            setLoading(true)
            setError(null)
            setSelectedItem(displayedClassification)
            setSelectedJRA(displayedRetention)
            setSuggestedJRA([])
            setJraMappings([])
            setAllJRA([])
            setJraErrors({ suggested: null, all: null })
            setLoadingSuggestions(false)
            setLoadingAllJRA(false)
            setShowJRAPanel(Boolean(displayedClassification))
            setJraTab('suggested')
            aturPencarianJra('')
            setSearchQuery('')
            setVisibleResultLimit(RESULT_PAGE_SIZE)
        }
        setOpen(nextOpen)
    }

    const handleClear = (e) => {
        e?.stopPropagation()
        if (disabled) return
        suggestionRequest.current += 1
        allJraRequest.current += 1
        onChange('', null, null)
        setConfirmedSelection(null)
        setSelectedItem(null)
        setSelectedJRA(null)
        setSuggestedJRA([])
        setJraMappings([])
        setShowJRAPanel(false)
    }

    const handleClearAndClose = () => {
        if (disabled) return
        handleClear()
        handleOpenChange(false)
    }

    return (
        <>
            <div className="relative">
                <Button
                    id={id}
                    type="button"
                    variant="outline"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    disabled={disabled}
                    className={cn(
                        'group h-auto w-full justify-between px-3 py-2 text-left font-normal',
                        value && 'pr-20',
                        !value && 'text-muted-foreground',
                    )}
                    onClick={() => handleOpenChange(true)}
                >
                    {value ? (
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                            <Badge variant="secondary" className="font-mono text-xs shrink-0 h-6">
                                {value}
                            </Badge>
                            <div className="flex flex-col min-w-0">
                                <span className="truncate text-sm block">
                                    {displayedClassification?.jenis || 'Klasifikasi terpilih'}
                                </span>
                                {displayedRetention && (
                                    <span className="text-xs text-muted-foreground flex items-center gap-1 min-w-0">
                                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        <span className="truncate">JRA: {displayedRetention.kode} — Aktif: {displayedRetention.retensiAktif}, {displayedRetention.keterangan}</span>
                                    </span>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <FolderTree className="h-4 w-4 shrink-0" />
                            <span className="truncate">{label}</span>
                        </div>
                    )}
                    <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                </Button>
                {value && (
                    <button
                        type="button"
                        className="absolute right-9 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={handleClear}
                        disabled={disabled}
                        aria-label="Hapus klasifikasi yang dipilih"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogContent className="max-w-[95vw] sm:max-w-[95vw] md:max-w-5xl h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden sm:rounded-xl">
                    <div className="p-3 md:p-4 border-b bg-muted/30 shrink-0">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-3">
                            <DialogHeader className="text-left space-y-1">
                                <DialogTitle className="flex items-center gap-2 text-lg">
                                    <span className="bg-primary/10 p-1.5 rounded-lg hidden md:inline-flex">
                                        <FolderTree className="h-4 w-4 text-primary" aria-hidden="true" />
                                    </span>
                                    Pilih Klasifikasi & Retensi Arsip
                                </DialogTitle>
                                <DialogDescription className="text-xs hidden sm:block">
                                    Pilih klasifikasi, lalu pilih jadwal retensi yang sesuai dari saran yang muncul.
                                </DialogDescription>
                            </DialogHeader>

                            <div className="relative w-full md:w-[300px]">
                                <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                                <Input
                                    aria-label="Cari klasifikasi arsip"
                                    placeholder="Cari klasifikasi..."
                                    value={searchQuery}
                                    onChange={handleSearchChange}
                                    className="h-10 bg-background pl-8 pr-11 text-sm"
                                    autoFocus
                                />
                                {searchQuery && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-label="Hapus pencarian klasifikasi"
                                        className="absolute right-0 top-1/2 h-10 w-10 -translate-y-1/2 p-0 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                        onClick={handleClearSearch}
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                )}
                            </div>
                        </div>

                        <Tabs value={activeTab} onValueChange={handleActiveTabChange} className="w-full">
                            <TabsList className="grid w-full grid-cols-3 p-1 bg-muted/50 border">
                                <TabsTrigger value="all" className="text-xs px-2">
                                    <span className="truncate">Semua</span>
                                    <Badge variant="secondary" className="ml-1.5 hidden h-5 px-1.5 text-xs sm:inline-flex">{counts.all}</Badge>
                                </TabsTrigger>
                                <TabsTrigger value="fasilitatif" className="text-xs px-2">
                                    <span className="truncate">Fasilitatif</span>
                                    <Badge variant="secondary" className="ml-1.5 hidden h-5 bg-blue-100 px-1.5 text-xs text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 sm:inline-flex">{counts.fasilitatif}</Badge>
                                </TabsTrigger>
                                <TabsTrigger value="substantif" className="text-xs px-2">
                                    <span className="truncate">Substantif</span>
                                    <Badge variant="secondary" className="ml-1.5 hidden h-5 bg-emerald-100 px-1.5 text-xs text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 sm:inline-flex">{counts.substantif}</Badge>
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>

                    <div className="flex-1 overflow-hidden bg-muted/50 relative flex flex-col md:flex-row">
                        <div className={cn(
                            'overflow-auto p-2 md:p-3 scroll-smooth',
                            showJRAPanel && selectedItem ? 'md:w-1/2 md:border-r h-1/2 md:h-full border-b md:border-b-0' : 'w-full h-full',
                        )}>
                            {loading ? (
                                <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
                                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                    <p className="text-sm">Memuat data...</p>
                                </div>
                            ) : error ? (
                                <CatalogueLoadError error={error} onRetry={fetchData} canManageCatalogue={canManageCatalogue} />
                            ) : filteredData.length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground p-8 text-center opacity-70">
                                    <Search className="h-10 w-10 text-muted-foreground/30" />
                                    <p className="font-medium text-sm">Tidak ditemukan</p>
                                </div>
                            ) : (
                                <div className="space-y-1.5 pb-2">
                                    {visibleData.map((item) => (
                                        <KlasifikasiItem
                                            key={ruleItemIdentity(item)}
                                            item={item}
                                            isSelected={isSameRuleItem(selectedItem, item)}
                                            onSelect={handleSelect}
                                        />
                                    ))}
                                    {visibleData.length < filteredData.length && (
                                        <div className="flex flex-col items-center gap-2 py-3 text-center">
                                            <p className="text-xs text-muted-foreground" role="status">
                                                Menampilkan {visibleData.length} dari {filteredData.length} hasil.
                                            </p>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setVisibleResultLimit((limit) => limit + RESULT_PAGE_SIZE)}
                                            >
                                                Tampilkan lebih banyak
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {showJRAPanel && selectedItem && (
                            <KlasifikasiJraRightPanel
                                leafJRA={leafJRA}
                                jraMappings={jraMappings}
                                jraTab={jraTab}
                                onSwitchJraTab={(nextTab, markChoice) => {
                                    if (markChoice) tabChoice.current += 1
                                    setJraTab(nextTab)
                                }}
                                allJraCount={allJRA.length}
                                jraSearchQuery={jraSearchQuery}
                                onJraSearchChange={aturPencarianJra}
                                loadingJRA={loadingJRA}
                                jraError={jraError}
                                onRetryJra={() => (jraTab === 'all' ? fetchAllJRA() : fetchSuggestedJRA(selectedItem.kode))}
                                canManageCatalogue={canManageCatalogue}
                                jraDisplayItems={jraDisplayItems}
                                selectedJRA={selectedJRA}
                                disabled={disabled}
                                onSelectJRA={setSelectedJRA}
                                filteredAllJRA={filteredAllJRA}
                                jraTampil={jraTampil}
                                jraTersembunyi={jraTersembunyi}
                                batasJraSemua={BATAS_JRA_SEMUA}
                                onShowMoreJra={() => setJumlahJraTampil(jumlahJraTampil + BATAS_JRA_SEMUA)}
                            />
                        )}
                    </div>

                    <KlasifikasiPickerFooter
                        value={value}
                        selectedItem={selectedItem}
                        selectedJRA={selectedJRA}
                        disabled={disabled}
                        canConfirm={canConfirm}
                        onClearAndClose={handleClearAndClose}
                        onCancel={() => handleOpenChange(false)}
                        onConfirm={handleConfirm}
                    />
                </DialogContent>
            </Dialog>
        </>
    )
}

export default KlasifikasiPicker
