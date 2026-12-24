import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, ExternalLink, EyeOff, Loader2, Plus, Trash2, Waypoints } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { TambahTautanDosirDialog } from '@/components/dosir/TambahTautanDosirDialog'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { useToast } from '@/hooks/use-toast'
import { formatTanggalSingkat } from '@/lib/format-tanggal'
import { LABEL_STATUS_RANGKAIAN } from '@/lib/lacak-labels'
import { pesanGalat } from '@/lib/pesan-galat'
import dosirService from '@/services/dosir.service'

const tautanAlurSurat = (id) => `/surat/lacak?rangkaian=${encodeURIComponent(id)}`
const tautanBerkasArsip = (id) => `/arsip/detail/${encodeURIComponent(id)}`

const KONFIGURASI = {
    rangkaian: {
        judul: 'Alur Surat',
        ikon: Waypoints,
        warna: 'text-violet-700 dark:text-violet-300',
        tombolTambah: 'Tautkan Alur Surat',
        memuat: 'Memuat alur surat...',
        gagalMuat: 'Daftar alur surat belum dapat dimuat.',
        kosong: 'Belum ada alur surat yang ditautkan ke dosir ini.',
        tersamar: 'Anda tidak memiliki hak baca atas alur surat ini.',
        labelBuka: 'Buka alur surat',
        labelLepas: 'Lepas alur surat dari dosir',
        judulLepas: 'Lepas alur surat dari dosir?',
        pesanLepas: (nama) => `Alur surat${nama ? ` ${nama}` : ''} hanya dilepas dari dosir ini. Alur surat dan surat di dalamnya tidak dihapus.`,
        berhasilTambah: 'Alur surat ditautkan ke dosir',
        berhasilLepas: 'Alur surat dilepas dari dosir',
        gagalLepas: 'Alur surat gagal dilepas dari dosir',
        gagalLepasRincian: 'Alur surat belum dapat dilepas dari dosir. Silakan coba lagi.',
        muat: (dosirId) => dosirService.listRangkaian(dosirId),
        lepas: (dosirId, id) => dosirService.removeRangkaian(dosirId, id),
        nama: (baris) => baris.kode,
        tujuan: (baris) => tautanAlurSurat(baris.id),
    },
    arsip: {
        judul: 'Berkas Arsip',
        ikon: Archive,
        warna: 'text-amber-700 dark:text-amber-300',
        tombolTambah: 'Tautkan Berkas Arsip',
        memuat: 'Memuat berkas arsip...',
        gagalMuat: 'Daftar berkas arsip belum dapat dimuat.',
        kosong: 'Belum ada berkas arsip yang ditautkan ke dosir ini.',
        tersamar: 'Anda tidak memiliki hak baca atas berkas arsip ini.',
        labelBuka: 'Buka berkas arsip',
        labelLepas: 'Lepas berkas arsip dari dosir',
        judulLepas: 'Lepas berkas arsip dari dosir?',
        pesanLepas: (nama) => `Berkas arsip${nama ? ` ${nama}` : ''} hanya dilepas dari dosir ini. Berkas arsipnya tidak dihapus.`,
        berhasilTambah: 'Berkas arsip ditautkan ke dosir',
        berhasilLepas: 'Berkas arsip dilepas dari dosir',
        gagalLepas: 'Berkas arsip gagal dilepas dari dosir',
        gagalLepasRincian: 'Berkas arsip belum dapat dilepas dari dosir. Silakan coba lagi.',
        muat: (dosirId) => dosirService.listArsip(dosirId),
        lepas: (dosirId, id) => dosirService.removeArsip(dosirId, id),
        nama: (baris) => baris.nomorBerkas || baris.uraianBerkas,
        tujuan: (baris) => tautanBerkasArsip(baris.id),
    },
}

