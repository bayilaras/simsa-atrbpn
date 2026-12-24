import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, CheckCircle2, Circle } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import rangkaianService from '@/services/rangkaian.service'
import { TAHAP_ALUR, aksiUtama, daftarPeriksa, kalimatPosisi, tahapDilewati } from '@/lib/tahap-alur-surat'
import { cn } from '@/lib/utils'
import { AlasanDialog } from './AlasanDialog'
import { BerkaskanDialog } from './BerkaskanDialog'

const WARNA_TAHAP = {
    merah: 'border-red-600 bg-red-600 text-white',
    kuning: 'border-yellow-400 bg-yellow-400 text-yellow-950',
    jingga: 'border-amber-600 bg-amber-600 text-white',
    biru: 'border-blue-600 bg-blue-600 text-white',
    ungu: 'border-purple-600 bg-purple-600 text-white',
    hijau: 'border-emerald-600 bg-emerald-600 text-white',
}

const KETERANGAN = { lalu: 'sudah dilalui', kini: 'tahap saat ini', nanti: 'belum', lewati: 'tidak berlaku' }

/** Enam tahap siklus hidup surat. `tahap` 1–6; `dilewati` berisi nomor tahap yang tidak berlaku. */
export function StepperTahap({ tahap, dilewati = [], className }) {
    return (
        <ol aria-label="Tahap alur surat" className={cn('grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-6', className)}>
            {TAHAP_ALUR.map((item) => {
                const keadaan = dilewati.includes(item.nomor) && item.nomor !== tahap ? 'lewati'
                    : item.nomor < tahap ? 'lalu' : item.nomor === tahap ? 'kini' : 'nanti'
                return (
                    <li
                        key={item.kunci}
                        aria-current={keadaan === 'kini' ? 'step' : undefined}
                        data-keadaan={keadaan}
                        className="flex min-w-0 flex-col items-center gap-1 text-center"
                    >
                        <span
                            aria-hidden="true"
                            className={cn(
                                'flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-semibold',
                                keadaan === 'kini' && WARNA_TAHAP[item.warna],
                                keadaan === 'lalu' && 'border-emerald-600 text-emerald-700 dark:text-emerald-400',
                                keadaan === 'nanti' && 'border-muted-foreground/30 text-muted-foreground',
                                keadaan === 'lewati' && 'border-dashed border-muted-foreground/30 text-muted-foreground/60',
                            )}
                        >
                            {keadaan === 'lalu' ? <Check className="h-4 w-4" /> : item.nomor}
                        </span>
                        <span className={cn('text-xs leading-tight', keadaan === 'kini' ? 'font-semibold text-foreground' : 'text-muted-foreground', keadaan === 'lewati' && 'line-through')}>
                            {item.label}
                        </span>
                        <span className="sr-only">({KETERANGAN[keadaan]})</span>
                    </li>
                )
            })}
        </ol>
    )
}

/**
 * Kartu di atas detail surat: posisi surat pada enam tahap, siapa yang sedang
 * ditunggu, satu tombol utama sesuai peran dan keadaan, serta daftar periksa
 * kesiapan arsip. Tombol lain tetap berada di kepala halaman dan panel Alur
 * Surat. `aksi` memetakan kunci tombol ke fungsi halaman; `slotAksi`
 * mengganti tampilan tombol tertentu (mis. menu Tindak Lanjut).
 */
