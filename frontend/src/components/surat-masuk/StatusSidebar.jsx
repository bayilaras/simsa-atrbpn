import { Link } from 'react-router-dom';
import { format, formatDistanceToNow } from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import { CheckCircle, Clock, Hourglass, Archive, Eye, Edit } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { TindakLanjutMenu } from '@/components/surat/TindakLanjutMenu';
import { useNamaUnitKerja } from '@/hooks/use-nama-unit-kerja';
import { keadaanTindakLanjut, labelSuratSelesai, labelUmurSuratMasuk } from '@/lib/tindak-lanjut-surat-masuk';
import { CatatanArsipAlur } from '@/components/surat/TahapAlurSurat';

// Tampilan kotak status menurut keadaan tindak lanjut: merah, kuning, hijau.
const TAMPILAN_TINDAK_LANJUT = {
    belum: {
        Ikon: Clock, label: 'Belum Dibalas', keterangan: 'Status balasan',
        kotak: 'bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50',
        latarIkon: 'bg-red-100 dark:bg-red-900/50', warnaIkon: 'text-red-600 dark:text-red-400',
        teks: 'text-red-700 dark:text-red-300',
    },
    proses: {
        Ikon: Hourglass, label: 'Sedang Diproses', keterangan: 'Sudah didisposisikan atau ditindaklanjuti',
        kotak: 'bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50',
        latarIkon: 'bg-amber-100 dark:bg-amber-900/50', warnaIkon: 'text-amber-600 dark:text-amber-400',
        teks: 'text-amber-800 dark:text-amber-300',
    },
    sudah: {
        Ikon: CheckCircle, label: 'Sudah Dibalas', keterangan: 'Status balasan',
        kotak: 'bg-green-50 dark:bg-green-950/30 border border-green-100 dark:border-green-900/50',
        latarIkon: 'bg-green-100 dark:bg-green-900/50', warnaIkon: 'text-green-600 dark:text-green-400',
        teks: 'text-green-700 dark:text-green-300',
    },
};