function RincianAlurSurat({ baris }) {
    return (
        <>
            <p className="font-semibold text-foreground break-words">{baris.judul || baris.kode}</p>
            <p className="mt-1 text-sm text-muted-foreground break-words">
                {[baris.kode, LABEL_STATUS_RANGKAIAN[baris.status] || baris.status, baris.unitPengolahNama && `Unit pengolah: ${baris.unitPengolahNama}`]
                    .filter(Boolean).join(' • ')}
            </p>
            {baris.arsipId && (
                <p className="mt-1 text-sm text-muted-foreground break-words">
                    Berkas arsip:{' '}
                    <Link to={tautanBerkasArsip(baris.arsipId)} className="font-medium text-primary underline-offset-4 hover:underline">
                        {baris.nomorBerkas || 'Buka berkas arsip'}
                    </Link>
                </p>
            )}
        </>
    )
}

function RincianBerkasArsip({ baris }) {
    const lokasi = baris.lokasiSimpan ? [baris.lokasiSimpan.kode, baris.lokasiSimpan.nama].filter(Boolean).join(' – ') : ''
    return (
        <>
            <p className="font-semibold text-foreground break-words">{baris.uraianBerkas || 'Tanpa uraian'}</p>
            <p className="mt-1 text-sm text-muted-foreground break-words">
                {[`No. berkas: ${baris.nomorBerkas || '-'}`, baris.tahun && `Tahun ${baris.tahun}`, baris.kodeKlasifikasi].filter(Boolean).join(' • ')}
            </p>
            {lokasi && <p className="mt-1 text-sm text-muted-foreground break-words">Lokasi simpan: {lokasi}</p>}
            {baris.rangkaianId && (
                <p className="mt-1 text-sm text-muted-foreground">
                    <Link to={tautanAlurSurat(baris.rangkaianId)} className="font-medium text-primary underline-offset-4 hover:underline">
                        Lihat alur surat asal berkas ini
                    </Link>
                </p>
            )}
        </>
    )
}

/**
 * Daftar alur surat (`jenis="rangkaian"`) atau berkas arsip (`jenis="arsip"`) yang
 * ditautkan ke dosir. Tautan tidak memberi hak baca: baris yang tidak boleh dibaca
 * pengguna datang dari server sebagai baris tersamar tanpa pengenal.
 * Data dimuat saat bagian ini dipasang, jadi halaman dosir tidak menunggunya.
 */
