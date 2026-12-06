import { useState } from 'react'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker'
import { PESAN_ARSIP_TIDAK_DAPAT_DIUBAH } from '@/components/arsip/edit-arsip-form'
import { arsipService } from '@/services/arsip.service'

const EMPTY_SELECTION = {
    kode: '',
    classification: null,
    retention: null,
}

export function ArsipReconcileRulesDialog({
    open,
    onOpenChange,
    arsipId,
    kodeKlasifikasi,
    jraKode,
    onReconciled,
}) {
    const [reconcileSaving, jalankanRekonsiliasi] = useKunciSimpan()
    const [reconcileError, setReconcileError] = useState(null)
    const [reconcileReason, setReconcileReason] = useState('')
    const [ruleSelection, setRuleSelection] = useState(EMPTY_SELECTION)

    const handleRuleSelection = (kode, classification, retention) => {
        setRuleSelection({ kode, classification, retention })
        setReconcileError(null)
    }

    const submitReconciliation = async () => {
        const reason = reconcileReason.trim()
        if (!ruleSelection.classification?.id || !ruleSelection.retention?.id) {
            setReconcileError('Pilih butir klasifikasi dan JRA aktif.')
            return
        }
        if (reason.length < 10) {
            setReconcileError('Alasan rekonsiliasi minimal 10 karakter.')
            return
        }

        await jalankanRekonsiliasi(async () => {
            try {
                setReconcileError(null)
                const result = await arsipService.reconcileRules(arsipId, {
                    klasifikasiItemId: ruleSelection.classification.id,
                    jraItemId: ruleSelection.retention.id,
                    reason,
                })
                await onReconciled(result)
                onOpenChange(false)
            } catch (err) {
                setReconcileError(err?.status === 404
                    ? PESAN_ARSIP_TIDAK_DAPAT_DIUBAH
                    : err?.message || 'Gagal merekonsiliasi aturan arsip')
            }
        })
    }

    return (
        <Dialog open={open} onOpenChange={nextOpen => !reconcileSaving && onOpenChange(nextOpen)}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <RefreshCw className="h-5 w-5 text-emerald-600" />
                        Rekonsiliasi Klasifikasi & JRA
                    </DialogTitle>
                    <DialogDescription>
                        Pilih butir dari master aturan aktif. Sistem akan membuat revisi bukti baru; riwayat sebelumnya tetap tersimpan.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-5 py-2">
                    <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                        <p className="font-medium">Penetapan saat ini</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Klasifikasi <span className="font-mono font-medium text-foreground">{kodeKlasifikasi || '—'}</span>
                            {' · '}JRA <span className="font-mono font-medium text-foreground">{jraKode || '—'}</span>
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="arsip-detail-klasifikasi">Klasifikasi dan JRA aktif</Label>
                        <KlasifikasiPicker
                            id="arsip-detail-klasifikasi"
                            value={ruleSelection.kode}
                            selectedClassification={ruleSelection.classification}
                            selectedRetention={ruleSelection.retention}
                            disabled={reconcileSaving}
                            onChange={handleRuleSelection}
                            label="Pilih klasifikasi dan JRA aktif"
                        />
                        <p className="text-xs text-muted-foreground">
                            Pilihan hanya dapat disimpan jika klasifikasi dan butir JRA sama-sama dipilih.
                        </p>
                    </div>

                    {ruleSelection.classification && (
                        <div className="grid grid-cols-1 gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 sm:grid-cols-2 dark:border-emerald-800 dark:bg-emerald-500/10">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Klasifikasi baru</p>
                                <p className="mt-1 text-sm font-medium">
                                    <span className="mr-1 font-mono">{ruleSelection.classification.kode}</span>
                                    {ruleSelection.classification.jenis}
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">JRA baru</p>
                                {ruleSelection.retention ? (
                                    <>
                                        <p className="mt-1 text-sm font-medium">
                                            <span className="mr-1 font-mono">{ruleSelection.retention.kode}</span>
                                            {ruleSelection.retention.uraian}
                                        </p>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            Aktif {ruleSelection.retention.retensiAktif ?? '—'} · Inaktif {ruleSelection.retention.retensiInaktif ?? '—'} · {ruleSelection.retention.keterangan || '—'}
                                        </p>
                                    </>
                                ) : (
                                    <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">Belum dipilih</p>
                                )}
                            </div>
                        </div>
                    )}

                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-3">
                            <Label htmlFor="reconcile-reason">Alasan rekonsiliasi</Label>
                            <span className={`text-xs ${reconcileReason.trim().length >= 10 ? 'text-emerald-600' : 'text-muted-foreground'}`}>
                                {reconcileReason.trim().length}/10 minimum
                            </span>
                        </div>
                        <Textarea
                            id="reconcile-reason"
                            value={reconcileReason}
                            onChange={event => {
                                setReconcileReason(event.target.value)
                                setReconcileError(null)
                            }}
                            maxLength={2000}
                            rows={4}
                            placeholder="Contoh: Verifikasi ulang arsip lama menggunakan master klasifikasi dan JRA yang aktif."
                            disabled={reconcileSaving}
                        />
                    </div>

                    {reconcileError && (
                        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-500/10 dark:text-red-300">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{reconcileError}</span>
                        </div>
                    )}
                </div>

                <DialogFooter sticky>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={reconcileSaving}>
                        Batal
                    </Button>
                    <Button
                        onClick={submitReconciliation}
                        disabled={reconcileSaving || !ruleSelection.classification?.id || !ruleSelection.retention?.id || reconcileReason.trim().length < 10}
                    >
                        {reconcileSaving ? (
                            <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Menyimpan...</>
                        ) : (
                            <><CheckCircle2 className="mr-2 h-4 w-4" /> Simpan Revisi</>
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
