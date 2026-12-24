import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Archive, CheckCircle2, EyeOff, FileWarning, Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker'
import { LokasiSimpanPicker } from '@/components/arsip/LokasiSimpanPicker'
import { KLASIFIKASI_KEAMANAN_OPTIONS, PERNYATAAN_ARSIP_PERMANEN } from '@/components/arsip/archive-dialog-helpers'
import { bolehMemilihLokasiUnit } from '@/components/arsip/lokasi-simpan'
import { useAuth } from '@/context/AuthContext'
import rangkaianService from '@/services/rangkaian.service'
import { pesanGalat } from '@/lib/pesan-galat'
import { formatTanggalPola } from '@/lib/format-tanggal'
import { ringkasanRetensi } from '@/lib/ringkasan-retensi'

const LANGKAH = ['Cek Kelengkapan', 'Unit Pengolah & Klasifikasi', 'Lokasi & Konfirmasi']
const KELAS_TERKENDALI = new Set(['terbatas', 'rahasia', 'sangat_rahasia'])

/** Label klasifikasi "kode – jenis" (T14-5/T25-3), bukan id mentah. */
function labelKlasifikasi(klasifikasi) {
    if (!klasifikasi) return '-'
    return klasifikasi.kode ? `${klasifikasi.kode} – ${klasifikasi.jenis}` : klasifikasi.jenis
}

const labelKelas = (kelas) => KLASIFIKASI_KEAMANAN_OPTIONS.find((opsi) => opsi.value === kelas)?.label ?? 'Tidak dikenali'

/** Butir JRA dari pemilih klasifikasi maupun dari surat induk, dalam satu bentuk. */
function keJra(jra) {
    if (!jra?.id) return null
    return {
        id: jra.id,
        kode: jra.kode || '',
        uraian: jra.uraian || '',
        retensiAktif: jra.retensiAktif ?? '',
        retensiInaktif: jra.retensiInaktif ?? '',
        hasilAkhir: jra.hasilAkhir || jra.keterangan || '',
    }
}

function teksPenghalang({ disposisiTerbuka = 0, suratKeluarTertahan = 0 } = {}) {
    const bagian = []
    if (disposisiTerbuka > 0) bagian.push(`${disposisiTerbuka} disposisi belum selesai`)
    if (suratKeluarTertahan > 0) bagian.push(`${suratKeluarTertahan} surat keluar belum disetujui`)
    return bagian.join(' dan ')
}

/**
 * Arsipkan Berkas: satu pintu yang menutup alur surat dan menyimpannya sebagai
 * satu berkas arsip milik Unit Pengolah. Tiga langkah: cek kelengkapan, unit
 * pengolah dan klasifikasi, lalu lokasi dan konfirmasi. Isi dialog hanya
 * terpasang selama dialog terbuka, jadi setiap pembukaan memuat ulang opsi dan
 * mulai dari langkah 1. `onBerhasil` dipanggil saat dialog ditutup setelah
 * berkas tersimpan, supaya ringkasan hasilnya sempat terbaca.
 */
export function BerkaskanDialog({ open, onOpenChange, rangkaian, onBerhasil }) {
    const [loading, setLoading] = useState(false)
    const tersimpanRef = useRef(false)
    const tutup = (value) => {
        if (loading) return
        onOpenChange(value)
        if (!value && tersimpanRef.current) {
            tersimpanRef.current = false
            onBerhasil?.()
        }
    }
    return (
        <Dialog open={open} onOpenChange={tutup}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Archive className="h-5 w-5" aria-hidden="true" />
                        Arsipkan Berkas
                    </DialogTitle>
                    <DialogDescription>
                        Alur surat {rangkaian.kode} ditutup dan disimpan sebagai satu berkas arsip milik Unit Pengolah.
                    </DialogDescription>
                </DialogHeader>
                <ArsipkanIsi
                    rangkaian={rangkaian} loading={loading} setLoading={setLoading}
                    onTersimpan={() => { tersimpanRef.current = true }} onTutup={() => tutup(false)}
                />
            </DialogContent>
        </Dialog>
    )
}