export function KartuTahapSurat({
    jenis, surat, alur = null, namaUnit = '', namaPenyetuju = '',
    bolehTandaiSelesai = false, bolehAjukan = false, penyetujuSaatIni = false,
    aksi = {}, slotAksi = {}, onAlurBerubah,
}) {
    const { toast } = useToast()
    const [dialog, setDialog] = useState(null)
    const posisi = kalimatPosisi({ jenis, surat, alur, namaUnit, namaPenyetuju })
    const utama = aksiUtama({ jenis, surat, alur, bolehTandaiSelesai, bolehAjukan, penyetujuSaatIni })
    const periksa = daftarPeriksa({ jenis, surat, alur })
    const rangkaian = alur?.rangkaian ?? null
    const jalankan = (kunci) => {
        if (kunci === 'arsipkan_berkas') setDialog('arsip')
        else if (kunci === 'tandai_alur_selesai') setDialog('selesai')
        else aksi[kunci]?.()
    }
    const tombol = (item, variant) => {
        if (!item) return null
        if (slotAksi[item.kunci]) return slotAksi[item.kunci]
        if (item.kunci === 'buka_arsip') {
            return (
                <Button asChild variant={variant}>
                    <Link to={`/arsip/detail/${encodeURIComponent(item.arsipId)}`}>{item.label}</Link>
                </Button>
            )
        }
        const tersedia = item.kunci === 'arsipkan_berkas' || item.kunci === 'tandai_alur_selesai' ? Boolean(rangkaian) : typeof aksi[item.kunci] === 'function'
        if (!tersedia) return null
        return <Button type="button" variant={variant} onClick={() => jalankan(item.kunci)}>{item.label}</Button>
    }
    const tombolUtama = tombol(utama, 'default')
    const tombolSekunder = tombol(utama?.sekunder, 'outline')

    return (
        <Card aria-label="Posisi surat dalam alur">
            <CardContent className="space-y-4 p-4 sm:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                            <span>Tahap {posisi.tahap}/{TAHAP_ALUR.length}: {posisi.label}</span>
                            {posisi.lewatBatas && (
                                <Badge variant="destructive" className="gap-1">
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />Lewat batas waktu
                                </Badge>
                            )}
                        </p>
                        <p className="break-words text-sm text-muted-foreground">{posisi.teks}</p>
                    </div>
                    {(tombolUtama || tombolSekunder) && (
                        <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label="Tindakan berikutnya">
                            {tombolUtama}
                            {tombolSekunder}
                        </div>
                    )}
                </div>
                <StepperTahap tahap={posisi.tahap} dilewati={tahapDilewati({ jenis, surat })} />
                {periksa.length > 0 && (
                    <ul aria-label="Daftar periksa kesiapan arsip" className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-sm">
                        {periksa.map((item) => (
                            <li key={item.kunci} className="flex items-center gap-1.5">
                                {item.terpenuhi
                                    ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                    : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                                <span className={item.terpenuhi ? '' : 'text-muted-foreground'}>{item.label}</span>
                                <span className="sr-only">{item.terpenuhi ? '(sudah)' : '(belum)'}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
            {dialog === 'arsip' && rangkaian && (
                <BerkaskanDialog
                    open onOpenChange={(value) => { if (!value) setDialog(null) }} rangkaian={rangkaian}
                    onBerhasil={() => { toast({ title: 'Berhasil', description: `Alur ${rangkaian.kode} tersimpan sebagai berkas arsip` }); onAlurBerubah?.() }}
                />
            )}
            {rangkaian && (
                <AlasanDialog
                    open={dialog === 'selesai'} onOpenChange={(value) => { if (!value) setDialog(null) }}
                    title="Tandai Alur Selesai" label="Catatan penyelesaian"
                    description="Menandai alur surat ini selesai ditangani. Tidak boleh ada disposisi terbuka atau surat keluar yang belum disetujui."
                    onSubmit={async (catatan) => {
                        await rangkaianService.tandaiSelesai(rangkaian.id, catatan)
                        toast({ title: 'Berhasil', description: 'Alur surat ditandai selesai' })
                        onAlurBerubah?.()
                    }}
                />
            )}
        </Card>
    )
}

/**
 * Keterangan jalur arsip untuk surat yang menjadi bagian dari alur surat:
 * surat seperti ini diarsipkan utuh bersama alurnya lewat Arsipkan Berkas,
 * bukan satu per satu. `alasanDitahan` dikirim server hanya kepada pengguna
 * yang tadinya dapat mengarsipkan surat ini sendiri.
 */
export function CatatanArsipAlur({ surat }) {
    const alur = surat?.alurArsip
    if (!alur || surat.isArchived) return null
    const teks = alur.alasanDitahan
        || (alur.sudahAdaBerkasArsip ? 'Surat ini sudah tersimpan dalam berkas arsip alur suratnya.' : '')
    if (!teks) return null
    return (
        <p role="note" data-catatan-arsip-alur className="rounded-md border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-900 dark:border-purple-500/30 dark:bg-purple-500/10 dark:text-purple-200">
            {teks}
            {surat.rangkaian?.id && (
                <>
                    {' '}
                    <Link className="font-medium underline" to={`/surat/lacak?rangkaian=${encodeURIComponent(surat.rangkaian.id)}`}>Buka Alur Surat</Link>
                </>
            )}
        </p>
    )
}

export default KartuTahapSurat
