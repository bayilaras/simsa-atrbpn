import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import dashboardService from '@/services/dashboard.service';

const formatAngka = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const angka = (nilai) => (Number.isFinite(nilai) ? formatAngka.format(nilai) : '—');

const TAHAP = [
    { kunci: 'disposisiKeSelesai', label: 'Disposisi pertama → selesai' },
    { kunci: 'selesaiKeDiarsipkan', label: 'Selesai → diarsipkan' },
    { kunci: 'disposisiKeDiarsipkan', label: 'Disposisi pertama → diarsipkan' },
];

const adalahObjek = (nilai) => Boolean(nilai) && typeof nilai === 'object' && !Array.isArray(nilai);

/** Jawaban yang bentuknya tidak dikenali diperlakukan sebagai gagal muat, bukan sebagai angka nol. */
function kinerjaValid(data) {
    return adalahObjek(data)
        && adalahObjek(data.waktuPenyelesaian)
        && TAHAP.every(({ kunci }) => adalahObjek(data.waktuPenyelesaian[kunci]))
        && adalahObjek(data.verifikasiPemicu)
        && Array.isArray(data.perUnit);
}

function AngkaRingkas({ label, nilai, keterangan }) {
    return (
        <div className="min-w-0 rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{nilai}</p>
            {keterangan && <p className="mt-0.5 text-xs text-muted-foreground">{keterangan}</p>}
        </div>
    );
}

/**
 * Ringkasan kinerja alur surat sampai arsip untuk halaman Pengawasan. Hanya angka
 * agregat; tidak memuat nomor, perihal, atau isi rekaman.
 * `muatUlangKe` berubah setiap kali data pengawasan berhasil dimuat ulang.
 */