function ArsipkanIsi({ rangkaian, loading, setLoading, onTersimpan, onTutup }) {
    const { user } = useAuth()
    const [opsi, setOpsi] = useState(null)
    const [langkah, setLangkah] = useState(1)
    const [unit, setUnit] = useState('')
    const [klasifikasi, setKlasifikasi] = useState(null)
    const [jra, setJra] = useState(null)
    const [nomorBerkas, setNomorBerkas] = useState('')
    const [uraianBerkas, setUraianBerkas] = useState('')
    const [lokasi, setLokasi] = useState('')
    const [catatPemicu, setCatatPemicu] = useState(true)
    const [setuju, setSetuju] = useState(false)
    const [error, setError] = useState(null)
    const [hasil, setHasil] = useState(null)

    useEffect(() => {
        let aktif = true
        rangkaianService.opsiArsip(rangkaian.id).then((data) => {
            if (!aktif) return
            setOpsi(data)
            const sudahDiberkaskan = data.status === 'diberkaskan'
            const dalamJangkauan = (data.unitDalamJangkauan || []).some((item) => item.id === data.unitPengolahId)
            setUnit(sudahDiberkaskan || dalamJangkauan ? (data.unitPengolahId ?? '') : '')
            setKlasifikasi((sudahDiberkaskan ? data.klasifikasiBerkas : data.klasifikasiInduk) ?? null)
            setJra(keJra(data.jraInduk))
            setNomorBerkas(data.kode || rangkaian.kode || '')
            setUraianBerkas(rangkaian.judul || (data.anggota || []).find((item) => item.perihal)?.perihal || '')
        }).catch((err) => {
            if (aktif) setError(pesanGalat(err, 'Gagal memuat data alur surat'))
        })
        return () => { aktif = false }
    }, [rangkaian.id, rangkaian.kode, rangkaian.judul])

    if (hasil) return <HasilArsip hasil={hasil} onTutup={onTutup} />

    if (!opsi) {
        return (
            <>
                {error
                    ? <p role="alert" className="text-sm text-destructive">{error}</p>
                    : (
                        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Memuat data alur surat…
                        </p>
                    )}
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onTutup}>Tutup</Button>
                </DialogFooter>
            </>
        )
    }

    const sudahDiberkaskan = opsi.status === 'diberkaskan'
    const anggota = opsi.anggota || []
    const tanpaPdf = anggota.filter((item) => item.adaBerkas === false).length
    const penghalang = sudahDiberkaskan ? '' : teksPenghalang(opsi.penghalang)
    const kelasTakDikenal = opsi.kelasTertinggi === null || opsi.kelasTertinggi === undefined
    const langkah1Tertahan = Boolean(penghalang) || opsi.sudahAdaBerkasArsip === true || kelasTakDikenal || anggota.length === 0
    const namaUnit = (opsi.unitDalamJangkauan || []).find((item) => item.id === unit)?.name || unit
    const klasifikasiTetap = sudahDiberkaskan ? opsi.klasifikasiBerkas : null
    const klasifikasiBerbeda = Boolean(klasifikasiTetap && klasifikasi?.id && klasifikasi.id !== klasifikasiTetap.id)
    const langkah2Siap = Boolean(unit && klasifikasi?.id && jra?.id && !klasifikasiBerbeda)
    const bolehLokasi = bolehMemilihLokasiUnit(user, unit)
    const kelasTerkendali = KELAS_TERKENDALI.has(opsi.kelasTertinggi)
    const tawarkanPemicu = bolehLokasi && user?.role !== 'super_admin' && !kelasTerkendali
    const langkah3Siap = Boolean(nomorBerkas.trim() && uraianBerkas.trim() && setuju)

    const simpan = async () => {
        setLoading(true)
        setError(null)
        try {
            const data = await rangkaianService.arsipkan(rangkaian.id, {
                ...(sudahDiberkaskan ? {} : { unitPengolahId: unit, klasifikasiItemId: klasifikasi.id }),
                jraItemId: jra.id,
                nomorBerkas: nomorBerkas.trim(),
                uraianBerkas: uraianBerkas.trim(),
                ...(bolehLokasi && lokasi ? { storageLocationId: lokasi } : {}),
                catatPemicuRetensi: tawarkanPemicu && catatPemicu,
            })
            setLoading(false)
            onTersimpan()
            // Bila pilihan mencatat tanggal retensi memang tidak ditawarkan, layar hasil menjelaskan sebabnya.
            const alasanTanpaTawaran = tawarkanPemicu ? null : kelasTerkendali ? 'arsip_terkendali' : !bolehLokasi ? 'bukan_unit_pengolah' : null
            setHasil({ ...data, namaUnit, adaLokasi: Boolean(bolehLokasi && lokasi), alasanTanpaTawaran })
        } catch (err) {
            setLoading(false)
            setError(pesanGalat(err, 'Gagal mengarsipkan berkas'))
        }
    }

    return (
        <>
            <ol aria-label="Langkah pengarsipan" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {LANGKAH.map((nama, index) => (
                    <li
                        key={nama}
                        aria-current={langkah === index + 1 ? 'step' : undefined}
                        className={langkah === index + 1 ? 'font-semibold text-foreground' : 'text-muted-foreground'}
                    >
                        {index + 1}. {nama}
                    </li>
                ))}
            </ol>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

            {langkah === 1 && (
                <div className="space-y-3">
                    <p className="text-sm">Surat berikut akan menjadi isi berkas, diurutkan menurut tanggal surat.</p>
                    <p className="text-xs text-muted-foreground">
                        Di berkas arsip, surat milik unit lain dicatat tanpa nomor dan perihal. Rinciannya tetap dapat dibuka dari Alur Surat oleh yang berhak.
                    </p>
                    <ul aria-label="Surat dalam alur" className="max-h-64 space-y-2 overflow-y-auto rounded-md border p-3">
                        {anggota.map((item) => <BarisAnggota key={item.anggotaId} item={item} />)}
                        {anggota.length === 0 && <li className="text-sm text-muted-foreground">Alur ini belum memuat surat.</li>}
                    </ul>
                    {tanpaPdf > 0 && !langkah1Tertahan && (
                        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-500/10">
                            {tanpaPdf} surat belum memiliki berkas PDF. Pengarsipan tetap dapat dilanjutkan; unggah berkasnya lebih dulu bila arsip perlu lengkap.
                        </p>
                    )}
                    {penghalang && (
                        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                            Alur ini belum dapat diarsipkan: {penghalang}. Selesaikan lebih dulu, lalu buka kembali dialog ini.
                        </p>
                    )}
                    {opsi.sudahAdaBerkasArsip === true && (
                        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                            Alur surat ini sudah memiliki berkas arsip.
                        </p>
                    )}
                    {kelasTakDikenal && (
                        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                            Ada surat dengan kelas keamanan yang tidak dikenali. Perbaiki sifat atau klasifikasi keamanan surat itu lebih dulu.
                        </p>
                    )}
                </div>
            )}

            {langkah === 2 && (
                <div className="space-y-4">
                    {sudahDiberkaskan ? (
                        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                            <dt className="text-muted-foreground">Unit Pengolah</dt><dd>{namaUnit || '-'}</dd>
                            <dt className="text-muted-foreground">Klasifikasi berkas</dt><dd>{labelKlasifikasi(klasifikasiTetap)}</dd>
                        </dl>
                    ) : (
                        <fieldset className="space-y-2">
                            <legend className="text-sm font-medium">Unit Pengolah (hanya unit dalam jangkauan)</legend>
                            {(opsi.unitDalamJangkauan || []).map((item) => (
                                <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                                    <input type="radio" className="h-5 w-5 shrink-0 accent-primary" name="unit-pengolah-berkas" value={item.id} checked={unit === item.id} onChange={() => { setUnit(item.id); setLokasi('') }} />
                                    {item.name}
                                </label>
                            ))}
                        </fieldset>
                    )}
                    <div className="space-y-2">
                        <p className="text-sm font-medium">Klasifikasi dan JRA berkas <span className="text-destructive">*</span></p>
                        <p className="text-sm text-muted-foreground">
                            {sudahDiberkaskan
                                ? 'Klasifikasi berkas sudah ditetapkan saat alur ditutup. Pilih butir JRA pada klasifikasi yang sama.'
                                : 'Diisi otomatis dari surat induk bila tersedia. Ubah hanya bila tidak sesuai.'}
                        </p>
                        <KlasifikasiPicker
                            value={klasifikasi?.kode || ''}
                            label="Klasifikasi dan JRA berkas"
                            selectedClassification={klasifikasi}
                            selectedRetention={jra ? { ...jra, keterangan: jra.hasilAkhir } : null}
                            onChange={(kode, item, butirJra) => {
                                setKlasifikasi(item ? { id: item.id, kode: item.kode, jenis: item.jenis } : null)
                                setJra(keJra(butirJra))
                            }}
                        />
                        {klasifikasiBerbeda && (
                            <p role="alert" className="text-sm text-destructive">
                                Klasifikasi berkas alur ini sudah ditetapkan ({labelKlasifikasi(klasifikasiTetap)}). Pilih klasifikasi yang sama, atau ubah lebih dulu lewat Koreksi Berkas.
                            </p>
                        )}
                        {klasifikasi?.id && !jra?.id && !klasifikasiBerbeda && (
                            <p role="status" className="text-sm text-muted-foreground">Pilih juga butir JRA agar masa simpan berkas dapat dihitung.</p>
                        )}
                        {jra?.id && (
                            <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="ringkasan-retensi">
                                {ringkasanRetensi(jra)}
                            </p>
                        )}
                    </div>
                </div>
            )}

            {langkah === 3 && (
                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="arsipkan-nomor-berkas">Nomor Berkas <span className="text-destructive">*</span></Label>
                        <Input id="arsipkan-nomor-berkas" value={nomorBerkas} maxLength={100} onChange={(event) => setNomorBerkas(event.target.value)} disabled={loading} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="arsipkan-uraian-berkas">Uraian Berkas <span className="text-destructive">*</span></Label>
                        <Textarea id="arsipkan-uraian-berkas" rows={2} value={uraianBerkas} onChange={(event) => setUraianBerkas(event.target.value)} disabled={loading} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="arsipkan-lokasi-simpan">Lokasi Simpan</Label>
                        {bolehLokasi ? (
                            <>
                                <LokasiSimpanPicker id="arsipkan-lokasi-simpan" unitKerjaId={unit} value={lokasi} onChange={setLokasi} disabled={loading} />
                                <p className="text-xs text-muted-foreground">
                                    Boleh dilengkapi nanti. Berkas tanpa lokasi masuk daftar Lengkapi Lokasi di Lacak Surat.
                                </p>
                            </>
                        ) : (
                            <p id="arsipkan-lokasi-simpan" className="text-sm text-muted-foreground">
                                Lokasi simpan dilengkapi oleh {namaUnit} sebagai Unit Pengolah.
                            </p>
                        )}
                    </div>
                    {tawarkanPemicu && (
                        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={catatPemicu} onChange={(event) => setCatatPemicu(event.target.checked)} disabled={loading} />
                            <span>Catat tanggal berkas ditutup sebagai usulan Tanggal Mulai Hitung Retensi. Petugas lain tetap harus memverifikasinya.</span>
                        </label>
                    )}
                    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:bg-amber-500/10">
                        <p className="font-medium">Periksa kembali sebelum menyimpan.</p>
                        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                            <dt className="text-muted-foreground">Alur surat</dt><dd>{opsi.kode || rangkaian.kode} ({anggota.length} surat)</dd>
                            <dt className="text-muted-foreground">Unit Pengolah</dt><dd>{namaUnit || '-'}</dd>
                            <dt className="text-muted-foreground">Klasifikasi</dt><dd>{labelKlasifikasi(klasifikasi)}</dd>
                            <dt className="text-muted-foreground">Retensi</dt><dd>{ringkasanRetensi(jra)}</dd>
                            <dt className="text-muted-foreground">Kelas keamanan</dt><dd>{labelKelas(opsi.kelasTertinggi)} (mengikuti kelas tertinggi surat di dalamnya)</dd>
                        </dl>
                        {kelasTerkendali && (
                            <p>Berkas dengan kelas ini hanya dapat dibuka oleh pengguna yang memegang Izin Akses Rekaman yang disetujui.</p>
                        )}
                    </div>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={setuju} onChange={(event) => setSetuju(event.target.checked)} disabled={loading} />
                        <span>{PERNYATAAN_ARSIP_PERMANEN}</span>
                    </label>
                </div>
            )}

            <DialogFooter>
                {langkah === 1 ? (
                    <Button type="button" variant="outline" onClick={onTutup}>Batal</Button>
                ) : (
                    <Button type="button" variant="outline" onClick={() => { setError(null); setLangkah(langkah - 1) }} disabled={loading}>Kembali</Button>
                )}
                {langkah === 1 && <Button type="button" onClick={() => setLangkah(2)} disabled={langkah1Tertahan}>Lanjut</Button>}
                {langkah === 2 && <Button type="button" onClick={() => setLangkah(3)} disabled={!langkah2Siap}>Lanjut</Button>}
                {langkah === 3 && (
                    <Button type="button" onClick={simpan} disabled={!langkah3Siap || loading}>
                        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                        Simpan ke Arsip Aktif
                    </Button>
                )}
            </DialogFooter>
        </>
    )
}

