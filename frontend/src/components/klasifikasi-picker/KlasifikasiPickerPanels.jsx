import {
    Check, Clock, Folder, FolderTree, Info, Link as LinkIcon, Loader2, Search, Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { isSameRuleItem, ruleItemIdentity } from './klasifikasi-picker-helpers'

export function CatalogueLoadError({ error, onRetry, canManageCatalogue }) {
    return (
        <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-destructive">
            <Info className="h-8 w-8 shrink-0" aria-hidden="true" />
            <p className="text-sm font-medium">{error.message}</p>
            {error.catalogueNotReady && canManageCatalogue && (
                <a className="text-sm text-primary underline underline-offset-4" href="/master/regulatory-rules" target="_blank" rel="noopener noreferrer">
                    Kelola katalog (tab baru)
                </a>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>Coba Lagi</Button>
        </div>
    )
}

export function KlasifikasiItem({ item, isSelected, onSelect }) {
    return (
        <button
            type="button"
            disabled={item.isSelectable === false}
            aria-pressed={isSelected}
            onClick={() => onSelect(item)}
            className={cn(
                'flex w-full items-start gap-3 rounded-lg p-2.5 text-left transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                item.isSelectable === false ? 'cursor-not-allowed opacity-55' : 'cursor-pointer',
                'border border-transparent hover:border-primary/20 hover:bg-primary/5',
                isSelected ? 'bg-primary/10 border-primary/30 shadow-sm' : 'bg-card border-border/40',
            )}
        >
            <div className={cn(
                'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                isSelected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
            )}>
                <Folder className="w-4 h-4" />
            </div>

            <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                    <Badge
                        variant="outline"
                        className={cn(
                            'font-mono text-xs font-semibold h-6 px-2',
                            isSelected ? 'bg-primary/20 text-primary border-primary/30' : 'bg-muted border-border text-foreground',
                        )}
                    >
                        {item.kode}
                    </Badge>
                    <Badge
                        variant="secondary"
                        className={cn(
                            'text-xs h-5 px-1.5',
                            item.tipe === 'fasilitatif' ? 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300' : 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                        )}
                    >
                        {item.tipe === 'fasilitatif' ? 'Fasilitatif' : 'Substantif'}
                    </Badge>
                    <Badge variant="outline" className="h-5 px-1.5 text-xs">
                        {item.organizationalScope === 'kanwil' ? 'Kanwil' : item.organizationalScope === 'kantah' ? 'Kantah' : 'Kementerian'}
                    </Badge>
                    {item.version && <span className="text-xs text-muted-foreground">Versi {item.version}</span>}
                </div>
                <p className={cn(
                    'text-sm font-medium leading-tight',
                    isSelected ? 'text-primary' : 'text-foreground',
                )}>
                    {item.jenis}
                </p>
                {item.kategori && item.kategori !== '-' && item.kategori !== item.jenis && (
                    <p className={cn(
                        'text-xs mt-0.5 font-medium leading-tight',
                        isSelected ? 'text-primary/80' : 'text-amber-700 dark:text-amber-300',
                    )}>
                        {item.kategori}
                    </p>
                )}
                {item.keterangan && item.keterangan !== '-' && (
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2 leading-relaxed">
                        {item.keterangan}
                    </p>
                )}
                {item.parentKode && (
                    <p className="text-xs text-muted-foreground/80 mt-0.5 flex items-center gap-1">
                        <FolderTree className="h-3 w-3 shrink-0" />
                        Induk: {item.parentKode}
                    </p>
                )}
            </div>

            {isSelected && (
                <div className="bg-primary text-primary-foreground rounded-full p-1 shrink-0 mt-0.5">
                    <Check className="w-3 h-3" />
                </div>
            )}
        </button>
    )
}

function JRAGroupHeader({ item }) {
    return (
        <div className="mt-1.5 first:mt-0 mb-0.5">
            <div className="flex items-center gap-1.5 px-2 py-1 bg-amber-50/80 dark:bg-amber-500/15 rounded border border-amber-200/60 dark:border-amber-500/30">
                <Folder className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
                <Badge variant="outline" className="h-5 border-amber-300 dark:border-amber-500/40 bg-card/50 px-1.5 font-mono text-xs text-amber-800 dark:text-amber-300">
                    {item.kode}
                </Badge>
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">{item.uraian}</span>
            </div>
        </div>
    )
}

function JRAItem({ item, isSelected, onSelect }) {
    const triggerGuidance = typeof item.triggerGuidance === 'string'
        ? item.triggerGuidance.split(';')
            .map((part) => part.trim())
            .filter((part) => part && !/^Rujukan\s+sumber\s*:/i.test(part))
            .join('; ')
        : ''

    return (
        <button
            type="button"
            disabled={item.isSelectable === false}
            aria-pressed={isSelected}
            onClick={() => onSelect(item)}
            className={cn(
                'mb-1 flex w-full items-start gap-2 rounded-md p-2 text-left text-xs transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                item.isSelectable === false ? 'cursor-not-allowed opacity-55' : 'cursor-pointer',
                'border border-transparent hover:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/15',
                isSelected ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-500/40 shadow-sm' : 'bg-card border-border/30',
            )}
        >
            <div className={cn(
                'w-4 h-4 rounded flex items-center justify-center shrink-0 mt-0.5',
                isSelected ? 'bg-amber-500 text-white' : 'bg-muted text-muted-foreground',
            )}>
                {isSelected ? <Check className="w-2.5 h-2.5" /> : <Clock className="w-2.5 h-2.5" />}
            </div>
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 mb-0.5">
                    <Badge variant="outline" className="h-5 bg-card/50 px-1.5 font-mono text-xs shrink-0">
                        {item.kode}
                    </Badge>
                    <p className="text-xs font-medium leading-tight flex-1 break-words">{item.uraian}</p>
                </div>

                <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="flex items-center gap-0.5">
                        <span className="opacity-70">Aktif:</span>
                        <span className="font-medium text-foreground">{item.retensiAktif}</span>
                    </span>
                    <span className="flex items-center gap-0.5">
                        <span className="opacity-70">Inaktif:</span>
                        <span className="font-medium text-foreground">{item.retensiInaktif}</span>
                    </span>
                    <span className="flex items-center gap-0.5">
                        <span className="opacity-70">Nasib:</span>
                        <span className={cn(
                            'font-medium',
                            item.keterangan?.toLowerCase().includes('permanen') ? 'text-red-600 dark:text-red-400 font-bold' : 'text-foreground',
                        )}>{item.keterangan}</span>
                    </span>
                    <span>Mode: <b className="text-foreground">{item.calculationMode === 'duration' ? 'terstruktur' : 'appraisal'}</b></span>
                </div>
                {triggerGuidance && (
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">Pemicu: {triggerGuidance}</p>
                )}
            </div>
        </button>
    )
}

export function KlasifikasiJraRightPanel({
    leafJRA,
    jraMappings,
    jraTab,
    onSwitchJraTab,
    allJraCount,
    jraSearchQuery,
    onJraSearchChange,
    loadingJRA,
    jraError,
    onRetryJra,
    canManageCatalogue,
    jraDisplayItems,
    selectedJRA,
    disabled,
    onSelectJRA,
    filteredAllJRA,
    jraTampil,
    jraTersembunyi,
    batasJraSemua,
    onShowMoreJra,
}) {
    return (
        <div className="overflow-auto bg-amber-50/30 dark:bg-amber-500/5 md:w-1/2 h-1/2 md:h-full flex flex-col">
            <div className="p-2.5 border-b border-amber-200/60 dark:border-amber-500/20 bg-amber-50/90 dark:bg-card/95 sticky top-0 z-10 backdrop-blur-sm">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                    <h3 className="text-xs font-semibold flex items-center gap-1.5 text-amber-900 dark:text-amber-300">
                        <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                        Saran Jadwal Retensi
                    </h3>
                    <Badge variant="outline" className="h-5 border-amber-300 dark:border-amber-500/40 bg-amber-100 dark:bg-amber-500/15 px-1.5 text-xs text-amber-800 dark:text-amber-300">
                        {leafJRA.length} item
                    </Badge>
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300/80 mb-1 leading-tight line-clamp-1">
                    Pilih jadwal sesuai masa simpan arsip.
                </p>
                {jraMappings.length > 0 && (
                    <div className="space-y-0.5">
                        {jraMappings.map((m, i) => (
                            <div key={i} className="bg-amber-100/50 dark:bg-amber-500/15 border border-amber-200/50 dark:border-amber-500/30 rounded px-2 py-1 text-xs">
                                <div className="flex items-center gap-1.5">
                                    <LinkIcon className="h-3 w-3 text-amber-700 dark:text-amber-300 shrink-0" />
                                    <span className="font-semibold text-amber-800 dark:text-amber-300">Area: {m.tema}</span>
                                </div>
                                {m.keterangan && (
                                    <p className="text-amber-700 dark:text-amber-300/80 mt-0.5 ml-[18px] leading-tight line-clamp-1">{m.keterangan}</p>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div className="px-3 py-2 border-b bg-amber-50/30 dark:bg-amber-500/5 flex flex-col gap-2 shrink-0">
                <div className="flex items-center bg-muted/50 p-1 rounded-lg border">
                    <button
                        type="button"
                        aria-pressed={jraTab === 'suggested'}
                        className={cn(
                            'min-h-10 flex-1 rounded-md px-2 py-1 text-xs font-medium transition-all',
                            jraTab === 'suggested'
                                ? 'bg-card shadow text-amber-900 dark:text-amber-300'
                                : 'text-muted-foreground hover:text-foreground',
                        )}
                        onClick={() => onSwitchJraTab('suggested', true)}
                    >
                        Disarankan ({leafJRA.length})
                    </button>
                    <button
                        type="button"
                        aria-pressed={jraTab === 'all'}
                        className={cn(
                            'min-h-10 flex-1 rounded-md px-2 py-1 text-xs font-medium transition-all',
                            jraTab === 'all'
                                ? 'bg-card shadow text-amber-900 dark:text-amber-300'
                                : 'text-muted-foreground hover:text-foreground',
                        )}
                        onClick={() => onSwitchJraTab('all', true)}
                    >
                        Semua ({allJraCount || '...'})
                    </button>
                </div>

                {jraTab === 'all' && (
                    <div className="relative">
                        <Search aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
                        <Input
                            aria-label="Cari jadwal retensi arsip"
                            placeholder="Cari JRA..."
                            value={jraSearchQuery}
                            onChange={(e) => onJraSearchChange(e.target.value)}
                            className="h-10 bg-card pl-8 text-xs"
                        />
                    </div>
                )}
            </div>

            <div className="p-2 md:p-3 overflow-auto flex-1">
                {loadingJRA ? (
                    <div className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground">
                        <Loader2 className="h-6 w-6 animate-spin text-amber-600" />
                        <p className="text-xs">Memuat data...</p>
                    </div>
                ) : jraError ? (
                    <CatalogueLoadError
                        error={jraError}
                        onRetry={onRetryJra}
                        canManageCatalogue={canManageCatalogue}
                    />
                ) : jraTab === 'suggested' ? (
                    leafJRA.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground">
                            <Info className="h-6 w-6 text-muted-foreground/40" />
                            <p className="text-xs text-center">Tidak ada saran retensi berdasarkan mapping.</p>
                            <Button size="sm" variant="outline" className="h-7 text-xs mt-2" onClick={() => onSwitchJraTab('all', false)}>
                                Lihat Semua JRA
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-1">
                            {jraDisplayItems.map((entry) => (
                                entry.type === 'header' ? (
                                    <JRAGroupHeader key={ruleItemIdentity(entry.item)} item={entry.item} />
                                ) : (
                                    <JRAItem
                                        key={ruleItemIdentity(entry.item)}
                                        item={entry.item}
                                        isSelected={isSameRuleItem(selectedJRA, entry.item)}
                                        onSelect={item => { if (!disabled && item.isSelectable !== false) onSelectJRA(item) }}
                                    />
                                )
                            ))}
                        </div>
                    )
                ) : (
                    <div className="space-y-1">
                        {filteredAllJRA.length === 0 ? (
                            <div className="text-center py-8 text-xs text-muted-foreground">
                                Tidak ditemukan
                            </div>
                        ) : (
                            <>
                                {jraTampil.map((item) => (
                                    <JRAItem
                                        key={ruleItemIdentity(item)}
                                        item={item}
                                        isSelected={isSameRuleItem(selectedJRA, item)}
                                        onSelect={item => { if (!disabled && item.isSelectable !== false) onSelectJRA(item) }}
                                    />
                                ))}
                                {jraTersembunyi > 0 && (
                                    <div className="space-y-2 py-3 text-center">
                                        <p className="text-xs text-muted-foreground">
                                            Menampilkan {jraTampil.length} dari {filteredAllJRA.length} butir. Ketik kata pencarian untuk mempersempit.
                                        </p>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={onShowMoreJra}
                                        >
                                            Tampilkan {Math.min(batasJraSemua, jraTersembunyi)} butir berikutnya
                                        </Button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}

export function KlasifikasiPickerFooter({
    value,
    selectedItem,
    selectedJRA,
    disabled,
    canConfirm,
    onClearAndClose,
    onCancel,
    onConfirm,
}) {
    return (
        <div className="px-3 py-2 border-t bg-background shrink-0 z-10 shadow-[0_-4px_10px_-4px_rgba(0,0,0,0.05)]">
            {selectedItem && (
                <div className="bg-primary/5 border border-primary/20 rounded-md p-2 mb-2 transition-all">
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-start gap-2">
                            <div className="bg-primary/10 p-1 rounded shrink-0 mt-0.5">
                                <Folder className="h-3.5 w-3.5 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 mb-0.5">
                                    <Badge className="h-5 px-1.5 font-mono text-xs">{selectedItem.kode}</Badge>
                                    <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                                        {selectedItem.tipe === 'fasilitatif' ? 'Fasilitatif' : 'Substantif'}
                                    </span>
                                </div>
                                <p className="font-semibold text-xs text-foreground line-clamp-1 leading-tight">{selectedItem.jenis}</p>
                            </div>
                        </div>

                        {selectedJRA && (
                            <div className="flex items-start gap-2 pt-1.5 border-t border-primary/10">
                                <div className="bg-amber-100 dark:bg-amber-500/15 p-1 rounded shrink-0 mt-0.5">
                                    <Clock className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 mb-0.5">
                                        <span className="text-xs font-bold text-amber-800 dark:text-amber-300">Jadwal Retensi:</span>
                                        <Badge variant="outline" className="h-5 border-amber-200 dark:border-amber-500/30 bg-card px-1.5 font-mono text-xs text-amber-800 dark:text-amber-300">{selectedJRA.kode}</Badge>
                                    </div>
                                    <div className="flex flex-wrap gap-x-3 text-xs leading-tight text-muted-foreground">
                                        <span>Aktif: <b className="text-foreground">{selectedJRA.retensiAktif}</b></span>
                                        <span>Inaktif: <b className="text-foreground">{selectedJRA.retensiInaktif}</b></span>
                                        <span>Nasib: <b className={cn(
                                            'text-foreground',
                                            selectedJRA.keterangan?.toLowerCase().includes('permanen') ? 'text-red-600 dark:text-red-400' : '',
                                        )}>{selectedJRA.keterangan}</b></span>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {selectedItem && !selectedJRA && (
                <p className="px-1 text-xs text-amber-700 dark:text-amber-300" role="status">
                    Pilih satu butir JRA untuk melengkapi pasangan klasifikasi. Rekomendasi yang tampil hanya bantuan dan tetap harus Anda konfirmasi.
                </p>
            )}

            <DialogFooter className="w-full flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="w-full sm:w-auto">
                    {(value || selectedItem) && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={onClearAndClose}
                            disabled={disabled}
                            className="min-h-11 w-full px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto md:text-sm"
                        >
                            <Trash2 className="h-4 w-4 mr-1.5" />
                            Hapus Pilihan
                        </Button>
                    )}
                </div>

                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
                    <Button type="button" variant="outline" onClick={onCancel} className="min-h-11 text-xs md:text-sm">
                        Batal
                    </Button>
                    <Button
                        type="button"
                        onClick={onConfirm}
                        disabled={!canConfirm}
                        title={!selectedItem ? 'Pilih klasifikasi arsip' : !selectedJRA ? 'Pilih dan konfirmasi JRA' : 'Gunakan pasangan klasifikasi dan JRA ini'}
                        className="min-h-11 text-xs font-medium shadow-sm sm:min-w-[100px] md:text-sm"
                    >
                        <Check className="mr-2 h-4 w-4" />
                        Pilih
                    </Button>
                </div>
            </DialogFooter>
        </div>
    )
}