export function TautanDosirSection({ dosir, jenis, bolehUbah }) {
    const konfigurasi = KONFIGURASI[jenis] || KONFIGURASI.rangkaian
    const Ikon = konfigurasi.ikon
    const { toast } = useToast()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()
    const [keadaan, setKeadaan] = useState({ status: 'memuat', data: [], galat: '' })
    const [dialogTerbuka, setDialogTerbuka] = useState(false)
    const [sedangDilepas, setSedangDilepas] = useState(null)
    const permintaanRef = useRef(0)
    const dosirId = dosir.id
    const { muat, gagalMuat } = konfigurasi

    // Tidak mengubah keadaan sebelum jawaban datang: keadaan awal sudah "memuat",
    // dan muat ulang setelah menautkan atau melepas mempertahankan daftar yang tampil.
    const ambilDaftar = useCallback(async () => {
        const nomor = ++permintaanRef.current
        try {
            const data = await muat(dosirId)
            if (nomor !== permintaanRef.current) return
            setKeadaan({ status: 'siap', data: Array.isArray(data) ? data : [], galat: '' })
        } catch (error) {
            if (nomor !== permintaanRef.current) return
            // Muat ulang yang gagal tidak membuang daftar yang sudah tampil.
            setKeadaan((lama) => (lama.status === 'siap' ? lama : { status: 'galat', data: [], galat: pesanGalat(error, gagalMuat) }))
        }
    }, [dosirId, muat, gagalMuat])

    useEffect(() => {
        async function muatAwal() {
            await ambilDaftar()
        }
        void muatAwal()
        return () => { permintaanRef.current += 1 }
    }, [ambilDaftar])

    const cobaLagi = () => {
        setKeadaan({ status: 'memuat', data: [], galat: '' })
        void ambilDaftar()
    }

    const lepas = async (baris) => {
        const nama = konfigurasi.nama(baris)
        if (!(await konfirmasi({ judul: konfigurasi.judulLepas, pesan: konfigurasi.pesanLepas(nama), aksi: 'Lepas', batal: 'Batal' }))) return
        setSedangDilepas(baris.id)
        try {
            await konfigurasi.lepas(dosirId, baris.id)
            toast({ title: konfigurasi.berhasilLepas, description: nama ? `${nama} tidak lagi tercatat di dosir ini.` : undefined })
        } catch (error) {
            toast({ title: konfigurasi.gagalLepas, description: pesanGalat(error, konfigurasi.gagalLepasRincian), variant: 'destructive' })
        } finally {
            setSedangDilepas(null)
            void ambilDaftar()
        }
    }

    const sudahAda = keadaan.data.filter((baris) => !baris.masked).map((baris) => baris.id)
    const Rincian = jenis === 'arsip' ? RincianBerkasArsip : RincianAlurSurat

    let isi
    if (keadaan.status === 'memuat') {
        isi = (
            <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {konfigurasi.memuat}
            </p>
        )
    } else if (keadaan.status === 'galat') {
        isi = (
            <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
                <p className="text-sm text-destructive">{keadaan.galat}</p>
                <Button type="button" variant="outline" size="sm" onClick={cobaLagi}>Coba lagi</Button>
            </div>
        )
    } else if (keadaan.data.length === 0) {
        isi = <p className="py-8 text-center text-muted-foreground">{konfigurasi.kosong}</p>
    } else {
        isi = (
            <ul className="space-y-4">
                {keadaan.data.map((baris, indeks) => (baris.masked ? (
                    <li key={`tersamar-${indeks}`} className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-muted/30 p-4">
                        <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="font-semibold text-foreground">{baris.label || 'Dikecualikan'}</p>
                            <p className="mt-1 text-sm text-muted-foreground">{konfigurasi.tersamar}</p>
                            <p className="mt-2 text-xs text-muted-foreground">Ditautkan {formatTanggalSingkat(baris.addedAt)}</p>
                        </div>
                    </li>
                ) : (
                    <li key={baris.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-muted/50 p-4">
                        <div className="min-w-0 flex-1">
                            <Rincian baris={baris} />
                            {baris.notes && (
                                <p className="mt-2 whitespace-pre-line break-words text-sm text-foreground/80">
                                    <span className="font-medium">Catatan:</span> {baris.notes}
                                </p>
                            )}
                            <p className="mt-2 text-xs text-muted-foreground">Ditautkan {formatTanggalSingkat(baris.addedAt)}</p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                            <Button asChild size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-primary">
                                <Link to={konfigurasi.tujuan(baris)} aria-label={konfigurasi.labelBuka} title={konfigurasi.labelBuka}>
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                </Link>
                            </Button>
                            {bolehUbah && (
                                <Button
                                    type="button" size="icon" variant="ghost" aria-label={konfigurasi.labelLepas} title={konfigurasi.labelLepas}
                                    className="h-8 w-8 text-muted-foreground hover:text-red-600 dark:hover:text-red-400"
                                    disabled={sedangDilepas === baris.id}
                                    onClick={() => lepas(baris)}
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </Button>
                            )}
                        </div>
                    </li>
                )))}
            </ul>
        )
    }

    return (
        <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className={`flex items-center gap-2 ${konfigurasi.warna}`}>
                    <Ikon className="h-5 w-5" aria-hidden="true" />
                    {konfigurasi.judul}
                </CardTitle>
                {bolehUbah && (
                    <Button type="button" className="shrink-0" onClick={() => setDialogTerbuka(true)}>
                        <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                        {konfigurasi.tombolTambah}
                    </Button>
                )}
            </CardHeader>
            <CardContent>{isi}</CardContent>
            {bolehUbah && (
                <TambahTautanDosirDialog
                    open={dialogTerbuka}
                    onOpenChange={setDialogTerbuka}
                    dosir={dosir}
                    jenis={jenis}
                    sudahAda={sudahAda}
                    onBerhasil={(pilihan) => {
                        const nama = pilihan?.nama || pilihan?.judul
                        toast({ title: konfigurasi.berhasilTambah, description: nama ? `${nama} kini tercatat di dosir ini.` : undefined })
                        void ambilDaftar()
                    }}
                    onMuatUlang={() => { void ambilDaftar() }}
                />
            )}
            {dialogKonfirmasi}
        </Card>
    )
}

export default TautanDosirSection
