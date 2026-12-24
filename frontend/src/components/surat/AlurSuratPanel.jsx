/* eslint-disable react-refresh/only-export-components -- kontrak Task 11 mewajibkan label status/relasi diekspor bersama panel ini untuk P3-P5 */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, GitBranch, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import rangkaianService from '@/services/rangkaian.service'
import { TimelineItem } from '@/components/surat/TimelineItem'
import { JENIS_RELASI_LABEL } from '@/lib/tindak-lanjut'
import { formatTanggalPola } from '@/lib/format-tanggal'
import { selisihWaktu } from '@/lib/selisih-waktu'
import { kalimatPosisi, ringkasanBerkasArsip } from '@/lib/tahap-alur-surat'
import { StepperTahap } from './TahapAlurSurat'
import { AlurSuratActions, AjukanAksesButton, BatalRelasiButton, TutupDisposisiButton } from './AlurSuratActions'
import KoreksiBerkasSection from './KoreksiBerkasSection'

// Kontrak ekspor P2 dipertahankan; sumber tunggal kini lib/tindak-lanjut.js (Task 19).
export { JENIS_RELASI_LABEL } from '@/lib/tindak-lanjut'

export const STATUS_RANGKAIAN_LABEL = { aktif: 'Aktif', selesai: 'Selesai', diberkaskan: 'Diberkaskan', digabung: 'Digabung' }
export const STATUS_DISPOSISI_LABEL = { sent: 'Terkirim', received: 'Diterima', processed: 'Selesai', rejected: 'Ditolak' }
// 'pengawas' tidak lagi dipetakan di sini -- lihat teks banner khusus di bawah.
const AKSES_LABEL = { peserta: 'peserta alur surat' }
const DIKECUALIKAN = 'Dikecualikan'

// Kelompokkan relasi per node asal: satu anggota bisa menjadi asal lebih dari
// satu relasi keluar (mis. balasan DAN tindak lanjut ke anggota lain), jadi
// setiap relasinya harus dipertahankan -- bukan hanya yang terakhir diproses.
function relasiPerNodeAsal(relasiList) {
    const map = new Map()
    for (const relasi of relasiList) {
        const list = map.get(relasi.dariAnggotaId)
        if (list) list.push(relasi)
        else map.set(relasi.dariAnggotaId, [relasi])
    }
    return map
}

function keItemLinimasa(node, relasiDari) {
    const type = node.jenis === 'surat_masuk' ? 'masuk' : 'keluar'
    if (node.masked) {
        return { type, masked: true, unitNama: node.unitNama, anggotaId: node.anggotaId, dapatAjukanAkses: node.dapatAjukanAkses === true }
    }
    const relasiList = relasiDari.get(node.anggotaId) ?? []
    return {
        type,
        anggotaId: node.anggotaId,
        id: node.suratId,
        tanggal: node.tanggalSurat,
        perihal: node.perihal,
        nomorSurat: node.nomorSurat,
        dari: node.dari ?? '-',
        kepada: node.kepada ?? '-',
        unitNama: node.unitNama,
        relasiLabel: relasiList.length > 0
            ? relasiList.map((relasi) => JENIS_RELASI_LABEL[relasi.jenisRelasi] ?? relasi.jenisRelasi)
            : null,
    }
}

// Batas waktu disimpan sebagai YYYY-MM-DD; tampilkan seperti di Kotak Masuk (24 Nov 2026).
function tanggalBatas(nilai) {
    if (!nilai) return '-'
    const tanggal = new Date(`${String(nilai).slice(0, 10)}T00:00:00`)
    return Number.isNaN(tanggal.getTime()) ? nilai : format(tanggal, 'dd MMM yyyy', { locale: localeId })
}

