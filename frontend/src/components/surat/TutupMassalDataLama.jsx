import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker'
import { rangkaianService } from '@/services/rangkaian.service'

export default function TutupMassalDataLama({ onSelesai } = {}) {
    const [ringkasan, setRingkasan] = useState(null)
    const [tahun, setTahun] = useState('')
    const [klasifikasi, setKlasifikasi] = useState({ id: null, kode: '' })
    const [pratinjau, setPratinjau] = useState(null)
    const [pratinjauFilter, setPratinjauFilter] = useState(null)
    const [paham, setPaham] = useState(false)
    const [hasil, setHasil] = useState(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [revisiRingkasan, setRevisiRingkasan] = useState(0)
    const busyLockRef = useRef(false)
    const activeBusySeqRef = useRef(0)
    // Menandai setiap dry-run dengan urutan permintaan; respons dari permintaan yang sudah usang
    // (filter berubah sebelum respons tiba) diabaikan agar pratinjau tidak pernah menampilkan
    // hasil untuk filter yang bukan filter yang sedang aktif.
    const requestSeqRef = useRef(0)

    useEffect(() => {
        let aktif = true
        // Promise.resolve().then(...) mengubah TypeError sinkron (mock/layanan lama) menjadi penolakan yang tertangani.
        Promise.resolve()
            .then(() => rangkaianService.getRingkasanDataLama())
            .then(data => { if (aktif) setRingkasan(data) })
            .catch(() => { if (aktif) setRingkasan({ dapatMenutup: false, perTahun: [] }) })
        return () => { aktif = false }
    }, [revisiRingkasan])

    if (!ringkasan?.dapatMenutup) return null

    const filter = { ...(tahun ? { tahun: Number(tahun) } : {}), ...(klasifikasi.id ? { klasifikasiItemId: klasifikasi.id } : {}) }
    const resetPratinjau = () => {
        requestSeqRef.current += 1
        setPratinjau(null)
        setPratinjauFilter(null)
        setPaham(false)
        setHasil(null)
    }

    const jalankanPratinjau = () => {
        if (busyLockRef.current) return
        resetPratinjau()
        const seq = requestSeqRef.current
        const filterSnapshot = filter
        activeBusySeqRef.current = seq
        busyLockRef.current = true
        setBusy(true)
        setError('')
        rangkaianService.tutupMassalDataLama({ ...filterSnapshot, dryRun: true })
            .then(data => {
                // Abaikan respons usang: filter sudah berubah (resetPratinjau menaikkan requestSeqRef)
                // sejak permintaan ini dikirim.
                if (seq !== requestSeqRef.current) return
                setPratinjau(data)
                setPratinjauFilter(filterSnapshot)
            })
            .catch(err => { if (seq === requestSeqRef.current) setError(err?.message || 'Permintaan gagal.') })
            .finally(() => {
                if (activeBusySeqRef.current === seq) {
                    activeBusySeqRef.current = 0
                    busyLockRef.current = false
                    setBusy(false)
                }
            })
    }

    const jalankanPenerapan = () => {
        if (busyLockRef.current) return
        busyLockRef.current = true
        setBusy(true)
        setError('')
        // Payload penerapan dibangun dari snapshot filter yang tersimpan bersama pratinjau,
        // bukan dari filter langsung, agar penerapan selalu cocok dengan yang sudah dipratinjau.
        const payload = { ...pratinjauFilter, dryRun: false, konfirmasi: true, expectedCount: pratinjau.jumlah }
        rangkaianService.tutupMassalDataLama(payload)
            .then(data => {
                setHasil(data)
                setRevisiRingkasan(v => v + 1)
                onSelesai?.()
            })
            .catch(err => setError(err?.message || 'Permintaan gagal.'))
            .finally(() => {
                busyLockRef.current = false
                setBusy(false)
            })
    }

    return (
        <section aria-labelledby="tutup-massal-judul" className="space-y-3 rounded-md border p-3">
            <h2 id="tutup-massal-judul" className="text-sm font-semibold">Tutup massal data lama</h2>
            <p className="text-xs text-muted-foreground">
                Memberkaskan alur surat data lama berstatus selesai. Unit pengolah memakai nilai tercatat atau unit pencatat;
                klasifikasi memakai klasifikasi berkas/induk atau pilihan di bawah. Maksimal 500 alur surat per penerapan.
            </p>
            <div className="space-y-1.5">
                <Label htmlFor="tutup-massal-tahun">Tahun</Label>
                <select
                    id="tutup-massal-tahun"
                    data-slot="select-trigger"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50"
                    value={tahun}
                    disabled={busy}
                    onChange={event => { setTahun(event.target.value); resetPratinjau() }}
                >
                    <option value="">Semua tahun</option>
                    {ringkasan.perTahun.map(row => <option key={row.tahun} value={row.tahun}>{row.tahun} ({row.jumlah})</option>)}
                </select>
            </div>
            <KlasifikasiPicker id="tutup-massal-klasifikasi" label="Klasifikasi untuk alur surat tanpa klasifikasi" value={klasifikasi.kode}
                disabled={busy}
                onChange={(kode, item) => { setKlasifikasi({ id: item?.id ?? null, kode: kode || '' }); resetPratinjau() }} />
            <Button type="button" variant="outline" disabled={busy} onClick={jalankanPratinjau}>
                {busy && !pratinjau && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                Pratinjau
            </Button>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {pratinjau && !hasil && (
                <div className="space-y-2 text-sm">
                    <p>{pratinjau.jumlah} alur surat siap diberkaskan; {pratinjau.tanpaKlasifikasi} dilewati karena belum berklasifikasi.</p>
                    {pratinjau.terpotong && <p>Hasil lebih dari 500; ulangi setelah penerapan ini.</p>}
                    <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 rounded border-input accent-primary" checked={paham} onChange={event => setPaham(event.target.checked)} />
                        Saya memahami status diberkaskan tidak dapat dibuka kembali.
                    </label>
                    <Button type="button" disabled={busy || !paham || pratinjau.jumlah === 0} onClick={jalankanPenerapan}>
                        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                        {`Tutup massal ${pratinjau.jumlah} rangkaian`}
                    </Button>
                </div>
            )}
            {hasil && <p className="text-sm">{hasil.diterapkan} alur surat diberkaskan.</p>}
        </section>
    )
}