function BarisAnggota({ item }) {
    const jenis = item.jenis === 'surat_masuk' ? 'Surat masuk' : 'Surat keluar'
    if (item.masked) {
        return (
            <li className="flex items-start gap-2 text-sm text-muted-foreground">
                <EyeOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{jenis} · {item.unitNama || 'Unit lain'} · Dikecualikan (isi tidak ditampilkan, tetap dicatat sebagai butir berkas)</span>
            </li>
        )
    }
    const adaPdf = item.adaBerkas === true
    return (
        <li className="flex items-start gap-2 text-sm">
            {adaPdf
                ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                : <FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />}
            <span className="min-w-0">
                <span className="block break-words font-medium">{item.nomorSurat || 'Tanpa nomor'} · {item.perihal || '-'}</span>
                <span className="block text-xs text-muted-foreground">
                    {jenis} · {formatTanggalPola(item.tanggalSurat, 'dd MMM yyyy', '-')} · {item.unitNama || '-'} · {adaPdf ? 'PDF terunggah' : 'PDF belum diunggah'}
                    {item.sudahDiarsipkanTersendiri === true && ' · sudah diarsipkan tersendiri, tetap dicatat di berkas ini'}
                </span>
            </span>
        </li>
    )
}

const ALASAN_PEMICU = {
    bukan_unit_pengolah: 'Tanggal Mulai Hitung Retensi dicatat oleh Unit Pengolah di menu Tata Kelola Retensi.',
    arsip_terkendali: 'Tanggal Mulai Hitung Retensi untuk berkas dengan kelas ini dicatat di menu Tata Kelola Retensi oleh pemegang izin akses.',
    tidak_diminta: 'Tanggal Mulai Hitung Retensi belum dicatat. Catat di menu Tata Kelola Retensi.',
}