// Disposisi diterima oleh unit, bukan oleh orang: selisihnya adalah lama surat
// menunggu sampai unit tujuan menerimanya. Payload lama tanpa sentAt tidak
// menampilkan apa pun.
const POLA_WAKTU_DISPOSISI = 'dd MMM yyyy, HH:mm'
function WaktuDisposisi({ row }) {
    const dikirim = formatTanggalPola(row.sentAt, POLA_WAKTU_DISPOSISI, '')
    if (!dikirim) return null
    const diterima = formatTanggalPola(row.receivedAt, POLA_WAKTU_DISPOSISI, '')
    const selisih = diterima ? selisihWaktu(row.sentAt, row.receivedAt) : null
    return (
        <span className="mt-1 block text-xs text-muted-foreground">
            <span className="block">Dikirim {dikirim}</span>
            {diterima && (
                <span className="block">
                    Diterima {diterima}{selisih && <> <span className="whitespace-nowrap">(setelah {selisih})</span></>}
                </span>
            )}
        </span>
    )
}

/**
 * Status Arsip & Lokasi Fisik: tautan dari alur surat ke berkas arsipnya.
 * `berkas` null berarti alur belum menjadi berkas arsip.
 */
function StatusArsipSection({ berkas, status }) {
    if (!berkas && status !== 'diberkaskan') return null
    const ringkasan = ringkasanBerkasArsip(berkas)
    // Nasib akhir baru dikirim server setelah tanggal mulai hitung retensi terverifikasi;
    // sebelum itu bagiannya tidak ditampilkan, bukan diisi tanda hubung.
    const retensi = berkas?.dapatDibuka
        ? [
            `Masa Aktif: ${berkas.masaSimpanAktif || '-'}`,
            `Inaktif: ${berkas.masaSimpanInaktif || '-'}`,
            berkas.hasilAkhir ? `Nasib Akhir: ${berkas.hasilAkhir}` : null,
        ].filter(Boolean).join(' · ')
        : ''
    return (
        <section aria-label="Status arsip dan lokasi fisik" className="space-y-2 rounded-lg border bg-muted/30 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Archive className="h-4 w-4" aria-hidden="true" />
                Status Arsip &amp; Lokasi Fisik
            </h3>
            {!berkas && (
                <p className="text-sm text-muted-foreground">
                    Alur ini sudah ditutup, tetapi berkas arsipnya belum dibuat. Gunakan tombol Buat Berkas Arsip dari Alur Ini bila tersedia untuk Anda.
                </p>
            )}
            {berkas && !ringkasan && (
                <p className="text-sm text-muted-foreground">
                    Alur ini sudah menjadi berkas arsip sejak {formatTanggalPola(berkas.diarsipkanAt, 'dd MMM yyyy', '-')}. Detail arsip hanya dapat dibuka oleh pengguna yang berhak di Unit Pengolah.
                </p>
            )}
            {ringkasan && (
                <>
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                        <dt className="text-muted-foreground">Nomor Berkas</dt>
                        <dd className="break-words font-medium">{ringkasan.nomorBerkas}</dd>
                        <dt className="text-muted-foreground">Lokasi Simpan</dt>
                        <dd className="break-words">{ringkasan.lokasi}</dd>
                        <dt className="text-muted-foreground">Status Retensi</dt>
                        <dd className="break-words">Tanggal Mulai Hitung Retensi {ringkasan.retensi}{retensi ? ` · ${retensi}` : ''}</dd>
                    </dl>
                    <Button asChild size="sm" variant="outline">
                        <Link to={`/arsip/detail/${encodeURIComponent(berkas.arsipId)}`}>Buka Detail Arsip</Link>
                    </Button>
                </>
            )}
        </section>
    )
}

