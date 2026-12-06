import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck, Plus, Search, Download, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { usePaginatedResource } from '@/hooks/use-paginated-resource';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { ResourcePagination } from '@/components/ResourcePagination';
import { TableSkeleton } from '@/components/skeletons';
import { autentikasiService } from '@/services/autentikasi.service';
import { useToast } from "@/hooks/use-toast";
import { Badge } from '@/components/ui/badge';
import { formatTanggalPola } from '@/lib/format-tanggal';
import { unduhBlob } from '@/lib/unduh-blob';
import { pesanGalat } from '@/lib/pesan-galat';

const PAGE_SIZE = 20;

export default function AutentikasiIndex() {
    const [searchTerm, setSearchTerm] = useState('');
    const [downloadingId, setDownloadingId] = useState(null);
    const search = useDebouncedValue(searchTerm.trim(), 300);
    const { toast } = useToast();

    // The server pages and searches; a page belongs to its search, so a late
    // response for an older query cannot replace the current one.
    const fetchPage = useCallback(({ page, limit }) => autentikasiService.getAll({
        search: search || undefined,
        page,
        limit,
    }), [search]);
    const resource = usePaginatedResource(fetchPage, { queryKey: search, pageSize: PAGE_SIZE });
    const { rows: currentData, page: currentPage, loading, error } = resource;

    const handleDownload = async (id) => {
        setDownloadingId(id);
        try {
            const pdf = await autentikasiService.getPdf(id);
            unduhBlob(pdf, `berita-acara-autentikasi-${id}.pdf`);
        } catch (error) {
            toast({
                title: "Gagal",
                description: pesanGalat(error, "Gagal mengunduh dokumen"),
                variant: "destructive"
            });
        } finally {
            setDownloadingId(null);
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                        <FileCheck className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                        Autentikasi Alih Media
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola Berita Acara Autentikasi Arsip Hasil Alih Media
                    </p>
                </div>
                <Button asChild>
                    <Link to="/autentikasi/create">
                        <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                        Buat Autentikasi Baru
                    </Link>
                </Button>
            </div>

            <Card>
                <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <CardTitle>Daftar Autentikasi</CardTitle>
                        <div className="relative w-full sm:w-72">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                            <Input
                                aria-label="Cari nomor berita acara"
                                placeholder="Cari nomor berita acara..."
                                className="pl-9"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                    </div>
                </CardHeader>
                <CardContent>
                    {loading ? (
                        <TableSkeleton columns={7} rows={5} />
                    ) : error ? null : (
                        <>
                            <Table responsive>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>No.</TableHead>
                                        <TableHead>Nomor Berita Acara</TableHead>
                                        <TableHead>Tanggal</TableHead>
                                        <TableHead>Kegiatan</TableHead>
                                        <TableHead>Jumlah Arsip</TableHead>
                                        <TableHead>Petugas</TableHead>
                                        <TableHead>Aksi</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {currentData.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                                                {search ? 'Tidak ada berita acara autentikasi yang cocok dengan pencarian.' : 'Belum ada data autentikasi'}
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        currentData.map((item, index) => (
                                            <TableRow key={item.id}>
                                                <TableCell data-label="No.">{(currentPage - 1) * PAGE_SIZE + index + 1}</TableCell>
                                                <TableCell data-label="Nomor Berita Acara" className="font-medium">{item.nomorBeritaAcara}</TableCell>
                                                <TableCell data-label="Tanggal">
                                                    {formatTanggalPola(item.tanggalAutentikasi, 'd MMMM yyyy')}
                                                </TableCell>
                                                <TableCell data-label="Kegiatan">{item.kegiatan}</TableCell>
                                                <TableCell data-label="Jumlah Arsip">
                                                    <Badge variant="secondary">
                                                        {item.jumlahArsip} Arsip
                                                    </Badge>
                                                </TableCell>
                                                <TableCell data-label="Petugas">{item.petugas?.name || item.petugas?.nama || '-'}</TableCell>
                                                <TableCell data-label="Aksi">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        disabled={downloadingId === item.id}
                                                        onClick={() => handleDownload(item.id)}
                                                    >
                                                        {downloadingId === item.id
                                                            ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                                                            : <Download className="h-4 w-4 mr-2" aria-hidden="true" />}
                                                        {downloadingId === item.id ? 'Mengunduh...' : 'Unduh BA'}
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </>
                    )}
                    <ResourcePagination resource={resource} label="autentikasi" />
                </CardContent>
            </Card>
        </div>
    );
}
