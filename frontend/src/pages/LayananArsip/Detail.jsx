
import { useCallback, useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle, XCircle, Printer, Stamp, FileText, User, Calendar, MessageSquare, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useKunciSimpan } from '@/hooks/use-kunci-simpan';
import { layananArsipService } from '@/services/layanan-arsip.service';
import { formatTanggalPola } from '@/lib/format-tanggal';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    DialogFooter,
} from "@/components/ui/dialog";
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';
import { layananUserInitial, layananUserName } from './layanan-display';
import { pesanGalat } from '@/lib/pesan-galat';

export default function LayananArsipDetail() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user } = useAuth();
    const canManage = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'].includes(user?.role);
    const [loading, setLoading] = useState(true);
    // Gagal dimuat (jaringan, server) berbeda dari permohonan yang tidak ada.
    const [gagalMuat, setGagalMuat] = useState(false);
    const [data, setData] = useState(null);
    const [processing, jalankanProses] = useKunciSimpan();

    // Approval state
    const [notes, setNotes] = useState('');
    const [actionType, setActionType] = useState(null); // 'approve' | 'reject' | 'complete'
    const [isDialogOpen, setIsDialogOpen] = useState(false);

    const fetchDetail = useCallback(async () => {
        setLoading(true);
        try {
            const result = await layananArsipService.getById(id);
            setData(result);
            setGagalMuat(false);
        } catch (error) {
            console.error(error);
            setGagalMuat(error?.status !== 404);
            toast({ title: "Gagal", description: pesanGalat(error, "Gagal memuat detail permohonan"), variant: "destructive" });
        } finally {
            setLoading(false);
        }
    }, [id, toast]);

    useEffect(() => {
        async function loadInitial() {
            await fetchDetail();
        }
        void loadInitial();
    }, [fetchDetail]);

    const handleAction = async () => {
        if (!actionType) return;

        await jalankanProses(async () => {
            try {
                let status = 'diproses';
                if (actionType === 'reject') status = 'ditolak';
                if (actionType === 'complete') status = 'selesai';

                await layananArsipService.updateStatus(id, status, notes);
                toast({ title: "Sukses", description: "Status berhasil diperbarui" });
                fetchDetail();
                setIsDialogOpen(false);
            } catch (error) {
                // Pesan server (mis. status sudah berubah) lebih jelas daripada pesan umum.
                toast({ title: "Gagal", description: pesanGalat(error, "Gagal memperbarui status"), variant: "destructive" });
            }
        });
    };

    const openDialog = (type) => {
        setActionType(type);
        setNotes('');
        setIsDialogOpen(true);
    };

    if (loading) {
        return (
            <div role="status" className="flex items-center justify-center h-[50vh] gap-2 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>Memuat detail permohonan...</span>
            </div>
        );
    }
    if (!data) {
        return (
            <div role="alert" className="mx-auto mt-20 max-w-md space-y-4 p-8 text-center">
                <h1 className="text-2xl font-bold">{gagalMuat ? 'Permohonan Gagal Dimuat' : 'Permohonan Tidak Ditemukan'}</h1>
                <p className="text-muted-foreground">
                    {gagalMuat
                        ? 'Detail permohonan belum dapat dimuat. Permohonan ini belum tentu terhapus; periksa koneksi, lalu coba lagi.'
                        : 'Permohonan layanan yang Anda cari tidak tersedia atau telah dihapus.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                    {gagalMuat && <Button type="button" onClick={() => fetchDetail()}>Coba lagi</Button>}
                    <Button type="button" variant="outline" onClick={() => navigate('/layanan-arsip')}>
                        <ArrowLeft aria-hidden="true" className="mr-2 h-4 w-4" />
                        Kembali ke Daftar
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-4xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center gap-4">
                <Button variant="ghost" onClick={() => navigate('/layanan-arsip')}>
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Kembali
                </Button>
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold tracking-tight">Detail Permohonan</h1>
                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground mt-1">
                        <Badge variant="outline">{(data.status || '-').toUpperCase()}</Badge>
                        <span>•</span>
                        <span>{formatTanggalPola(data.createdAt, 'dd MMMM yyyy HH:mm')}</span>
                    </div>
                </div>
            </div>

            <div className="grid lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 min-w-0 space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>Informasi Layanan</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <p className="text-sm font-medium text-muted-foreground">Jenis Layanan</p>
                                    <div className="flex items-center gap-2 mt-1 font-medium capitalize">
                                        {data.jenisLayanan === 'legalisasi' ? <Stamp className="h-4 w-4" /> : <Printer className="h-4 w-4" />}
                                        {data.jenisLayanan}
                                    </div>
                                </div>
                                <div>
                                    <p className="text-sm font-medium text-muted-foreground">Jumlah Rangkap</p>
                                    <div className="mt-1 font-medium">{data.jumlahRangkap} Eksemplar</div>
                                </div>
                            </div>

                            <Separator />

                            <div>
                                <p className="text-sm font-medium text-muted-foreground">Keperluan</p>
                                <p className="mt-1">{data.keperluan}</p>
                            </div>

                            {data.keterangan && (
                                <div>
                                    <p className="text-sm font-medium text-muted-foreground">Keterangan Tambahan</p>
                                    <p className="mt-1 text-sm whitespace-pre-line">{data.keterangan}</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Arsip yang Dimohonkan</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="bg-muted/30 p-4 rounded-lg border">
                                <div className="flex items-start gap-3">
                                    <FileText className="h-5 w-5 mt-1 text-primary" />
                                    <div>
                                        <div className="font-semibold text-lg">{data.arsip?.nomorBerkas}</div>
                                        <p className="text-muted-foreground">{data.arsip?.uraianBerkas}</p>
                                        <div className="flex gap-4 mt-2 text-sm text-muted-foreground">
                                            <span>Tahun: {data.arsip?.tahun}</span>
                                            <span>Kode: {data.arsip?.kodeKlasifikasi}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* History / Approval Info */}
                    {(data.status !== 'diajukan') && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Catatan Proses</CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="flex items-start gap-4">
                                    <div className="mt-1">
                                        <User className="h-5 w-5 text-muted-foreground" />
                                    </div>
                                    <div>
                                        <div className="font-medium">Diproses oleh: {layananUserName(data.penyetuju, 'Sistem')}</div>
                                        <div className="text-sm text-muted-foreground">
                                            {data.tanggalPersetujuan && formatTanggalPola(data.tanggalPersetujuan, 'dd MMM yyyy HH:mm')}
                                        </div>
                                    </div>
                                </div>
                                {data.catatanPersetujuan && (
                                    <div className="flex items-start gap-4 p-3 bg-yellow-50 dark:bg-yellow-500/15 rounded-md">
                                        <MessageSquare className="h-5 w-5 text-yellow-600 dark:text-yellow-400 mt-0.5 shrink-0" />
                                        <p className="text-sm text-yellow-800 dark:text-yellow-300 whitespace-pre-line">{data.catatanPersetujuan}</p>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}
                </div>

                <div className="space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>Pemohon</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-center gap-3">
                                <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold">
                                    {layananUserInitial(data.pemohon)}
                                </div>
                                <div>
                                    <div className="font-medium">{layananUserName(data.pemohon)}</div>
                                    <div className="text-xs text-muted-foreground">
                                        {data.pemohon?.nip ? `NIP. ${data.pemohon.nip}` : (data.pemohon?.unitKerjaId || 'Pemohon layanan')}
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Tindakan</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {canManage && data.diajukanOleh && data.diajukanOleh === user?.id && ['diajukan', 'diproses'].includes(data.status) && (
                                <p className="rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                                    Pemisahan tugas: pemohon tidak boleh menyetujui atau memproses permohonan layanannya sendiri.
                                </p>
                            )}

                            {canManage && data.diajukanOleh !== user?.id && data.status === 'diajukan' && (
                                <>
                                    <Button className="w-full" onClick={() => openDialog('approve')}>
                                        <CheckCircle className="mr-2 h-4 w-4" />
                                        Proses Permohonan
                                    </Button>
                                    <Button variant="destructive" className="w-full" onClick={() => openDialog('reject')}>
                                        <XCircle className="mr-2 h-4 w-4" />
                                        Tolak Permohonan
                                    </Button>
                                </>
                            )}

                            {canManage && data.diajukanOleh !== user?.id && data.status === 'diproses' && (
                                <>
                                    <Button className="w-full" variant="default" onClick={() => openDialog('complete')}>
                                        <CheckCircle className="mr-2 h-4 w-4" />
                                        Selesaikan Layanan
                                    </Button>
                                    <Button variant="destructive" className="w-full" onClick={() => openDialog('reject')}>
                                        <XCircle className="mr-2 h-4 w-4" />
                                        Tolak Permohonan
                                    </Button>
                                </>
                            )}

                            {data.status === 'selesai' && (
                                <div className="bg-green-50 dark:bg-green-500/15 p-3 rounded text-green-700 dark:text-green-300 text-center text-sm font-medium">
                                    Layanan Selesai
                                </div>
                            )}

                            {data.status === 'ditolak' && (
                                <div className="bg-red-50 dark:bg-red-500/15 p-3 rounded text-red-700 dark:text-red-300 text-center text-sm font-medium">
                                    Permohonan Ditolak
                                </div>
                            )}

                            {!canManage && ['diajukan', 'diproses'].includes(data.status) && (
                                <div className="rounded bg-muted p-3 text-center text-sm text-muted-foreground">
                                    Status permohonan hanya dapat diubah oleh pengelola arsip.
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>

            <Dialog open={canManage && isDialogOpen} onOpenChange={(open) => !processing && setIsDialogOpen(open)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {actionType === 'approve' ? 'Proses Permohonan' :
                                actionType === 'complete' ? 'Selesaikan Layanan' : 'Tolak Permohonan'}
                        </DialogTitle>
                        <DialogDescription className="sr-only">
                            Konfirmasi perubahan status permohonan layanan arsip dan tambahkan catatan bila diperlukan.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <Label htmlFor="layanan-arsip-catatan">Catatan / Keterangan</Label>
                        <Textarea
                            id="layanan-arsip-catatan"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder={actionType === 'reject' ? "Alasan penolakan..." : "Catatan proses..."}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="ghost" disabled={processing} onClick={() => setIsDialogOpen(false)}>Batal</Button>
                        <Button
                            variant={actionType === 'reject' ? "destructive" : "default"}
                            onClick={handleAction}
                            disabled={processing}
                        >
                            {processing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Konfirmasi
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
