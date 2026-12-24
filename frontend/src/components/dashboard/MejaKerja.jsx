import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Archive, ClipboardCheck, Hourglass } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import rangkaianService from '@/services/rangkaian.service'
import { EMBER_MEJA_KERJA, LABEL_KATEGORI_PERLU_DILENGKAPI } from '@/lib/perlu-dilengkapi'
import { ADMIN_ROLES } from '@/lib/role-access'

const IKON_EMBER = { perlu_tindakan: ClipboardCheck, menunggu_pihak_lain: Hourglass, siap_diarsipkan: Archive }
const KETERANGAN_EMBER = {
    perlu_tindakan: 'Surat dan disposisi yang menunggu langkah dari unit Anda.',
    menunggu_pihak_lain: 'Surat keluar yang belum lengkap kaitannya dengan surat lain.',
    siap_diarsipkan: 'Alur yang sudah selesai dan berkas arsip yang masih perlu dilengkapi.',
}
// Kategori data lama tidak ikut ringkasan bawaan; tautannya langsung membuka daftar data lama.
const KATEGORI_DATA_LAMA = new Set(['berkas_tanpa_arsip'])

const tautanKategori = kode => `/surat/lacak?tab=perlu-dilengkapi&kategori=${kode}${KATEGORI_DATA_LAMA.has(kode) ? '&dataLama=1' : ''}`

/**
 * Meja Kerja: satu ringkasan pekerjaan harian dalam tiga kelompok. Angkanya berasal dari
 * ringkasan "Perlu Dilengkapi" yang sama dengan lencana menu, jadi keduanya selalu sejalan.
 */
export function MejaKerja({ aktif, peran }) {
    const [ringkasan, setRingkasan] = useState(null)

    useEffect(() => {
        if (!aktif) return undefined
        const controller = new AbortController()
        rangkaianService.ringkasanPerluDilengkapi({}, { signal: controller.signal })
            .then(data => setRingkasan(data ?? null))
            // Ringkasan ini pelengkap: bila gagal dimuat, dashboard tetap tampil tanpa kartu ini.
            .catch(() => {})
        return () => controller.abort()
    }, [aktif])

    if (!aktif || !ringkasan?.perKategori) return null
    const jumlah = kode => Number(ringkasan.perKategori[kode]) || 0

    return (
        <section aria-label="Meja Kerja" className="space-y-3">
            <div>
                <h2 className="text-lg font-semibold">Meja Kerja</h2>
                <p className="text-sm text-muted-foreground">Pekerjaan yang menunggu, dikelompokkan menurut siapa yang harus bertindak.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
                {EMBER_MEJA_KERJA.map((ember) => {
                    const Ikon = IKON_EMBER[ember.kunci]
                    const total = ember.kategori.reduce((jumlahEmber, kode) => jumlahEmber + jumlah(kode), 0)
                    return (
                        <Card key={ember.kunci} data-ember={ember.kunci}>
                            <CardHeader className="pb-2">
                                <CardTitle className="flex items-center justify-between gap-2 text-base">
                                    <span className="flex items-center gap-2"><Ikon aria-hidden="true" className="h-4 w-4 text-muted-foreground" />{ember.judul}</span>
                                    <span className="text-2xl font-semibold tabular-nums" aria-label={`${total} butir`}>{total}</span>
                                </CardTitle>
                                <CardDescription>{KETERANGAN_EMBER[ember.kunci]}</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <ul className="space-y-1 text-sm">
                                    {ember.kategori.map(kode => (
                                        <li key={kode}>
                                            <Link to={tautanKategori(kode)} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                                <span>{LABEL_KATEGORI_PERLU_DILENGKAPI[kode]}</span>
                                                <span className="flex items-center gap-1 tabular-nums text-muted-foreground">
                                                    {KATEGORI_DATA_LAMA.has(kode) ? 'Lihat' : jumlah(kode)}
                                                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                                                </span>
                                            </Link>
                                        </li>
                                    ))}
                                    {ember.kunci === 'siap_diarsipkan' && ADMIN_ROLES.includes(peran) && (
                                        <li>
                                            <Link to="/retention-governance" className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                                <span>Verifikasi Tanggal Mulai Hitung Retensi</span>
                                                <span className="flex items-center gap-1 text-muted-foreground">Buka<ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></span>
                                            </Link>
                                        </li>
                                    )}
                                </ul>
                            </CardContent>
                        </Card>
                    )
                })}
            </div>
        </section>
    )
}

export default MejaKerja
