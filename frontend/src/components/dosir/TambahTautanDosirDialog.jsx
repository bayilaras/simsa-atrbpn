import { useEffect, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { LACAK_MAX_CHARS, LACAK_MIN_CHARS } from '@/lib/lacak-cache'
import { LABEL_STATUS_RANGKAIAN } from '@/lib/lacak-labels'
import { pesanGalat } from '@/lib/pesan-galat'
import { cn } from '@/lib/utils'
import { arsipService } from '@/services/arsip.service'
import dosirService from '@/services/dosir.service'
import { rangkaianService } from '@/services/rangkaian.service'

const BATAS_HASIL = 10
// Batas yang sama dengan validasi server (search ≤ 255, notes ≤ 2000).
const MAKS_KATA_KUNCI = 255
const MAKS_CATATAN = 2000

const labelStatus = (status) => LABEL_STATUS_RANGKAIAN[status] || status

/**
 * Tanpa kata kunci: alur surat terbaru yang dapat dibuka pengguna. Dengan kata
 * kunci: pencarian lewat nomor atau perihal surat di dalam alur.
 */
async function cariAlurSurat({ kueri }) {
    if (!kueri) {
        const daftar = await rangkaianService.list({ page: 1, limit: BATAS_HASIL })
        const data = (daftar?.data || []).filter((alur) => alur.dapatDibuka).map((alur) => ({
            id: alur.id,
            nama: alur.kode,
            judul: alur.judul,
            rincian: [alur.kode, labelStatus(alur.status), alur.unitPengolah?.nama].filter(Boolean).join(' • '),
        }))
        return { data, total: daftar?.pagination?.total ?? data.length }
    }
    if (kueri.length < LACAK_MIN_CHARS) return { data: [], total: 0, petunjuk: `Ketik minimal ${LACAK_MIN_CHARS} huruf untuk mencari.` }
    const hasil = await rangkaianService.lacak({ q: kueri, mode: 'lacak', limit: BATAS_HASIL })
    const unik = new Map()
    for (const kelompok of hasil?.kelompok || []) {
        const alur = kelompok.rangkaian
        // Alur yang sudah digabung tidak dapat ditautkan; alur tujuannya yang dipakai.
        if (!alur || alur.status === 'digabung' || unik.has(alur.id)) continue
        const cocok = kelompok.cocok?.[0]
        unik.set(alur.id, {
            id: alur.id,
            nama: alur.kode,
            judul: alur.judul,
            rincian: [alur.kode, labelStatus(alur.status)].filter(Boolean).join(' • '),
            keterangan: cocok ? `Surat: ${cocok.nomorSurat || cocok.perihal || '-'}` : '',
        })
    }
    return { data: [...unik.values()], total: unik.size }
}

/** Berkas arsip di unit kerja dosir, sama dengan cakupan daftar arsip. */
async function cariBerkasArsip({ kueri, unitKerjaId }) {
    const response = await arsipService.getAll({ unitKerjaId, search: kueri || undefined, page: 1, limit: BATAS_HASIL })
    const data = (response?.data || []).map((arsip) => ({
        id: arsip.id,
        nama: arsip.nomorBerkas || arsip.uraianBerkas || '',
        judul: arsip.uraianBerkas || arsip.perihalOriginal || 'Tanpa uraian',
        rincian: [`No. berkas: ${arsip.nomorBerkas || '-'}`, arsip.tahun, arsip.kodeKlasifikasi].filter(Boolean).join(' • '),
    }))
    return { data, total: response?.pagination?.total ?? data.length }
}

const KONFIGURASI = {
    rangkaian: {
        judul: 'Tautkan Alur Surat ke Dosir',
        deskripsi: 'Cari alur surat lewat nomor atau perihal suratnya, lalu tambahkan catatan bila perlu. Tautan tidak mengubah hak baca alur surat.',
        labelCari: 'Cari alur surat',
        petunjukCari: `Nomor atau perihal surat (minimal ${LACAK_MIN_CHARS} huruf)`,
        labelHasil: 'Hasil pencarian alur surat',
        maksKataKunci: LACAK_MAX_CHARS,
        memuat: 'Memuat alur surat...',
        gagalCari: 'Pencarian alur surat gagal.',
        kosong: (kueri) => (kueri ? 'Tidak ada alur surat yang cocok.' : 'Belum ada alur surat yang dapat ditautkan.'),
        lebihBanyak: (tampil, total) => `Menampilkan ${tampil} dari ${total} alur surat terbaru. Cari lewat nomor atau perihal surat untuk menemukan alur lain.`,
        labelTerpilih: 'Alur surat dipilih',
        gagalSimpan: 'Alur surat belum dapat ditautkan ke dosir. Silakan coba lagi.',
        cari: cariAlurSurat,
        simpan: (dosirId, item, catatan) => dosirService.addRangkaian(dosirId, item.id, catatan),
    },
    arsip: {
        judul: 'Tautkan Berkas Arsip ke Dosir',
        deskripsi: 'Pilih berkas arsip dari unit kerja dosir ini, lalu tambahkan catatan bila perlu. Tautan tidak mengubah hak baca arsip.',
        labelCari: 'Cari berkas arsip',
        petunjukCari: 'Nomor berkas, uraian, atau perihal',
        labelHasil: 'Hasil pencarian berkas arsip',
        maksKataKunci: MAKS_KATA_KUNCI,
        memuat: 'Memuat berkas arsip...',
        gagalCari: 'Pencarian berkas arsip gagal.',
        kosong: (kueri) => (kueri ? 'Tidak ada berkas arsip yang cocok.' : 'Belum ada berkas arsip di unit kerja dosir ini.'),
        lebihBanyak: (tampil, total) => `Menampilkan ${tampil} dari ${total} berkas arsip. Persempit kata kunci untuk menemukan berkas lain.`,
        labelTerpilih: 'Berkas arsip dipilih',
        gagalSimpan: 'Berkas arsip belum dapat ditautkan ke dosir. Silakan coba lagi.',
        cari: cariBerkasArsip,
        simpan: (dosirId, item, catatan) => dosirService.addArsip(dosirId, item.id, catatan),
    },
}

/**
 * Menautkan alur surat (`jenis="rangkaian"`) atau berkas arsip (`jenis="arsip"`) ke dosir.
 * Server memeriksa ulang hak baca pemanggil atas pilihan yang dikirim.
 * Isi dialog hanya terpasang selama dialog terbuka, jadi setiap pembukaan mulai dari awal.
 */
export function TambahTautanDosirDialog({ open, onOpenChange, dosir, jenis, sudahAda, onBerhasil, onMuatUlang }) {
    const [menyimpan, setMenyimpan] = useState(false)
    const konfigurasi = KONFIGURASI[jenis] || KONFIGURASI.rangkaian
    return (
        <Dialog open={open} onOpenChange={(value) => !menyimpan && onOpenChange(value)}>
            <DialogContent className="sm:max-w-[640px]">
                <DialogHeader>
                    <DialogTitle>{konfigurasi.judul}</DialogTitle>
                    <DialogDescription>{konfigurasi.deskripsi}</DialogDescription>
                </DialogHeader>
                <TambahTautanIsi
                    dosir={dosir} konfigurasi={konfigurasi} sudahAda={sudahAda} menyimpan={menyimpan} setMenyimpan={setMenyimpan}
                    onOpenChange={onOpenChange} onBerhasil={onBerhasil} onMuatUlang={onMuatUlang}
                />
            </DialogContent>
        </Dialog>
    )
}

function TambahTautanIsi({ dosir, konfigurasi, sudahAda, menyimpan, setMenyimpan, onOpenChange, onBerhasil, onMuatUlang }) {
    const [kataKunci, setKataKunci] = useState('')
    const [terpilih, setTerpilih] = useState(null)
    const [catatan, setCatatan] = useState('')
    const [galat, setGalat] = useState('')
    const [percobaan, setPercobaan] = useState(0)
    const [hasil, setHasil] = useState({ kunci: null, data: [], total: 0, petunjuk: '', galat: '' })
    const kueri = useDebouncedValue(kataKunci.trim(), 300)
    const kunci = `${kueri}|${percobaan}`
    const tertaut = new Set(sudahAda || [])
    const pilihan = terpilih && !tertaut.has(terpilih.id) ? terpilih : null
    const memuat = hasil.kunci !== kunci
    const { cari, gagalCari } = konfigurasi
    const unitKerjaId = dosir.unitKerjaId

    useEffect(() => {
        let aktif = true
        cari({ kueri, unitKerjaId })
            .then((response) => {
                if (aktif) setHasil({ kunci, data: response.data, total: response.total, petunjuk: response.petunjuk || '', galat: '' })
            })
            .catch((err) => {
                if (aktif) setHasil({ kunci, data: [], total: 0, petunjuk: '', galat: pesanGalat(err, gagalCari) })
            })
        return () => { aktif = false }
    }, [kunci, kueri, cari, gagalCari, unitKerjaId])

    const tautkan = async () => {
        if (!pilihan || menyimpan) return
        setMenyimpan(true)
        setGalat('')
        try {
            await konfigurasi.simpan(dosir.id, pilihan, catatan.trim())
            setMenyimpan(false)
            onOpenChange(false)
            onBerhasil?.(pilihan)
        } catch (err) {
            setMenyimpan(false)
            setGalat(pesanGalat(err, konfigurasi.gagalSimpan))
            // Mungkin sudah tertaut: muat ulang daftar agar tanda "Sudah di dosir" sesuai data terbaru.
            if (err?.status === 409 || err?.mutationOutcomeUnknown) onMuatUlang?.()
        }
    }

    let daftar
    if (memuat) {
        daftar = (
            <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {konfigurasi.memuat}
            </p>
        )
    } else if (hasil.galat) {
        daftar = (
            <div className="space-y-2 p-2">
                <p role="alert" className="text-sm text-destructive">{hasil.galat}</p>
                <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={() => setPercobaan((n) => n + 1)}>Coba lagi</Button>
            </div>
        )
    } else if (hasil.data.length === 0) {
        daftar = <p className="py-6 text-center text-sm text-muted-foreground">{hasil.petunjuk || konfigurasi.kosong(kueri)}</p>
    } else {
        daftar = hasil.data.map((item) => {
            const sudah = tertaut.has(item.id)
            const dipilih = pilihan?.id === item.id
            return (
                <button
                    key={item.id}
                    type="button"
                    aria-pressed={dipilih}
                    disabled={sudah || menyimpan}
                    onClick={() => setTerpilih(item)}
                    className={cn(
                        'flex w-full items-start justify-between gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        sudah ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-primary/30 hover:bg-primary/5',
                        dipilih ? 'border-primary/40 bg-primary/10' : 'border-border bg-card',
                    )}
                >
                    <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{item.judul}</p>
                        <p className="truncate text-sm text-muted-foreground">{item.rincian}</p>
                        {item.keterangan && <p className="truncate text-xs text-muted-foreground">{item.keterangan}</p>}
                    </div>
                    {sudah && <Badge variant="secondary" className="shrink-0">Sudah di dosir</Badge>}
                </button>
            )
        })
    }

    return (
        <>
            <div className="grid gap-4">
                <div className="grid gap-2">
                    <Label htmlFor="cari-tautan-dosir">{konfigurasi.labelCari}</Label>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input
                            id="cari-tautan-dosir"
                            type="search"
                            className="pl-9"
                            placeholder={konfigurasi.petunjukCari}
                            maxLength={konfigurasi.maksKataKunci}
                            value={kataKunci}
                            onChange={(e) => setKataKunci(e.target.value)}
                        />
                    </div>
                    <div role="group" aria-label={konfigurasi.labelHasil} aria-busy={memuat} className="max-h-72 space-y-2 overflow-y-auto">
                        {daftar}
                    </div>
                    {!memuat && !hasil.galat && hasil.total > hasil.data.length && (
                        <p className="text-xs text-muted-foreground">{konfigurasi.lebihBanyak(hasil.data.length, hasil.total)}</p>
                    )}
                </div>

                <div className="grid gap-2">
                    <Label htmlFor="catatan-tautan-dosir">Catatan (opsional)</Label>
                    <Textarea
                        id="catatan-tautan-dosir"
                        rows={3}
                        className="resize-none"
                        maxLength={MAKS_CATATAN}
                        value={catatan}
                        disabled={menyimpan}
                        onChange={(e) => setCatatan(e.target.value)}
                    />
                </div>

                {pilihan && (
                    <p className="text-sm text-muted-foreground">
                        {konfigurasi.labelTerpilih}: <span className="font-medium text-foreground">{pilihan.nama || pilihan.judul}</span>
                    </p>
                )}
            </div>
            {galat && <p role="alert" className="text-sm text-destructive">{galat}</p>}
            <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={menyimpan}>Batal</Button>
                <Button type="button" onClick={tautkan} disabled={!pilihan || menyimpan}>
                    {menyimpan && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                    Tautkan ke Dosir
                </Button>
            </DialogFooter>
        </>
    )
}

export default TambahTautanDosirDialog
