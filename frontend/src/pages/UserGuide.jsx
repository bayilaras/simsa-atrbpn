import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
    BookOpen,
    CheckCircle2,
    ChevronRight,
    CircleHelp,
    ExternalLink,
    FileSearch,
    Laptop,
    LockKeyhole,
    Menu,
    Printer,
    Search,
    ShieldCheck,
    Smartphone,
    Users,
} from 'lucide-react'

import { PageHeader } from '@/components/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/context/AuthContext'
import { useAppConfig } from '@/context/app-config-context'
import {
    ALAMAT_PANDUAN_LENGKAP,
    ALL_ROLES,
    BEDA_MENU_ARSIP,
    CATEGORIES,
    GLOSSARY,
    MENU_HARIAN_TU,
    ROLE_FLOWS,
    ROLE_LABELS,
    TROUBLESHOOTING,
    alamatPanduan,
    normalizeSearch,
    resolveGuideSections,
} from './user-guide-data'

/** Tautan ke satu halaman situs panduan; selalu membuka tab baru. */
function TautanPanduan({ docs }) {
    return (
        <a
            href={alamatPanduan(docs.path)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0"
        >
            {docs.label}
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only"> (situs panduan, membuka tab baru)</span>
        </a>
    )
}

export default function UserGuide() {
    const { user } = useAuth()
    const { capabilities } = useAppConfig()
    const currentRole = ALL_ROLES.includes(user?.role) ? user.role : 'semua'
    const [query, setQuery] = useState('')
    const [category, setCategory] = useState('semua')
    const [roleFilter, setRoleFilter] = useState(currentRole)
    const guideSections = useMemo(() => resolveGuideSections(capabilities), [capabilities])

    const filteredSections = useMemo(() => {
        const normalizedQuery = normalizeSearch(query)

        return guideSections.filter((section) => {
            const matchesCategory = category === 'semua' || section.category === category
            const matchesRole = roleFilter === 'semua' || section.roles.includes(roleFilter)
            const searchableText = [
                section.title,
                section.summary,
                ...section.keywords,
                ...section.points,
                ...section.docs.map((item) => item.label),
            ].join(' ').toLocaleLowerCase('id-ID')

            return matchesCategory && matchesRole && (!normalizedQuery || searchableText.includes(normalizedQuery))
        })
    }, [category, guideSections, query, roleFilter])

    const visibleRoleFlows = roleFilter === 'semua'
        ? ROLE_FLOWS
        : ROLE_FLOWS.filter((item) => item.role === roleFilter)

    return (
        <article className="space-y-6 print:space-y-4" aria-labelledby="panduan-title">
            <a
                href="#isi-panduan"
                className="sr-only rounded-md bg-background px-4 py-3 font-medium focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:ring-2 focus:ring-ring"
            >
                Lewati ke isi panduan
            </a>

            <PageHeader
                icon={BookOpen}
                title={<span id="panduan-title">Panduan Pengguna SIMSA</span>}
                description="Ringkasan alur kerja surat dan arsip sesuai peran Anda. Langkah lengkap beserta gambar contoh ada di situs Panduan SIMSA."
                actions={(
                    <div className="flex flex-wrap gap-2 print:hidden">
                        <Button asChild variant="outline" className="min-h-11">
                            <a href={ALAMAT_PANDUAN_LENGKAP} target="_blank" rel="noopener noreferrer">
                                <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
                                Panduan lengkap
                                <span className="sr-only"> (membuka tab baru)</span>
                            </a>
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            onClick={() => window.print()}
                        >
                            <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
                            Cetak panduan
                        </Button>
                    </div>
                )}
            />

            <Alert className="border-primary/30 bg-primary/5 print:border-border print:bg-transparent">
                <CircleHelp className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Panduan ini mengikuti kewenangan pengguna</AlertTitle>
                <AlertDescription>
                    {user ? (
                        <p>Anda masuk sebagai <strong>{ROLE_LABELS[currentRole] || 'Pengguna'}</strong>. Dua peran utama adalah Super Admin dan Admin Unit Kerja. Akun lama tetap mengikuti akses yang sudah diberikan sampai ditetapkan ulang oleh Super Admin.</p>
                    ) : (
                        <p>Panduan ini dapat dipelajari sebelum login dan tidak memuat data operasional. Pilih peran untuk melihat alur yang relevan.</p>
                    )}
                </AlertDescription>
            </Alert>

            <Card className="overflow-hidden border-border/60 print:hidden">
                <CardHeader className="border-b bg-muted/30">
                    <CardTitle className="text-lg">Cari topik panduan</CardTitle>
                    <CardDescription>Masukkan istilah seperti “JRA”, “login”, “surat masuk”, atau “legal hold”.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 pt-5">
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,18rem)]">
                        <div className="space-y-2">
                            <label htmlFor="guide-search" className="text-sm font-medium">Kata kunci</label>
                            <div className="relative">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                <Input
                                    id="guide-search"
                                    type="search"
                                    value={query}
                                    onChange={(event) => setQuery(event.target.value)}
                                    placeholder="Cari bantuan..."
                                    className="min-h-11 pl-10"
                                />
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="guide-role" className="text-sm font-medium">Tampilkan untuk peran</label>
                            <select
                                id="guide-role"
                                data-slot="select-trigger"
                                value={roleFilter}
                                onChange={(event) => setRoleFilter(event.target.value)}
                                className="flex min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                            >
                                <option value="semua">Semua peran</option>
                                {['super_admin', 'admin_unit', ...(!['super_admin', 'admin_unit'].includes(currentRole) && ALL_ROLES.includes(currentRole) ? [currentRole] : [])].map((role) => (
                                    <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Filter kategori panduan">
                        {CATEGORIES.map((item) => (
                            <Button
                                key={item.value}
                                type="button"
                                variant={category === item.value ? 'default' : 'outline'}
                                size="sm"
                                className="min-h-11 shrink-0"
                                aria-pressed={category === item.value}
                                onClick={() => setCategory(item.value)}
                            >
                                {item.label}
                            </Button>
                        ))}
                    </div>

                    <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
                        {filteredSections.length} topik ditemukan untuk {ROLE_LABELS[roleFilter].toLowerCase()}.
                    </p>
                </CardContent>
            </Card>

            <section aria-labelledby="mulai-cepat" className="space-y-4">
                <div>
                    <h2 id="mulai-cepat" className="text-xl font-semibold">Mulai dalam 5 langkah</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Alur dasar yang aman bagi pengguna baru.</p>
                </div>
                <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    {[
                        ['1', 'Login', 'Gunakan akun dinas yang aksesnya sudah diaktifkan.'],
                        ['2', 'Baca Dashboard', 'Kenali ringkasan dan pekerjaan yang relevan.'],
                        ['3', 'Cari dahulu', 'Cegah duplikasi sebelum membuat rekod.'],
                        ['4', 'Periksa metadata', 'Cocokkan data dengan dokumen sumber.'],
                        ['5', 'Periksa hasil', 'Buka kembali detail yang disimpan untuk memastikan datanya benar; akun baca-saja melaporkan koreksi kepada admin unit.'],
                    ].map(([number, title, description]) => (
                        <li key={number} className="rounded-lg border bg-card p-4 print:break-inside-avoid">
                            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" aria-hidden="true">
                                {number}
                            </span>
                            <h3 className="mt-3 font-semibold">{title}</h3>
                            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                        </li>
                    ))}
                </ol>
            </section>

            <section aria-labelledby="empat-menu-harian" className="grid gap-4 lg:grid-cols-2">
                <Card className="border-primary/25 print:break-inside-avoid print:shadow-none">
                    <CardHeader className="pb-3">
                        <CardTitle as="h2" id="empat-menu-harian" className="text-lg">
                            Cukup 4 Menu untuk Kerja Harian TU
                        </CardTitle>
                        <CardDescription>
                            Pengguna baru tidak perlu membuka semua menu di sidebar. Anda juga dapat menyalakan <strong>Mode ringkas</strong> di sidebar agar hanya menu harian yang tampil.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {MENU_HARIAN_TU.map((item, idx) => (
                            <div key={item.menu} className="flex items-start justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                                <div className="min-w-0 space-y-1">
                                    <p className="text-sm font-semibold text-foreground">{idx + 1}. {item.menu}</p>
                                    <p className="text-xs leading-relaxed text-muted-foreground">{item.kapanDipakai}</p>
                                </div>
                                <Button asChild variant="outline" size="sm" className="shrink-0 print:hidden">
                                    <Link to={item.tujuan}>Buka</Link>
                                </Button>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="border-border/60 print:break-inside-avoid print:shadow-none">
                    <CardHeader className="pb-3">
                        <CardTitle as="h2" className="text-lg">
                            Bedanya Menu-Menu Arsip
                        </CardTitle>
                        <CardDescription>
                            Panduan singkat agar tidak tertukar saat memilih menu kearsipan.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <dl className="space-y-3">
                            {BEDA_MENU_ARSIP.map(([nama, arti]) => (
                                <div key={nama} className="rounded-lg border bg-card p-3">
                                    <dt className="text-sm font-semibold text-foreground">{nama}</dt>
                                    <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">{arti}</dd>
                                </div>
                            ))}
                        </dl>
                    </CardContent>
                </Card>
            </section>

            <nav aria-label="Daftar topik panduan" className="rounded-lg border bg-muted/20 p-4 print:hidden">
                <p className="text-sm font-semibold">Lompat ke topik</p>
                <div className="mt-3 flex flex-wrap gap-2">
                    {filteredSections.map((section) => (
                        <a
                            key={section.id}
                            href={`#${section.id}`}
                            className="inline-flex min-h-11 items-center rounded-md border bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {section.title}
                        </a>
                    ))}
                </div>
            </nav>

            <section id="isi-panduan" aria-labelledby="alur-fitur" className="scroll-mt-20 space-y-4">
                <div>
                    <h2 id="alur-fitur" className="text-xl font-semibold">Ringkasan per fitur</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Setiap topik memuat intinya saja. Tautan “Langkah lengkap” membuka urutan langkah beserta gambar contoh di situs Panduan SIMSA.</p>
                </div>

                {filteredSections.length > 0 ? (
                    <div className="grid gap-4 xl:grid-cols-2">
                        {filteredSections.map((section) => {
                            const Icon = section.icon
                            const action = section.actionByRole?.[currentRole] || section.action

                            return (
                                <Card key={section.id} id={section.id} className="scroll-mt-20 border-border/60 print:break-inside-avoid print:shadow-none">
                                    <CardHeader>
                                        <div className="flex items-start gap-3">
                                            <span className="mt-0.5 inline-flex rounded-md bg-accent p-2 text-accent-foreground" aria-hidden="true">
                                                <Icon className="h-5 w-5" />
                                            </span>
                                            <div className="min-w-0">
                                                <CardTitle as="h3" className="text-lg">{section.title}</CardTitle>
                                                <CardDescription className="mt-1">{section.summary}</CardDescription>
                                            </div>
                                        </div>
                                    </CardHeader>
                                    <CardContent className="space-y-4">
                                        <ul className="space-y-3">
                                            {section.points.map((point) => (
                                                <li key={point} className="flex gap-3 text-sm leading-relaxed">
                                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                                                    <span>{point}</span>
                                                </li>
                                            ))}
                                        </ul>
                                        <div className="rounded-md bg-muted/40 px-3 py-2 text-sm print:bg-transparent print:px-0">
                                            <p className="font-medium">Langkah lengkap dengan gambar</p>
                                            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1" aria-label={`Halaman situs panduan untuk ${section.title}`}>
                                                {section.docs.map((item) => (
                                                    <li key={item.path}><TautanPanduan docs={item} /></li>
                                                ))}
                                            </ul>
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 print:hidden">
                                            <div className="flex flex-wrap gap-1.5" aria-label="Peran yang dapat mengakses fitur">
                                                {section.roles.filter(role => ['super_admin', 'admin_unit'].includes(role)).map((role) => (
                                                    <Badge key={role} variant="secondary">{ROLE_LABELS[role]}</Badge>
                                                ))}
                                            </div>
                                            {action && section.roles.includes(currentRole) && (
                                                <Button asChild variant="outline" className="min-h-11">
                                                    <Link to={action.to}>
                                                        {action.label}
                                                        <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
                                                    </Link>
                                                </Button>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>
                            )
                        })}
                    </div>
                ) : (
                    <div className="rounded-lg border border-dashed p-8 text-center" role="status">
                        <FileSearch className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden="true" />
                        <h3 className="mt-3 font-semibold">Topik tidak ditemukan</h3>
                        <p className="mt-1 text-sm text-muted-foreground">Coba istilah yang lebih singkat atau pilih “Semua topik”.</p>
                        <Button
                            type="button"
                            variant="outline"
                            className="mt-4 min-h-11"
                            onClick={() => {
                                setQuery('')
                                setCategory('semua')
                            }}
                        >
                            Hapus pencarian
                        </Button>
                    </div>
                )}
            </section>

            <section aria-labelledby="panduan-peran" className="space-y-4">
                <div>
                    <h2 id="panduan-peran" className="text-xl font-semibold">Ringkasan menurut peran</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Setiap tindakan tetap mengikuti unit kerja dan kewenangan akun.</p>
                </div>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {visibleRoleFlows.map((item) => (
                        <Card key={item.role} className="print:break-inside-avoid print:shadow-none">
                            <CardHeader>
                                <div className="flex items-center gap-2">
                                    <Users className="h-5 w-5 text-primary" aria-hidden="true" />
                                    <CardTitle as="h3" className="text-lg">{item.title}</CardTitle>
                                </div>
                                <CardDescription>{item.description}</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <ol className="space-y-2 text-sm">
                                    {item.flow.map((step, index) => (
                                        <li key={step} className="flex gap-2">
                                            <span className="font-semibold text-primary">{index + 1}.</span>
                                            <span>{step}</span>
                                        </li>
                                    ))}
                                </ol>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            </section>

            <section aria-labelledby="istilah" className="space-y-4">
                <div>
                    <h2 id="istilah" className="text-xl font-semibold">Istilah penting</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Kosakata singkat untuk membantu pengguna baru.</p>
                </div>
                <dl className="grid gap-3 md:grid-cols-2">
                    {GLOSSARY.map(([term, definition]) => (
                        <div key={term} className="rounded-lg border bg-card p-4 print:break-inside-avoid">
                            <dt className="font-semibold">{term}</dt>
                            <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{definition}</dd>
                        </div>
                    ))}
                </dl>
            </section>

            <section aria-labelledby="masalah-umum" className="space-y-4">
                <div>
                    <h2 id="masalah-umum" className="text-xl font-semibold">Masalah umum</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Langkah awal sebelum menghubungi administrator.</p>
                </div>
                <div className="space-y-3">
                    {TROUBLESHOOTING.map((item) => (
                        <details key={item.problem} className="group rounded-lg border bg-card print:break-inside-avoid" open={false}>
                            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                                {item.problem}
                                <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
                            </summary>
                            <div className="space-y-2 border-t px-4 py-3 text-sm leading-relaxed">
                                <p className="text-muted-foreground">{item.answer}</p>
                                {item.docs && <p>Selengkapnya: <TautanPanduan docs={item.docs} /></p>}
                            </div>
                        </details>
                    ))}
                </div>
                <p className="text-sm text-muted-foreground">
                    Masalah lain dan cara menanganinya:{' '}
                    <TautanPanduan docs={{ label: 'Pemecahan masalah', path: '/panduan-pengguna#17-pemecahan-masalah' }} />
                </p>
            </section>

            <section aria-labelledby="praktik-aman" className="space-y-4">
                <div>
                    <h2 id="praktik-aman" className="text-xl font-semibold">Tips keamanan, perangkat seluler, dan aksesibilitas</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Kebiasaan sederhana untuk penggunaan yang lebih aman dan nyaman.</p>
                </div>
                <div className="grid gap-4 lg:grid-cols-3">
                    <Card className="print:break-inside-avoid print:shadow-none">
                        <CardHeader>
                            <div className="flex items-center gap-2">
                                <LockKeyhole className="h-5 w-5 text-primary" aria-hidden="true" />
                                <CardTitle as="h3" className="text-lg">Keamanan</CardTitle>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <ul className="space-y-2 text-sm text-muted-foreground">
                                <li>• Jangan berbagi akun, kata sandi, atau berkas arsip melalui saluran tidak resmi.</li>
                                <li>• Verifikasi rekod dan penerima sebelum mengunduh atau meneruskan dokumen.</li>
                                <li>• Keluar dari aplikasi setelah memakai perangkat bersama.</li>
                            </ul>
                        </CardContent>
                    </Card>
                    <Card className="print:break-inside-avoid print:shadow-none">
                        <CardHeader>
                            <div className="flex items-center gap-2">
                                <Smartphone className="h-5 w-5 text-primary" aria-hidden="true" />
                                <CardTitle as="h3" className="text-lg">Ponsel & tablet</CardTitle>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <ul className="space-y-2 text-sm text-muted-foreground">
                                <li>• Gunakan tombol <Menu className="inline h-4 w-4" aria-label="menu" /> di header untuk membuka sidebar.</li>
                                <li>• Geser tabel secara horizontal bila kolom belum terlihat.</li>
                                <li>• Untuk input panjang, gunakan layar lanskap atau komputer bila memungkinkan.</li>
                            </ul>
                        </CardContent>
                    </Card>
                    <Card className="print:break-inside-avoid print:shadow-none">
                        <CardHeader>
                            <div className="flex items-center gap-2">
                                <Laptop className="h-5 w-5 text-primary" aria-hidden="true" />
                                <CardTitle as="h3" className="text-lg">Aksesibilitas</CardTitle>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <ul className="space-y-2 text-sm text-muted-foreground">
                                <li>• Gunakan Tab dan Shift+Tab untuk berpindah kontrol dengan papan ketik.</li>
                                <li>• Perbesar tampilan browser bila teks terlalu kecil; susunan halaman akan menyesuaikan.</li>
                                <li>• Gunakan judul bagian dan tombol lompat topik untuk menavigasi lebih cepat.</li>
                            </ul>
                        </CardContent>
                    </Card>
                </div>
            </section>

            <Alert className="print:break-inside-avoid">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Butuh bantuan lebih lanjut?</AlertTitle>
                <AlertDescription>
                    <p>
                        Panduan lengkap tersedia di situs Panduan SIMSA:{' '}
                        <a href={ALAMAT_PANDUAN_LENGKAP} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-4">
                            {ALAMAT_PANDUAN_LENGKAP.replace('https://', '')}
                            <span className="sr-only"> (membuka tab baru)</span>
                        </a>.
                    </p>
                    <p className="mt-2">Hubungi Super Admin unit Anda bila masih ada kendala.</p>
                    <p className="mt-2">
                        Catat halaman, waktu kejadian, dan pesan kesalahan sebelum menghubungi. Jangan menyertakan kata sandi atau mengirim dokumen arsip melalui kanal bantuan yang tidak disetujui.
                    </p>
                </AlertDescription>
            </Alert>
        </article>
    )
}