function HasilArsip({ hasil, onTutup }) {
    const arsip = hasil.arsip || {}
    const pemicu = hasil.pemicuRetensi || {}
    const alasanPemicu = pemicu.alasan === 'tidak_diminta' && hasil.alasanTanpaTawaran ? hasil.alasanTanpaTawaran : pemicu.alasan
    return (
        <>
            <div className="space-y-3 text-sm" role="status">
                <p className="flex items-start gap-2 font-medium">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Berkas {arsip.nomorBerkas} tersimpan di Arsip Aktif {hasil.namaUnit ? `milik ${hasil.namaUnit}` : ''} dengan {arsip.jumlahButir ?? 0} butir surat.</span>
                </p>
                {!hasil.adaLokasi && (
                    <p className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>
                            {arsip.dapatDibuka === false
                                ? 'Lokasi simpan belum diisi. Pengguna yang berhak membuka berkas ini dapat melengkapinya dari Detail Arsip.'
                                : 'Lokasi simpan belum diisi. Berkas ini masuk daftar Lengkapi Lokasi di Lacak Surat.'}
                        </span>
                    </p>
                )}
                <p>
                    {pemicu.dicatat
                        ? `Tanggal berkas ditutup (${formatTanggalPola(pemicu.tanggal, 'dd MMM yyyy', pemicu.tanggal || '-')}) dicatat sebagai usulan Tanggal Mulai Hitung Retensi dan menunggu verifikasi petugas lain.`
                        : (ALASAN_PEMICU[alasanPemicu] ?? ALASAN_PEMICU.tidak_diminta)}
                </p>
                {arsip.dapatDibuka === false && (
                    <p>Berkas ini berada di unit lain atau berkelas terbatas, sehingga detailnya hanya dapat dibuka oleh pengguna yang berhak.</p>
                )}
            </div>
            <DialogFooter>
                {arsip.dapatDibuka === true && arsip.id && (
                    <Button asChild variant="outline">
                        <Link to={`/arsip/detail/${encodeURIComponent(arsip.id)}`}>Buka Detail Arsip</Link>
                    </Button>
                )}
                <Button type="button" onClick={onTutup}>Selesai</Button>
            </DialogFooter>
        </>
    )
}

export default BerkaskanDialog
