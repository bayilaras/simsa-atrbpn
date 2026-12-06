import { useCallback, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar';
import { TableSkeleton } from '@/components/skeletons';
import { useToast } from "@/hooks/use-toast";
import { useKunciSimpan } from '@/hooks/use-kunci-simpan';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { tanggalHariIniJakarta } from '@/lib/format-tanggal';
import { pesanGalat } from '@/lib/pesan-galat';
import { autentikasiService } from '@/services/autentikasi.service';
import { arsipElektronikService } from '@/services/arsip-elektronik.service';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';

export default function AutentikasiCreate() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const [loading, jalankanSimpan] = useKunciSimpan();
    const [archives, setArchives] = useState([]);
    const [selectedArchives, setSelectedArchives] = useState([]);
    const [loadingArchives, setLoadingArchives] = useState(true);
    const [archiveError, setArchiveError] = useState(false);
    const { isDirty, setDirty, resetDirty, dialogTinggalkan } = useUnsavedChanges();
    // Pindah halaman setelah simpan menunggu isDirty benar-benar false agar
    // penghalang navigasi tidak menahan berita acara yang sudah tersimpan.
    const [tersimpan, setTersimpan] = useState(false);

    useEffect(() => {
        if (tersimpan && !isDirty) navigate('/autentikasi');
    }, [isDirty, navigate, tersimpan]);

    const ubahIsian = (field, value) => {
        setFormData(lama => ({ ...lama, [field]: value }));
        setDirty();
    };

    const [formData, setFormData] = useState(() => ({
        nomorBeritaAcara: '',
        tanggalAutentikasi: tanggalHariIniJakarta(),
        kegiatan: '',
        tempatDilakukan: 'Kantor Pertanahan',
        jabatanPenandaTangan: 'Kepala Kantor',
    }));

    const fetchEligibleArchives = useCallback(async () => {
        setLoadingArchives(true);
        setArchiveError(false);
        try {
            // Autentikasi links arsip_elektronik rows, not their parent arsip IDs.
            // The server mirrors the create-time CAS gates so the picker cannot
            // offer records that are guaranteed to fail on submission.
            const result = await arsipElektronikService.getAll({
                limit: 100,
                eligibleForAutentikasi: true,
            });
            setArchives(result.data || []);
        } catch (error) {
            console.error(error);
            setArchiveError(true);
            toast({
                title: "Gagal",
                description: "Gagal memuat daftar arsip",
                variant: "destructive"
            });
        } finally {
            setLoadingArchives(false);
        }
    }, [toast]);

    useEffect(() => {
        async function loadInitial() {
            await fetchEligibleArchives();
        }
        void loadInitial();
    }, [fetchEligibleArchives]);

    const handleSelectArchive = (id, checked) => {
        if (checked) {
            setSelectedArchives([...selectedArchives, id]);
            setDirty();
        } else {
            setSelectedArchives(selectedArchives.filter(docId => docId !== id));
            setDirty();
        }
    };

    const handleSelectAll = (checked) => {
        if (checked) {
            setSelectedArchives(archives.map(a => a.id));
            setDirty();
        } else {
            setSelectedArchives([]);
            setDirty();
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (selectedArchives.length === 0) {
            toast({
                title: "Peringatan",
                description: "Pilih minimal satu arsip untuk diautentikasi",
                variant: "warning"
            });
            return;
        }

        if (!formData.nomorBeritaAcara.trim() || !formData.kegiatan.trim()) {
            toast({
                title: "Peringatan",
                description: "Nomor Berita Acara dan Kegiatan wajib diisi.",
                variant: "destructive"
            });
            return;
        }

        await jalankanSimpan(async () => {
            try {
                await autentikasiService.create({
                    ...formData,
                    nomorBeritaAcara: formData.nomorBeritaAcara.trim(),
                    kegiatan: formData.kegiatan.trim(),
                    tempatDilakukan: formData.tempatDilakukan.trim(),
                    jabatanPenandaTangan: formData.jabatanPenandaTangan.trim(),
                    itemArsipIds: selectedArchives
                });

                toast({
                    title: "Sukses",
                    description: "Berita Acara Autentikasi berhasil dibuat",
                    variant: "default"
                });

                resetDirty();
                setTersimpan(true);
            } catch (error) {
                console.error(error);
                toast({
                    title: "Gagal",
                    // Pesan server menyebut isian yang ditolak; teks umum hanya cadangan.
                    description: pesanGalat(error, "Gagal membuat autentikasi"),
                    variant: "destructive"
                });
            }
        });
    };

    return (
        <div className="space-y-6 max-w-5xl mx-auto">
            <div className="flex flex-wrap items-center gap-4">
                <Button variant="ghost" disabled={loading} onClick={() => navigate('/autentikasi')}>
                    <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
                    Kembali
                </Button>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Buat Autentikasi Baru</h1>
                    <p className="text-muted-foreground">Isi detail Berita Acara dan pilih arsip yang akan diautentikasi</p>
                </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
                <Card>
                    <CardHeader>
                        <CardTitle>Data Berita Acara</CardTitle>
                    </CardHeader>
                    <CardContent className="grid md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <Label htmlFor="nomor">Nomor Berita Acara</Label>
                            <Input
                                id="nomor"
                                required
                                maxLength={100}
                                value={formData.nomorBeritaAcara}
                                onChange={e => ubahIsian('nomorBeritaAcara', e.target.value)}
                                placeholder="Contoh: 01/BA-AUT/II/2026"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tanggal">Tanggal Autentikasi</Label>
                            <Input
                                id="tanggal"
                                type="date"
                                required
                                value={formData.tanggalAutentikasi}
                                onChange={e => ubahIsian('tanggalAutentikasi', e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="kegiatan">Nama Kegiatan</Label>
                            <Input
                                id="kegiatan"
                                required
                                maxLength={255}
                                value={formData.kegiatan}
                                onChange={e => ubahIsian('kegiatan', e.target.value)}
                                placeholder="Contoh: Alih Media Arsip Warkah Tahun 2024"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tempat">Tempat Dilakukan</Label>
                            <Input
                                id="tempat"
                                maxLength={150}
                                value={formData.tempatDilakukan}
                                onChange={e => ubahIsian('tempatDilakukan', e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="jabatan">Jabatan Penanda Tangan (Mengetahui)</Label>
                            <Input
                                id="jabatan"
                                maxLength={100}
                                value={formData.jabatanPenandaTangan}
                                onChange={e => ubahIsian('jabatanPenandaTangan', e.target.value)}
                            />
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Pilih Arsip</CardTitle>
                        <CardDescription>
                            Pilih arsip yang telah dialihmedia untuk dimasukkan ke dalam Berita Acara ini.
                            ({selectedArchives.length} terpilih)
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        {loadingArchives ? (
                            <TableSkeleton columns={5} rows={4} />
                        ) : archiveError ? (
                            <GagalMuatDaftar judul="Daftar arsip gagal dimuat" onCobaLagi={fetchEligibleArchives} />
                        ) : (
                            <div className="rounded-md border">
                                <Table responsive>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-12">
                                                <Checkbox
                                                    aria-label="Pilih semua arsip"
                                                    checked={selectedArchives.length === archives.length && archives.length > 0}
                                                    onCheckedChange={handleSelectAll}
                                                />
                                            </TableHead>
                                            <TableHead>Registrasi Elektronik</TableHead>
                                            <TableHead>Arsip Induk</TableHead>
                                            <TableHead>Format</TableHead>
                                            <TableHead>Status Verifikasi</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {archives.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={5} className="text-center py-6 text-muted-foreground">
                                                    Tidak ada arsip tersedia
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            archives.map(archive => (
                                                <TableRow key={archive.id}>
                                                    <TableCell data-label="Pilih">
                                                        <Checkbox
                                                            aria-label={`Pilih arsip ${archive.registrationCode || archive.id}`}
                                                            checked={selectedArchives.includes(archive.id)}
                                                            onCheckedChange={(checked) => handleSelectArchive(archive.id, checked)}
                                                        />
                                                    </TableCell>
                                                    <TableCell data-label="Registrasi Elektronik" className="font-medium">
                                                        {archive.registrationCode || archive.id}
                                                    </TableCell>
                                                    <TableCell data-label="Arsip Induk" className="max-w-xs truncate font-mono text-xs">
                                                        {archive.arsipId}
                                                    </TableCell>
                                                    <TableCell data-label="Format">{archive.formatFile || '-'}</TableCell>
                                                    <TableCell data-label="Status Verifikasi">{archive.statusVerifikasi || '-'}</TableCell>
                                                </TableRow>
                                            ))
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <div className="flex flex-wrap justify-end gap-3">
                    <Button type="button" variant="outline" disabled={loading} onClick={() => navigate('/autentikasi')}>
                        Batal
                    </Button>
                    <Button type="submit" disabled={loading || selectedArchives.length === 0}>
                        {loading
                            ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                            : <Save className="mr-2 h-4 w-4" aria-hidden="true" />}
                        Simpan & Generate Berita Acara
                    </Button>
                </div>
            </form>
            {dialogTinggalkan}
        </div>
    );
}
