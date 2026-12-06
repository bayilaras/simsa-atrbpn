
import { useCallback, useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { useKunciSimpan } from '@/hooks/use-kunci-simpan';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { pesanGalat } from '@/lib/pesan-galat';
import { useAuth } from '@/context/AuthContext';
import { layananArsipService } from '@/services/layanan-arsip.service';
import { arsipService } from '@/services/arsip.service';
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope';
import { bacaBilanganBulat } from '@/lib/isian-angka';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";

export default function LayananArsipCreate() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user } = useAuth();
    const [loading, jalankanSimpan] = useKunciSimpan();
    const { isDirty, setDirty, resetDirty, dialogTinggalkan } = useUnsavedChanges();
    // Pindah halaman setelah simpan menunggu isDirty benar-benar false agar
    // penghalang navigasi tidak menahan permohonan yang sudah terkirim.
    const [tersimpan, setTersimpan] = useState(false);

    useEffect(() => {
        if (tersimpan && !isDirty) navigate('/layanan-arsip');
    }, [isDirty, navigate, tersimpan]);

    const ubahIsian = (field, value) => {
        setFormData(lama => ({ ...lama, [field]: value }));
        setDirty();
    };

    // Form Data
    const [formData, setFormData] = useState({
        jenisLayanan: 'penggandaan', // 'penggandaan' | 'legalisasi'
        arsipId: '',
        // Teks mentah; diubah menjadi bilangan saat dikirim.
        jumlahRangkap: '1',
        keperluan: '',
        keterangan: ''
    });

    // Arsip Selection state
    const [selectedArsip, setSelectedArsip] = useState(null);
    const [arsipList, setArsipList] = useState([]);
    const [loadingArsip, setLoadingArsip] = useState(false);
    const [arsipError, setArsipError] = useState('');
    const [searchArsip, setSearchArsip] = useState('');
    const debouncedSearchArsip = useDebouncedValue(searchArsip, 300);
    const arsipSeqRef = useRef(0);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const effectiveUnitKerjaId = resolveEffectiveUnitKerjaId(user) || undefined;

    const fetchArsip = useCallback(async () => {
        const seq = ++arsipSeqRef.current;
        setLoadingArsip(true);
        setArsipError('');
        try {
            const result = await arsipService.getAll({
                search: debouncedSearchArsip,
                limit: 10,
                unitKerjaId: effectiveUnitKerjaId,
            });
            if (seq !== arsipSeqRef.current) return;
            setArsipList(result.data || []);
        } catch (error) {
            if (seq !== arsipSeqRef.current) return;
            console.error(error);
            setArsipError(pesanGalat(error, 'Daftar arsip gagal dimuat.'));
        } finally {
            if (seq === arsipSeqRef.current) setLoadingArsip(false);
        }
    }, [debouncedSearchArsip, effectiveUnitKerjaId]);

    useEffect(() => {
        if (!isDialogOpen) return undefined;
        async function runFetch() {
            await fetchArsip();
        }
        void runFetch();
        return undefined;
    }, [fetchArsip, isDialogOpen]);

    const handleSelectArsip = (arsip) => {
        setSelectedArsip(arsip);
        ubahIsian('arsipId', arsip.id);
        setIsDialogOpen(false);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!formData.arsipId) {
            toast({
                title: "Gagal",
                description: "Silakan pilih arsip terlebih dahulu",
                variant: "destructive"
            });
            return;
        }

        const jumlahRangkap = bacaBilanganBulat(formData.jumlahRangkap, { label: 'Jumlah rangkap', min: 1, max: 100 });
        if (jumlahRangkap.kosong || jumlahRangkap.galat) {
            toast({
                title: "Gagal",
                description: jumlahRangkap.galat || 'Jumlah rangkap wajib diisi (1 sampai 100).',
                variant: "destructive"
            });
            return;
        }

        const keperluan = formData.keperluan.trim();
        if (!keperluan) {
            toast({
                title: "Gagal",
                description: "Keperluan layanan wajib diisi.",
                variant: "destructive"
            });
            return;
        }

        await jalankanSimpan(async () => {
            try {
                await layananArsipService.create({
                    ...formData,
                    keperluan,
                    keterangan: formData.keterangan.trim(),
                    jumlahRangkap: jumlahRangkap.nilai,
                });
                toast({
                    title: "Sukses",
                    description: "Permohonan layanan berhasil diajukan",
                });
                resetDirty();
                setTersimpan(true);
            } catch (error) {
                console.error(error);
                toast({
                    title: "Gagal",
                    // Pesan server menyebut isian yang ditolak; teks umum hanya cadangan.
                    description: pesanGalat(error, "Gagal mengajukan permohonan"),
                    variant: "destructive"
                });
            }
        });
    };

    return (
        <div className="max-w-3xl mx-auto space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" disabled={loading} onClick={() => navigate('/layanan-arsip')}>
                    <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
                    Kembali
                </Button>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Buat Permohonan Baru</h1>
                    <p className="text-muted-foreground">Ajukan permohonan penggandaan atau legalisasi arsip</p>
                </div>
            </div>

            <form onSubmit={handleSubmit}>
                <Card>
                    <CardHeader>
                        <CardTitle>Formulir Permohonan</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <FormField label="Jenis Layanan" className="space-y-2">
                            {({ id }) => (
                                <Select
                                    value={formData.jenisLayanan}
                                    onValueChange={(val) => ubahIsian('jenisLayanan', val)}
                                >
                                    <SelectTrigger id={id}>
                                        <SelectValue placeholder="Pilih jenis layanan" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="penggandaan">Penggandaan (Fotokopi/Salinan digital)</SelectItem>
                                        <SelectItem value="legalisasi">Legalisasi (Pengesahan sesuai asli)</SelectItem>
                                    </SelectContent>
                                </Select>
                            )}
                        </FormField>

                        <div className="space-y-2">
                            <p className="text-sm font-medium leading-none">Pilih Arsip</p>
                            <div className="flex flex-wrap gap-2">
                                <div className="flex-1 p-3 border rounded-md bg-muted/20">
                                    {selectedArsip ? (
                                        <div>
                                            <div className="font-medium">{selectedArsip.nomorBerkas}</div>
                                            <div className="text-sm text-muted-foreground">{selectedArsip.uraianBerkas}</div>
                                            <div className="text-xs text-muted-foreground mt-1">Tahun: {selectedArsip.tahun}</div>
                                        </div>
                                    ) : (
                                        <div className="text-muted-foreground italic">Belum ada arsip dipilih</div>
                                    )}
                                </div>
                                <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                                    <DialogTrigger asChild>
                                        <Button type="button" variant="outline" disabled={loading}>Cari Arsip</Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-2xl">
                                        <DialogHeader>
                                            <DialogTitle>Pilih Arsip</DialogTitle>
                                            <DialogDescription className="sr-only">
                                                Cari dan pilih arsip yang akan dimohonkan penggandaan atau legalisasinya.
                                            </DialogDescription>
                                        </DialogHeader>
                                        <div className="space-y-4 py-4">
                                            <Input
                                                aria-label="Cari arsip"
                                                placeholder="Cari nomor berkas atau uraian..."
                                                value={searchArsip}
                                                onChange={(e) => setSearchArsip(e.target.value)}
                                            />
                                            <div className="max-h-[300px] overflow-y-auto border rounded-md">
                                                {loadingArsip ? (
                                                    <div role="status" className="p-4 text-center">Memuat arsip…</div>
                                                ) : arsipError ? (
                                                    <div role="alert" className="p-4 text-center space-y-2">
                                                        <p className="text-sm text-destructive">{arsipError}</p>
                                                        <Button type="button" variant="outline" size="sm" onClick={fetchArsip}>Coba Lagi</Button>
                                                    </div>
                                                ) : arsipList.length === 0 ? (
                                                    <div className="p-4 text-center text-muted-foreground">Tidak ditemukan</div>
                                                ) : (
                                                    <div className="divide-y">
                                                        {arsipList.map(arsip => (
                                                            <button
                                                                type="button"
                                                                key={arsip.id}
                                                                className="w-full p-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                                                onClick={() => handleSelectArsip(arsip)}
                                                            >
                                                                <div className="font-medium">{arsip.nomorBerkas}</div>
                                                                <div className="text-sm">{arsip.uraianBerkas}</div>
                                                                <div className="text-xs text-muted-foreground flex gap-2 mt-1">
                                                                    <span>Tahun: {arsip.tahun}</span>
                                                                    <span>•</span>
                                                                    <span>Unit: {arsip.unitKerja?.name || arsip.unitKerja?.nama || arsip.unitKerjaId || '-'}</span>
                                                                </div>
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </DialogContent>
                                </Dialog>
                            </div>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <FormField label="Jumlah Rangkap" className="space-y-2">
                                {({ id }) => (
                                    <Input
                                        id={id}
                                        type="number"
                                        inputMode="numeric"
                                        min="1"
                                        max="100"
                                        value={formData.jumlahRangkap}
                                        onChange={(e) => ubahIsian('jumlahRangkap', e.target.value)}
                                    />
                                )}
                            </FormField>
                        </div>

                        <FormField label="Keperluan" className="space-y-2">
                            {({ id }) => (
                                <Textarea
                                    id={id}
                                    placeholder="Jelaskan keperluan pengajuan layanan ini..."
                                    maxLength={2000}
                                    value={formData.keperluan}
                                    onChange={(e) => ubahIsian('keperluan', e.target.value)}
                                    required
                                />
                            )}
                        </FormField>

                        <FormField label="Keterangan Tambahan (Opsional)" className="space-y-2">
                            {({ id }) => (
                                <Textarea
                                    id={id}
                                    placeholder="Catatan tambahan..."
                                    maxLength={2000}
                                    value={formData.keterangan}
                                    onChange={(e) => ubahIsian('keterangan', e.target.value)}
                                />
                            )}
                        </FormField>

                        <div className="flex justify-end gap-2 pt-4">
                            <Button type="button" variant="ghost" disabled={loading} onClick={() => navigate('/layanan-arsip')}>
                                Batal
                            </Button>
                            <Button type="submit" disabled={loading}>
                                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                Ajukan Permohonan
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </form>
            {dialogTinggalkan}
        </div>
    );
}