export function KartuKinerjaAlur({ muatUlangKe = 0 }) {
    const [keadaan, setKeadaan] = useState({ status: 'memuat', data: null, basi: false });
    const permintaanRef = useRef(0);

    // Tidak mengubah keadaan sebelum jawaban datang: keadaan awal sudah "memuat",
    // dan muat ulang mempertahankan angka yang sedang tampil.
    const ambil = useCallback(async () => {
        const nomor = ++permintaanRef.current;
        try {
            const data = await dashboardService.getKinerjaAlur();
            if (!kinerjaValid(data)) throw new Error('Bentuk ringkasan kinerja tidak dikenali');
            if (nomor !== permintaanRef.current) return;
            setKeadaan({ status: 'siap', data, basi: false });
        } catch (error) {
            if (nomor !== permintaanRef.current) return;
            console.error('Failed to load flow performance summary:', error);
            // Data terakhir yang berhasil dimuat tetap tampil dengan tanda belum diperbarui.
            setKeadaan((lama) => (lama.data ? { ...lama, status: 'siap', basi: true } : { status: 'galat', data: null, basi: false }));
        }
    }, []);

    useEffect(() => {
        async function muatAwal() {
            await ambil();
        }
        void muatAwal();
        return () => { permintaanRef.current += 1; };
    }, [ambil, muatUlangKe]);

    const muat = () => {
        setKeadaan((lama) => (lama.data ? lama : { status: 'memuat', data: null, basi: false }));
        void ambil();
    };

    const { status, data, basi } = keadaan;
    let isi;
    if (status === 'memuat') {
        isi = (
            <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                Memuat ringkasan kinerja…
            </p>
        );
    } else if (status === 'galat') {
        isi = (
            <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4">
                <p className="font-medium">Gagal memuat ringkasan kinerja alur surat dan arsip.</p>
                <p className="mt-1 text-sm">Angka belum tersedia. Periksa koneksi lalu muat ulang.</p>
                <Button variant="outline" className="mt-3" onClick={muat}>Coba lagi</Button>
            </div>
        );
    } else {
        const adaWaktu = TAHAP.some(({ kunci }) => (data.waktuPenyelesaian[kunci].jumlahAlur ?? 0) > 0);
        const kosong = !adaWaktu && !(data.berkasArsip > 0);
        isi = (
            <div className="space-y-5">
                {basi && (
                    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
                        <span>Ringkasan belum dapat diperbarui. Angka di bawah adalah data terakhir yang berhasil dimuat.</span>
                        <Button variant="outline" size="sm" onClick={muat}>Coba lagi</Button>
                    </div>
                )}
                {kosong ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                        Belum ada alur surat yang selesai atau diarsipkan untuk diringkas.
                    </p>
                ) : (
                    <>
                        <div>
                            <h4 className="text-sm font-medium">Rata-rata waktu antartahap</h4>
                            <div className="mt-2 grid gap-3 sm:grid-cols-3">
                                {TAHAP.map(({ kunci, label }) => {
                                    const tahap = data.waktuPenyelesaian[kunci];
                                    const ada = (tahap.jumlahAlur ?? 0) > 0 && Number.isFinite(tahap.rataRataHari);
                                    return (
                                        <AngkaRingkas
                                            key={kunci}
                                            label={label}
                                            nilai={ada ? `${angka(tahap.rataRataHari)} hari` : '—'}
                                            keterangan={ada ? `dari ${angka(tahap.jumlahAlur)} alur surat` : 'Belum ada data'}
                                        />
                                    );
                                })}
                            </div>
                        </div>

                        <div>
                            <h4 className="text-sm font-medium">Berkas arsip dari alur surat</h4>
                            <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                                <AngkaRingkas label="Jumlah berkas arsip" nilai={angka(data.berkasArsip)} />
                                <AngkaRingkas label="Belum ada lokasi simpan" nilai={angka(data.berkasTanpaLokasi)} />
                                <AngkaRingkas label="Tanggal mulai hitung retensi terverifikasi" nilai={angka(data.verifikasiPemicu.terverifikasi)} />
                                <AngkaRingkas label="Tanggal mulai hitung menunggu verifikasi" nilai={angka(data.verifikasiPemicu.menungguVerifikasi)} />
                                <AngkaRingkas label="Tanggal mulai hitung belum dicatat" nilai={angka(data.verifikasiPemicu.belumDicatat)} />
                            </div>
                        </div>

                        {data.perUnit.length === 0 ? (
                            <p className="py-4 text-center text-sm text-muted-foreground">Belum ada berkas arsip yang berasal dari alur surat.</p>
                        ) : (
                            <Table responsive>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Unit Kerja</TableHead>
                                        <TableHead className="text-right">Berkas Arsip</TableHead>
                                        <TableHead className="text-right">Tanpa Lokasi Simpan</TableHead>
                                        <TableHead className="text-right">Mulai Hitung Terverifikasi</TableHead>
                                        <TableHead className="text-right">Menunggu Verifikasi</TableHead>
                                        <TableHead className="text-right">Belum Dicatat</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data.perUnit.map((unit) => (
                                        <TableRow key={unit.unitKerjaId}>
                                            <TableCell data-label="Unit Kerja" className="font-medium">{unit.unitKerjaNama || unit.unitKerjaId}</TableCell>
                                            <TableCell data-label="Berkas Arsip" className="text-right tabular-nums">{angka(unit.berkasArsip)}</TableCell>
                                            <TableCell data-label="Tanpa Lokasi Simpan" className="text-right tabular-nums">{angka(unit.tanpaLokasi)}</TableCell>
                                            <TableCell data-label="Mulai Hitung Terverifikasi" className="text-right tabular-nums">{angka(unit.terverifikasi)}</TableCell>
                                            <TableCell data-label="Menunggu Verifikasi" className="text-right tabular-nums">{angka(unit.menungguVerifikasi)}</TableCell>
                                            <TableCell data-label="Belum Dicatat" className="text-right tabular-nums">{angka(unit.belumDicatat)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </>
                )}
            </div>
        );
    }

    return (
        <Card className="min-w-0 shadow-sm">
            <CardHeader>
                <CardTitle as="h3" className="text-base">Kinerja Alur Surat dan Arsip</CardTitle>
                <CardDescription>
                    Rata-rata waktu dari disposisi pertama sampai selesai dan diarsipkan, kelengkapan lokasi simpan,
                    serta verifikasi tanggal mulai hitung retensi. Data lama tidak dihitung dalam rata-rata waktu.
                </CardDescription>
            </CardHeader>
            <CardContent>{isi}</CardContent>
        </Card>
    );
}

export default KartuKinerjaAlur;