export function StatusSidebar({ surat, onEdit, onDistribute, onArchive, onTerima, onPenyelesaian, onTautkan, isAdmin }) {
    // Respons lama tanpa aksesMelalui berasal dari jalur pemilik.
    const milik = (surat.aksesMelalui ?? 'owner') === 'owner';
    const aksi = Array.isArray(surat.aksiDiizinkan) ? surat.aksiDiizinkan : null;
    const bolehEdit = (aksi ? aksi.includes('edit') : isAdmin) && milik;
    const bolehArsip = (aksi ? aksi.includes('arsipkan') : isAdmin) && milik;
    const adaAksiCepat = bolehEdit || (bolehArsip && !surat.isArchived) || (surat.aksiDiizinkan || []).length > 0;
    // Unit pemilik ditampilkan dengan namanya, bukan kodenya.
    const namaUnit = useNamaUnitKerja(surat.unitKerjaId || '');
    const keadaan = keadaanTindakLanjut(surat);
    const tampilan = TAMPILAN_TINDAK_LANJUT[keadaan];
    const IkonTindakLanjut = tampilan.Ikon;
    const umur = labelUmurSuratMasuk(surat);
    const formatDate = (dateString) => {
        if (!dateString) return '-';
        try {
            return format(new Date(dateString), 'dd MMMM yyyy', { locale: localeId });
        } catch {
            return dateString;
        }
    };

    const formatRelativeTime = (dateString) => {
        if (!dateString) return '';
        try {
            return formatDistanceToNow(new Date(dateString), { addSuffix: true, locale: localeId });
        } catch {
            return '';
        }
    };

    return (
        <div className="space-y-6">
            {/* Status Card */}
            <Card className="shadow-sm overflow-hidden">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Status</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                    {/* Reply Status */}
                    <div data-tindak-lanjut={keadaan} className={`flex items-center gap-3 p-3 rounded-xl transition-colors ${tampilan.kotak}`}>
                        <div className={`p-2 rounded-full ${tampilan.latarIkon}`}>
                            <IkonTindakLanjut className={`h-4 w-4 ${tampilan.warnaIkon}`} />
                        </div>
                        <div>
                            <p className={`font-medium text-sm ${tampilan.teks}`}>{keadaan === 'sudah' ? labelSuratSelesai(surat, tampilan.label) : tampilan.label}</p>
                            <p className="text-xs text-muted-foreground">{keadaan === 'sudah' && surat.selesaiTanpaBalasan === true ? 'Ditandai selesai tanpa surat balasan' : tampilan.keterangan}</p>
                            {umur && <p data-umur-surat className="text-xs text-muted-foreground">{umur}</p>}
                        </div>
                    </div>

                    {/* Archive Status */}
                    <div className={`flex items-center gap-3 p-3 rounded-xl transition-colors ${surat.isArchived
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50'
                        : 'bg-muted/50 border border-border'
                        }`}>
                        <div className={`p-2 rounded-full ${surat.isArchived
                            ? 'bg-emerald-100 dark:bg-emerald-900/50'
                            : 'bg-muted'
                            }`}>
                            <Archive className={`h-4 w-4 ${surat.isArchived
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-muted-foreground'
                                }`} />
                        </div>
                        <div>
                            <p className={`font-medium text-sm ${surat.isArchived
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-muted-foreground'
                                }`}>
                                {surat.isArchived ? 'Sudah Diarsipkan' : 'Belum Diarsipkan'}
                            </p>
                            <p className="text-xs text-muted-foreground">Status arsip</p>
                        </div>
                    </div>

                    <CatatanArsipAlur surat={surat} />

                    {milik && surat.isArchived && surat.arsipId && (
                        <Button variant="outline" className="w-full" size="sm" asChild>
                            <Link to={`/arsip/detail/${encodeURIComponent(surat.arsipId)}`}>
                                <Eye className="mr-2 h-4 w-4" />
                                Lihat di Arsip
                            </Link>
                        </Button>
                    )}
                </CardContent>
            </Card>

            {/* Metadata Card */}
            <Card className="shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Metadata</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm pt-0">
                    <div className="flex justify-between items-start">
                        <span className="text-muted-foreground">Dibuat pada</span>
                        <div className="text-right">
                            <span className="block">{formatDate(surat.createdAt)}</span>
                            <span className="text-xs text-muted-foreground">{formatRelativeTime(surat.createdAt)}</span>
                        </div>
                    </div>
                    <Separator />
                    <div className="flex justify-between items-start">
                        <span className="text-muted-foreground">Diubah pada</span>
                        <div className="text-right">
                            <span className="block">{formatDate(surat.updatedAt)}</span>
                            <span className="text-xs text-muted-foreground">{formatRelativeTime(surat.updatedAt)}</span>
                        </div>
                    </div>
                    {namaUnit && (
                        <>
                            <Separator />
                            <div className="flex justify-between gap-3">
                                <span className="shrink-0 text-muted-foreground">Unit Kerja</span>
                                <span className="min-w-0 text-right font-medium break-words">{namaUnit}</span>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>

            {/* Quick Actions Card - hanya bila ada aksi pemilik atau aksiDiizinkan dari server */}
            {adaAksiCepat && (
                <Card className="shadow-sm">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">Aksi Cepat</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 pt-0">
                        {bolehEdit && (
                            <Button
                                variant="outline"
                                className="w-full justify-start hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300 transition-colors"
                                onClick={onEdit}
                            >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit Surat
                            </Button>
                        )}
                        <TindakLanjutMenu
                            jenis="surat_masuk"
                            surat={surat}
                            aksiDiizinkan={surat.aksiDiizinkan || []}
                            onDisposisi={onDistribute}
                            onTerima={onTerima}
                            onPenyelesaian={onPenyelesaian}
                            onTautkan={onTautkan}
                            variant="outline"
                            className="w-full justify-between"
                        />
                        {bolehArsip && !surat.isArchived && (
                            <Button
                                variant="outline"
                                className="w-full justify-start hover:bg-purple-50 hover:text-purple-700 hover:border-purple-200 dark:hover:bg-purple-500/15 dark:hover:text-purple-300 dark:hover:border-purple-500/30 transition-colors"
                                onClick={onArchive}
                            >
                                <Archive className="mr-2 h-4 w-4" />
                                Arsipkan
                            </Button>
                        )}
                    </CardContent>
                </Card>
            )}
        </div>
    );
}