export function AlurSuratPanel({ jenis, suratId, rangkaianId = null, aksesMelalui = 'owner', unitSendiriId = null, fallback = null, onChanged, muatUlangKe = 0, onTermuat }) {
    const [state, setState] = useState({ loading: true, data: null, error: false, notFound: false })
    // onTermuat: halaman induk menerima data alur yang baru dimuat (atau null) untuk
    // kartu tahap di atas halaman. Disimpan di ref agar identitas fungsi tidak ikut
    // memicu muat ulang.
    const onTermuatRef = useRef(onTermuat)
    useEffect(() => { onTermuatRef.current = onTermuat }, [onTermuat])
    // Kunci reload internal panel: dinaikkan hanya oleh muatUlang (mis. tombol
    // "Coba lagi", atau aksi panel di Task 25), TIDAK oleh render ulang biasa.
    // onChanged HANYA dipanggil dari muatUlang -- bukan dari jalur muat awal --
    // supaya me-refresh parent (yang membongkar panel ini lewat gerbang
    // `if (loading) return <spinner>`) tidak memicu panel memuat ulang lalu
    // memanggil onChanged lagi tanpa henti (F1).
    const [muatKe, setMuatKe] = useState(0)
    const muatUlang = () => {
        setMuatKe((n) => n + 1)
        onChanged?.()
    }

    // muatUlangKe: sinyal reload yang dikendalikan PARENT (bukan panel), untuk
    // aksi di level halaman yang mengubah data rangkaian/disposisi tapi tidak
    // lewat muatUlang panel sendiri -- Terima Disposisi, Arsipkan, Distribusi,
    // persetujuan (N1). Parent menaikkannya hanya setelah aksi tersebut
    // sukses, TIDAK di jalur onChanged/fetchSurat biasa, supaya tidak
    // membentuk loop dengan mekanisme F1 di atas: fetchSurat yang dipanggil
    // dari sini tidak menaikkan muatUlangKe, hanya effect memuat data (yang
    // memang harus jalan lagi) yang bergantung padanya.
    useEffect(() => {
        let aktif = true
        async function muat() {
            setState({ loading: true, data: null, error: false, notFound: false })
            try {
                const data = rangkaianId
                    ? await rangkaianService.getById(rangkaianId)
                    : await rangkaianService.getBySurat(jenis, suratId)
                if (aktif) {
                    setState({ loading: false, data, error: false, notFound: false })
                    onTermuatRef.current?.(data ?? null)
                }
            } catch (err) {
                if (!aktif) return
                onTermuatRef.current?.(null)
                const status = err?.status ?? err?.response?.status
                if (status === 404) setState({ loading: false, data: null, error: false, notFound: true })
                else setState({ loading: false, data: null, error: true, notFound: false })
            }
        }
        muat()
        return () => { aktif = false }
    }, [jenis, suratId, muatKe, muatUlangKe, rangkaianId])

    if (state.loading) {
        return (
            <Card role="status" aria-busy="true">
                <CardContent className="p-4 flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Memuat alur surat…
                </CardContent>
            </Card>
        )
    }
    if (state.notFound) {
        return (
            <Card role="status">
                <CardContent className="p-4 text-sm text-muted-foreground">Alur surat tidak tersedia untuk Anda.</CardContent>
            </Card>
        )
    }
    if (state.error) {
        return (
            <Card role="alert">
                <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
                    <span>Alur surat tidak dapat dimuat.</span>
                    <Button type="button" variant="outline" size="sm" onClick={muatUlang}>Coba lagi</Button>
                </CardContent>
            </Card>
        )
    }
    if (!state.data) return fallback

    const d = state.data
    const r = d.rangkaian
    // Lacak (rangkaianId) tidak mengirim aksesMelalui lewat prop -- pakai nilai
    // dari payload getById (P4-T9-3). Jalur P2/P3 (getBySurat) tetap memakai
    // prop dari parent, tidak berubah.
    // Rangkaian yang dicatat unit sendiri bukan bacaan lintas unit: server tetap melaporkan tier
    // 'pengawas'/'peserta' untuk unit pencatat, tetapi pita "dilihat sebagai ..." tidak berlaku di sini.
    const milikUnitSendiri = Boolean(rangkaianId && unitSendiriId && r.unitPencatat?.id === unitSendiriId)
    const aksesEfektif = rangkaianId ? (milikUnitSendiri ? 'owner' : (d.aksesMelalui ?? 'owner')) : aksesMelalui
    const relasiDari = relasiPerNodeAsal(d.relasi)
    const aksiDiizinkan = d.aksiDiizinkan ?? []
    const bolehTutup = aksiDiizinkan.includes('tutup_disposisi')
    // Relasi yang dimuat P2 hanya yang aktif (cancelled_at IS NULL). Server
    // menandai tiap relasi dengan bolehBatal (pembuat relasi atau pengawas,
    // predikat endpoint batal); payload tanpa penanda itu jatuh ke aksi
    // rangkaian batal_relasi (pengawas, T16-6).
    const bolehBatal = (relasi) => (typeof relasi.bolehBatal === 'boolean'
        ? relasi.bolehBatal
        : aksiDiizinkan.includes('batal_relasi'))
    const adaAksi = aksiDiizinkan.length > 0 || d.relasi.some((relasi) => relasi.bolehBatal === true)
    const batalUntuk = (item) => {
        const relasiList = (relasiDari.get(item.anggotaId) ?? []).filter(bolehBatal)
        if (relasiList.length === 0) return null
        return relasiList.map((relasi) => <BatalRelasiButton key={relasi.id} relasi={relasi} onChanged={muatUlang} />)
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <GitBranch className="h-5 w-5" aria-hidden="true" />
                    Alur Surat
                </CardTitle>
                <CardDescription>
                    <span className="font-mono">{r.kode}</span> · {r.judul}
                </CardDescription>
                {aksesEfektif !== 'owner' && (
                    <p role="note" className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        {aksesEfektif === 'pengawas'
                            // Jalur pengawas bisa didapat lewat jangkauan rangkaian ATAU
                            // lewat jangkauan record-level atas satu anggota saja (lihat
                            // viaLintas di rangkaian-read.service.ts) -- jangan mengklaim
                            // "melalui rangkaian" di sini, karena itu tidak selalu benar.
                            ? (!adaAksi
                                ? 'Anda melihat surat ini sebagai unit pengawas (hanya baca).'
                                : 'Anda melihat surat ini sebagai unit pengawas.')
                            : `Dilihat melalui alur surat ${r.kode} sebagai ${AKSES_LABEL[aksesEfektif] ?? 'peserta alur surat'}.${!adaAksi ? ' Akses baca saja.' : ''}`}
                    </p>
                )}
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant="outline">{STATUS_RANGKAIAN_LABEL[r.status] ?? r.status}</Badge>
                    <span>{r.unitPencatat.nama} → {r.unitPengolah?.nama ?? 'Unit pengolah belum ditetapkan'}</span>
                </div>
                {rangkaianId && <PosisiAlur detail={d} />}
                <AlurSuratActions detail={d} onChanged={muatUlang} />
                <StatusArsipSection berkas={d.berkasArsip ?? null} status={r.status} />
                <KoreksiBerkasSection rangkaianId={d.rangkaian.id} status={d.rangkaian.status} onChanged={muatUlang} />

                {d.peserta.length > 0 && (
                    <div className="space-y-2">
                        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Peserta</h3>
                        <ul aria-label="Peserta rangkaian" className="flex flex-wrap gap-2">
                            {d.peserta.map((peserta) => (
                                <li key={peserta.unitKerjaId} className="max-w-full"><Badge variant="secondary" className="h-auto max-w-full whitespace-normal break-words rounded-md text-left">{peserta.nama}</Badge></li>
                            ))}
                        </ul>
                    </div>
                )}

                {d.disposisi.length > 0 && (
                    <section aria-label="Status tindak lanjut per penerima" className="space-y-2">
                        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Status Tindak Lanjut per Penerima</h3>
                        <Table responsive>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Unit</TableHead>
                                    <TableHead>Instruksi</TableHead>
                                    <TableHead>Batas waktu</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Penyelesaian</TableHead>
                                    {bolehTutup && <TableHead>Aksi</TableHead>}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {d.disposisi.map((row) => (
                                    <TableRow key={row.id} className="align-top">
                                        <TableCell data-label="Unit">
                                            <span>{row.targetUnit.nama}</span>
                                            {row.penanggungJawab && <Badge variant="outline" className="ml-2">Penanggung jawab</Badge>}
                                        </TableCell>
                                        <TableCell data-label="Instruksi" className="whitespace-pre-line">{row.masked ? DIKECUALIKAN : (row.instruction || '-')}</TableCell>
                                        <TableCell data-label="Batas waktu" className="whitespace-nowrap">{tanggalBatas(row.batasWaktu)}</TableCell>
                                        <TableCell data-label="Status">
                                            {STATUS_DISPOSISI_LABEL[row.status] ?? row.status}
                                            {row.ditutupPengawas ? ' (ditutup pengawas)' : ''}
                                            <WaktuDisposisi row={row} />
                                        </TableCell>
                                        <TableCell data-label="Penyelesaian" className="whitespace-pre-line">
                                            {row.masked
                                                ? DIKECUALIKAN
                                                : (row.catatanPenyelesaian || row.rejectionReason || (row.penyelesaianAnggotaId ? 'Surat penyelesaian' : '-'))}
                                        </TableCell>
                                        {bolehTutup && (
                                            <TableCell data-label="Aksi">
                                                {/* F-I3: server menilai per baris (predikat Tutup, CTRL-1). */}
                                                {row.dapatDitutup === true && <TutupDisposisiButton distribusi={row} onChanged={muatUlang} />}
                                            </TableCell>
                                        )}
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </section>
                )}

                <section aria-label="Linimasa rangkaian" className="space-y-2">
                    <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Linimasa</h3>
                    <div>
                        {d.anggota.map((node, index) => {
                            const item = keItemLinimasa(node, relasiDari)
                            const aksi = item.masked && item.dapatAjukanAkses
                                ? <AjukanAksesButton anggotaId={item.anggotaId} onChanged={muatUlang} />
                                : batalUntuk(item)
                            return <TimelineItem key={node.anggotaId} item={item} isLast={index === d.anggota.length - 1} aksi={aksi} />
                        })}
                    </div>
                    {d.truncated && (
                        <p role="status" className="text-sm text-muted-foreground">
                            Alur surat ini memuat lebih dari 300 surat; hanya 300 pertama yang ditampilkan.
                        </p>
                    )}
                </section>

                {d.rangkaianTerkait.length > 0 && (
                    <section aria-label="Alur surat terkait" className="space-y-2">
                        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Alur surat terkait</h3>
                        <ul className="space-y-1 text-sm">
                            {d.rangkaianTerkait.map((terkait) => (
                                <li key={terkait.id}>
                                    <span className="font-mono">{terkait.kode}</span>
                                    {' · '}{terkait.hubungan === 'lanjutan_dari' ? 'Lanjutan dari' : 'Dilanjutkan oleh'}
                                    {' · '}{STATUS_RANGKAIAN_LABEL[terkait.status] ?? terkait.status}
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                {r.diberkaskanAt && (
                    <p className="text-sm text-muted-foreground">
                        Bukti penutupan berkas: {r.kode}, tgl {r.diberkaskanAt.slice(0, 10)}
                    </p>
                )}
            </CardContent>
        </Card>
    )
}

/** Posisi alur pada enam tahap; dipakai di Lacak Surat, tempat panel tampil tanpa halaman detail surat. */
function PosisiAlur({ detail }) {
    const posisi = kalimatPosisi({ alur: detail })
    return (
        <div className="space-y-3">
            <p className="text-sm"><span className="font-semibold">Tahap {posisi.tahap}/6: {posisi.label}</span> · <span className="text-muted-foreground">{posisi.teks}</span></p>
            <StepperTahap tahap={posisi.tahap} />
        </div>
    )
}

export default AlurSuratPanel
