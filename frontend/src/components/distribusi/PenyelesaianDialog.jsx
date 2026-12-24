import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, ClipboardCheck, Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import distributionService from '@/services/distribution.service'
import { pesanGalat } from '@/lib/pesan-galat'

/** Penyelesaian disposisi (§5): surat keluar approved milik unit di rangkaian yang sama, atau catatan ≥10. */
export function PenyelesaianDialog({ open, onOpenChange, distribusi, unitKerjaId, onSelesai }) {
    const [loading, jalankanSimpan] = useKunciSimpan()
    return (
        <Dialog open={open} onOpenChange={(value) => !loading && onOpenChange(value)}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5" aria-hidden="true" />Penyelesaian Disposisi</DialogTitle>
                    <DialogDescription>Pilih surat keluar penyelesaian yang sudah disetujui, atau tulis catatan penyelesaian.</DialogDescription>
                </DialogHeader>
                {open && distribusi && (
                    <PenyelesaianIsi
                        key={`${distribusi.id}:${unitKerjaId || ''}`}
                        distribusi={distribusi}
                        unitKerjaId={unitKerjaId}
                        loading={loading}
                        jalankanSimpan={jalankanSimpan}
                        onOpenChange={onOpenChange}
                        onSelesai={onSelesai}
                    />
                )}
            </DialogContent>
        </Dialog>
    )
}

function PenyelesaianIsi({ distribusi, unitKerjaId, loading, jalankanSimpan, onOpenChange, onSelesai }) {
    const { toast } = useToast()
    const [revisiKandidat, setRevisiKandidat] = useState(0)
    const requestKey = `${distribusi.id}:${unitKerjaId || ''}:${revisiKandidat}`
    const [hasilKandidat, setHasilKandidat] = useState({ key: '', rows: [], gagal: false })
    const [pilihan, setPilihan] = useState('')
    const [catatan, setCatatan] = useState('')

    useEffect(() => {
        let aktif = true
        distributionService.getKandidatPenyelesaian(distribusi.id, unitKerjaId)
            .then((rows) => {
                if (aktif) {
                    setHasilKandidat({
                        key: requestKey,
                        rows: Array.isArray(rows) ? rows : [],
                        gagal: false,
                    })
                }
            })
            .catch(() => {
                if (aktif) {
                    setHasilKandidat({ key: requestKey, rows: [], gagal: true })
                }
            })
        return () => { aktif = false }
    }, [distribusi.id, unitKerjaId, requestKey])

    const memuatKandidat = hasilKandidat.key !== requestKey
    const kandidatGagal = !memuatKandidat && hasilKandidat.gagal
    const kandidat = memuatKandidat ? [] : hasilKandidat.rows
    const siap = pilihan === 'catatan' ? catatan.trim().length >= 10 : Boolean(pilihan)
    const cobaMuatKandidat = useCallback(() => setRevisiKandidat(v => v + 1), [])

    const simpan = async () => {
        await jalankanSimpan(async () => {
            try {
                await distributionService.process(distribusi.id, unitKerjaId, pilihan === 'catatan'
                    ? { catatanPenyelesaian: catatan.trim() }
                    : { penyelesaianSuratKeluarId: pilihan })
                toast({ title: 'Berhasil', description: 'Disposisi diselesaikan' })
                onOpenChange(false)
                onSelesai?.()
            } catch (error) {
                toast({ title: 'Gagal', description: pesanGalat(error, 'Gagal menyelesaikan disposisi'), variant: 'destructive' })
            }
        })
    }

    return (
        <>
            <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Bukti penyelesaian</legend>
                {memuatKandidat ? (
                    <p role="status" className="text-sm text-muted-foreground">Memuat daftar surat keluar…</p>
                ) : kandidatGagal ? (
                    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Daftar surat keluar gagal dimuat.</span>
                        <Button type="button" variant="outline" size="sm" className="h-7" onClick={cobaMuatKandidat}>Coba lagi</Button>
                    </div>
                ) : kandidat.length === 0 && (
                    <p className="text-sm text-muted-foreground">Belum ada surat keluar disetujui milik unit Anda di alur surat ini.</p>
                )}
                {kandidat.map((sk) => (
                    <label key={sk.id} className="flex items-start gap-2 rounded-md border p-2 text-sm">
                        <input type="radio" name="penyelesaian" value={sk.id} checked={pilihan === sk.id} onChange={() => setPilihan(sk.id)} />
                        <span>{sk.nomorSurat || 'Tanpa nomor'} — {sk.perihal}</span>
                    </label>
                ))}
                <label className="flex items-start gap-2 rounded-md border p-2 text-sm">
                    <input type="radio" name="penyelesaian" value="catatan" checked={pilihan === 'catatan'} onChange={() => setPilihan('catatan')} />
                    <span>Catatan penyelesaian (tanpa surat keluar)</span>
                </label>
                {pilihan === 'catatan' && (
                    <div className="space-y-1">
                        <Textarea aria-label="Isi catatan penyelesaian" value={catatan} onChange={(event) => setCatatan(event.target.value)} rows={4} />
                        <p className="text-xs text-muted-foreground">Minimal 10 karakter.</p>
                    </div>
                )}
            </fieldset>
            <DialogFooter>
                <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>Batal</Button>
                <Button onClick={simpan} disabled={!siap || loading}>
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                    Simpan Penyelesaian
                </Button>
            </DialogFooter>
        </>
    )
}
