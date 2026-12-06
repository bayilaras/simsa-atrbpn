import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ChevronRight, ChevronDown, Edit2, Trash2 } from 'lucide-react'

export function TreeNode({ node, level = 0, onEdit, onDelete, editable }) {
    const [isOpen, setIsOpen] = useState(level < 1)
    const hasChildren = node.children && node.children.length > 0

    return (
        <div className="select-none animate-in fade-in slide-in-from-left-2 duration-300">
            <div
                className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 py-3 px-3 border-b border-border/50 hover:bg-muted/50 group transition-all
          ${level === 0 ? 'bg-muted/30 font-semibold' : ''}`}
                style={{ paddingLeft: `${Math.min(level, 4) * 16 + 12}px` }}
            >
                <div className="flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-0">
                    <div className="w-5 flex justify-center shrink-0">
                        {hasChildren ? (
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-label={`${isOpen ? 'Ciutkan' : 'Buka'} sub-JRA ${node.kode}`}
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

                    <Badge variant="outline" className="font-mono text-xs shrink-0 bg-background/50">
                        {node.kode}
                    </Badge>

                    <span className="min-w-0 flex-1 text-sm break-words sm:truncate font-medium text-foreground/90" title={node.uraian}>
                        {node.uraian}
                    </span>
                </div>

                <div className="ml-auto flex flex-wrap items-center justify-end gap-2 shrink-0">
                    {node.retensiAktif && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/40 px-2 py-1 rounded">
                            <span className="w-2 h-2 rounded-full bg-blue-400 shrink-0"></span>
                            Aktif: {node.retensiAktif}
                        </div>
                    )}

                    {node.retensiInaktif && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/40 px-2 py-1 rounded">
                            <span className="w-2 h-2 rounded-full bg-orange-400 shrink-0"></span>
                            Inaktif: {node.retensiInaktif}
                        </div>
                    )}

                    {node.keterangan && node.keterangan !== '' && (
                        <Badge
                            variant="outline"
                            title={node.keterangan}
                            className={`max-w-44 text-xs sm:max-w-56 ${node.keterangan.toLowerCase().includes('permanen') ? 'border-indigo-200 dark:border-indigo-500/30 bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' : 'border-red-200 dark:border-red-500/30 bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300'}`}
                        >
                            <span className="truncate">{node.keterangan}</span>
                        </Badge>
                    )}

                    {editable && (
                        <div className="flex gap-1 shrink-0">
                            <Button variant="ghost" size="icon" aria-label={`Edit ${node.kode}`} className="h-7 w-7 hover:bg-blue-50 dark:hover:bg-blue-500/15 hover:text-blue-600 dark:hover:text-blue-400" onClick={() => onEdit(node)}>
                                <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button variant="ghost" size="icon" aria-label={`Nonaktifkan ${node.kode}`} className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={() => onDelete(node)}>
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                        </div>
                    )}
                </div>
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

export function JraFormDialog({
    open,
    onOpenChange,
    editMode,
    activeTab,
    formData,
    setFormData,
    parentOptions,
    saving,
    saveError,
    onSave,
}) {
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next) }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[720px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-xl">
                        <span className="p-1.5 bg-primary/10 rounded-md inline-flex">
                            <Edit2 className="h-5 w-5 text-primary" aria-hidden="true" />
                        </span>
                        {editMode ? 'Edit JRA' : 'Tambah JRA Baru'}
                    </DialogTitle>
                    <DialogDescription>
                        {editMode
                            ? 'Perbarui data jadwal retensi arsip'
                            : `Tambahkan JRA baru ke kategori ${activeTab}`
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
                            placeholder="Contoh: I.A.1"
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="uraian" className="sm:text-right font-medium">Uraian</Label>
                        <Input
                            id="uraian"
                            value={formData.uraian}
                            onChange={(e) => setFormData({ ...formData, uraian: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Deskripsi/Uraian jenis arsip"
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="retensiAktif" className="sm:text-right font-medium">Rumusan aktif</Label>
                        <Input
                            id="retensiAktif"
                            value={formData.retensiAktif}
                            onChange={(e) => setFormData({ ...formData, retensiAktif: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Teks resmi, mis. 2 tahun setelah serah terima"
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="retensiInaktif" className="sm:text-right font-medium">Rumusan inaktif</Label>
                        <Input
                            id="retensiInaktif"
                            value={formData.retensiInaktif}
                            onChange={(e) => setFormData({ ...formData, retensiInaktif: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Teks resmi, mis. 3 tahun"
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="calculationMode" className="sm:text-right font-medium">Mode hitung</Label>
                        <Select
                            value={formData.calculationMode}
                            onValueChange={(value) => setFormData({ ...formData, calculationMode: value })}
                        >
                            <SelectTrigger id="calculationMode" className="sm:col-span-3"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="duration">Durasi terstruktur</SelectItem>
                                <SelectItem value="manual">Manual / berbasis peristiwa atau kondisi</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="activeMonths" className="sm:text-right font-medium">Bulan aktif</Label>
                        <Input
                            id="activeMonths"
                            type="number"
                            min="0"
                            value={formData.activeMonths}
                            onChange={(e) => setFormData({ ...formData, activeMonths: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Kosong jika tidak dapat dihitung otomatis"
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="inactiveMonths" className="sm:text-right font-medium">Bulan inaktif</Label>
                        <Input
                            id="inactiveMonths"
                            type="number"
                            min="0"
                            value={formData.inactiveMonths}
                            onChange={(e) => setFormData({ ...formData, inactiveMonths: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Kosong jika memerlukan penilaian"
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-start sm:gap-4">
                        <Label htmlFor="triggerGuidance" className="sm:pt-2 sm:text-right font-medium">Pemicu retensi</Label>
                        <Textarea
                            id="triggerGuidance"
                            value={formData.triggerGuidance}
                            onChange={(e) => setFormData({ ...formData, triggerGuidance: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Peristiwa yang menandai proses selesai dan bukti yang wajib tersedia"
                            rows={2}
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="dispositionCode" className="sm:text-right font-medium">Keputusan terstruktur</Label>
                        <Select
                            value={formData.dispositionCode}
                            onValueChange={(value) => setFormData({ ...formData, dispositionCode: value })}
                        >
                            <SelectTrigger id="dispositionCode" className="sm:col-span-3"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="musnah">Musnah</SelectItem>
                                <SelectItem value="permanen">Permanen</SelectItem>
                                <SelectItem value="dinilai_kembali">Dinilai Kembali</SelectItem>
                                <SelectItem value="manual_review">Bersyarat / wajib appraisal</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-start sm:gap-4">
                        <Label htmlFor="keterangan" className="sm:pt-2 sm:text-right font-medium">Rumusan keputusan</Label>
                        <Textarea
                            id="keterangan"
                            value={formData.keterangan}
                            onChange={(e) => setFormData({ ...formData, keterangan: e.target.value })}
                            className="sm:col-span-3"
                            placeholder="Salin rumusan resmi lengkap, termasuk pengecualian"
                            rows={3}
                        />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="parentKode" className="sm:text-right font-medium">Induk</Label>
                        {editMode ? (
                            <Input id="parentKode" value={formData.parentKode || 'Root'} className="sm:col-span-3 font-mono" disabled />
                        ) : (
                            <Select value={formData.parentItemId} onValueChange={(value) => setFormData({ ...formData, parentItemId: value })}>
                                <SelectTrigger id="parentKode" className="sm:col-span-3"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="__root__">Tingkat teratas (tanpa induk)</SelectItem>
                                    {parentOptions.map((parent) => (
                                        <SelectItem key={parent.id} value={String(parent.id)}>{parent.kode} — {parent.uraian}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="kategori" className="sm:text-right font-medium">Kategori</Label>
                        <Input id="kategori" value={formData.kategori} onChange={(e) => setFormData({ ...formData, kategori: e.target.value })} className="sm:col-span-3" />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="sourcePage" className="sm:text-right font-medium">Halaman sumber</Label>
                        <Input id="sourcePage" type="number" min="1" value={formData.sourcePage} onChange={(e) => setFormData({ ...formData, sourcePage: e.target.value })} className="sm:col-span-3" />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4 sm:items-center sm:gap-4">
                        <Label htmlFor="isSelectable" className="sm:text-right font-medium">Dapat dipilih</Label>
                        <Select value={formData.isSelectable ? 'yes' : 'no'} onValueChange={(value) => setFormData({ ...formData, isSelectable: value === 'yes' })}>
                            <SelectTrigger id="isSelectable" className="sm:col-span-3"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="yes">Ya, jenis arsip</SelectItem>
                                <SelectItem value="no">Tidak, hanya simpul hierarki</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>

                <DialogFooter sticky>
                    {/* Di dalam footer yang menempel agar alasan penolakan terlihat tanpa menggulir. */}
                    {saveError && (
                        <p role="alert" className="min-w-full rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{saveError}</p>
                    )}
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        Batal
                    </Button>
                    <Button onClick={onSave} disabled={saving} className="bg-primary hover:bg-primary/90">
                        {saving ? 'Menyimpan…' : editMode ? 'Simpan Perubahan' : 'Simpan Data'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
