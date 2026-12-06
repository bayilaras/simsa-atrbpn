import { useState } from 'react'
import { ArrowRight, Archive, BookOpen, ClipboardList, Eye, EyeOff, Inbox, MailOpen, Search, Send } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

const STORAGE_KEY = 'simsa_dashboard_mulai_cepat_tersembunyi'

function bacaTersembunyi() {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
        return false
    }
}

const LANGKAH_ADMIN = [
    {
        nomor: '1',
        judul: 'Surat Masuk',
        ringkas: 'Catat surat baru, pilih PDF berteks agar terisi otomatis, atau klik Simpan & Arsipkan.',
        tujuan: '/surat/masuk/tambah',
        aksi: 'Catat sekarang',
        icon: MailOpen,
    },
    {
        nomor: '2',
        judul: 'Disposisi',
        ringkas: 'Terima, proses, atau teruskan disposisi surat yang dikirim ke unit kerja Anda.',
        tujuan: '/distribusi',
        aksi: 'Buka disposisi',
        icon: Inbox,
    },
    {
        nomor: '3',
        judul: 'Surat Keluar',
        ringkas: 'Catat surat keluar, gunakan penomoran otomatis/manual, lalu ajukan persetujuan.',
        tujuan: '/surat/keluar/tambah',
        aksi: 'Buat surat keluar',
        icon: Send,
    },
    {
        nomor: '4',
        judul: 'Lacak & Arsip',
        ringkas: 'Cari nomor surat, lihat rangkaian tindak lanjut, atau temukan lokasi ordner fisik.',
        tujuan: '/surat/lacak',
        aksi: 'Lacak surat',
        icon: Search,
    },
]

const LANGKAH_BACA = [
    {
        nomor: '1',
        judul: 'Lacak Surat',
        ringkas: 'Telusuri riwayat surat masuk dan keluar yang Anda berwenang membacanya.',
        tujuan: '/surat/lacak',
        aksi: 'Buka lacak',
        icon: Search,
    },
    {
        nomor: '2',
        judul: 'Daftar Surat',
        ringkas: 'Lihat detail surat masuk maupun surat keluar beserta berkas lampirannya.',
        tujuan: '/surat/masuk',
        aksi: 'Lihat surat',
        icon: MailOpen,
    },
    {
        nomor: '3',
        judul: 'Arsip Aktif',
        ringkas: 'Temukan nomor berkas, uraian, dan letak penyimpanan fisik arsip unit.',
        tujuan: '/arsip/masuk',
        aksi: 'Buka arsip',
        icon: Archive,
    },
    {
        nomor: '4',
        judul: 'Layanan Arsip',
        ringkas: 'Ajukan permohonan peminjaman atau salinan berkas arsip ke admin unit.',
        tujuan: '/layanan-arsip',
        aksi: 'Buka layanan',
        icon: ClipboardList,
    },
]

export function MulaiCepatHarian({ isAdmin, onNavigate }) {
    const [tersembunyi, setTersembunyi] = useState(bacaTersembunyi)

    const ubahTampilan = (next) => {
        setTersembunyi(next)
        try {
            window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
        } catch {
            // Abaikan bila penyimpanan browser tidak tersedia.
        }
    }

    if (tersembunyi) {
        return (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border/70 bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
                <span>Panduan cepat 4 menu harian sedang disembunyikan.</span>
                <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => ubahTampilan(false)}>
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Tampilkan panduan cepat
                </Button>
            </div>
        )
    }

    const daftar = isAdmin ? LANGKAH_ADMIN : LANGKAH_BACA

    return (
        <Card className="border-primary/20 bg-primary/[0.02] shadow-sm" aria-label="Mulai cepat 4 tugas harian">
            <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <CardTitle as="h2" className="text-base font-semibold">
                        Mulai Cepat — 4 Menu Harian
                    </CardTitle>
                    <CardDescription>
                        {isAdmin
                            ? 'Untuk pekerjaan harian TU, cukup gunakan 4 menu inti berikut. Menu kearsipan lanjutan di sidebar hanya dipakai berkala.'
                            : 'Gunakan 4 menu inti berikut untuk mencari surat, melihat arsip, dan mengajukan layanan arsip.'}
                    </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => onNavigate('/panduan')}>
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Panduan 5 Menit
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 gap-1.5 text-muted-foreground"
                        onClick={() => ubahTampilan(true)}
                    >
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        Sembunyikan
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="pt-0">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {daftar.map((item) => {
                        const Icon = item.icon
                        return (
                            <button
                                key={item.nomor}
                                type="button"
                                onClick={() => onNavigate(item.tujuan)}
                                className="group flex min-h-11 flex-col justify-between rounded-lg border border-border/70 bg-card p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <div className="space-y-1.5">
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                                            {item.nomor}
                                        </span>
                                        <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                                        <span className="text-sm font-semibold text-foreground">{item.judul}</span>
                                    </div>
                                    <p className="text-xs leading-relaxed text-muted-foreground">{item.ringkas}</p>
                                </div>
                                <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary group-hover:underline">
                                    {item.aksi}
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </span>
                            </button>
                        )
                    })}
                </div>
            </CardContent>
        </Card>
    )
}
