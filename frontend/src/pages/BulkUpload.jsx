import React, { useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useOCRUpload } from '@/hooks/useOCRUpload';
import { useKunciSimpan } from '@/hooks/use-kunci-simpan';
import { useToast } from '@/hooks/use-toast';
import { ALAMAT_DAFTAR_ARSIP } from '@/lib/archive-list-query';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';
import { PageHeader } from '@/components/PageHeader';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
    CardFooter,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    Upload,
    File,
    X,
    Check,
    AlertCircle,
    Loader2,
    FileText,
    ChevronLeft,
    Edit,
    Save,
    CloudUpload,
    Trash2,
    FileType
} from 'lucide-react';

export default function BulkUpload() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const fileInputRef = useRef(null);
    const [dragActive, setDragActive] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [editedData, setEditedData] = useState({});
    const [isConfirming, jalankanKonfirmasi] = useKunciSimpan();
    const { toast } = useToast();
    const unitScope = useRequiredUnitKerjaScope(user);

    const {
        files,
        batch,
        isUploading,
        isProcessing,
        isResuming,
        error,
        progress,
        addFiles,
        removeFile,
        clearFiles,
        upload,
        confirmBatch,
    } = useOCRUpload(unitScope.unitKerjaId);
    const progressPercentage = isProcessing && Number.isFinite(progress?.percentage) && progress?.total > 0
        ? Math.min(100, Math.max(0, progress.percentage)) : null;

    // Drag handlers
    const handleDrag = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'dragenter' || e.type === 'dragover') {
            setDragActive(true);
        } else if (e.type === 'dragleave') {
            setDragActive(false);
        }
    }, []);

    const handleDrop = useCallback((e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(false);

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            addFiles(e.dataTransfer.files);
        }
    }, [addFiles]);

    const handleFileSelect = useCallback((e) => {
        if (e.target.files && e.target.files.length > 0) {
            addFiles(e.target.files);
        }
    }, [addFiles]);

    const handleUpload = async () => {
        await upload();
    };

    const handleConfirm = async () => {
        if (!batch || isConfirming) return;

        await jalankanKonfirmasi(async () => {
            const currentYear = new Date().getFullYear();
            const items = batch.items
                .filter((item) => item.status === 'completed')
                .map((item) => {
                    const edited = editedData[item.id] || {};
                    const nomorBerkas = (edited.nomorBerkas || item.metadata?.nomorSurat || '').trim();
                    const uraianBerkas = (edited.uraianBerkas || item.metadata?.perihal || '').trim();
                    const kodeKlasifikasi = (edited.kodeKlasifikasi || '').trim();
                    const parsedYear = Number.parseInt(String(edited.tahun ?? ''), 10);
                    return {
                        itemId: item.id,
                        tahun: Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2200 ? parsedYear : currentYear,
                        jenisArsip: edited.jenisArsip || 'masuk',
                        ...(nomorBerkas && { nomorBerkas }),
                        ...(uraianBerkas && { uraianBerkas }),
                        ...(kodeKlasifikasi && { kodeKlasifikasi }),
                    };
                });

            const result = await confirmBatch(items);
            if (result) {
                toast({
                    title: 'Berhasil',
                    description: `${result.created} arsip berhasil disimpan.`,
                });
                navigate(ALAMAT_DAFTAR_ARSIP);
            }
        });
    };

    const startEditing = (item) => {
        setEditingItem(item.id);
        setEditedData((prev) => ({
            ...prev,
            [item.id]: prev[item.id] || {
                nomorBerkas: item.metadata?.nomorSurat || '',
                uraianBerkas: item.metadata?.perihal || '',
                tahun: new Date().getFullYear(),
                jenisArsip: 'masuk',
            },
        }));
    };

    const updateEditedData = (itemId, field, value) => {
        setEditedData((prev) => ({
            ...prev,
            [itemId]: {
                ...prev[itemId],
                [field]: value,
            },
        }));
    };

    const formatFileSize = (bytes) => {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    };

    return (
        <div className="space-y-6">
            <PageHeader icon={CloudUpload} title="Unggah Massal & OCR"
                description="Unggah berkas PDF, lalu periksa hasil ekstraksi sebelum menyimpan arsip."
                actions={<Button variant="outline" onClick={() => navigate('/arsip')}>
                    <ChevronLeft aria-hidden="true" />Daftar arsip
                </Button>}
            />

            <RequiredUnitKerjaScope
                scope={unitScope}
                disabled={isUploading || isProcessing || isResuming || Boolean(batch)}
            />

            {error && (
                <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-2">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            {/* Phase panels animate in with tw-animate-css; the motion-safe variant
                and the global reduced-motion rule in index.css keep them static
                when the user prefers reduced motion. */}
            <>
                {/* Upload Phase */}
                {!batch && !isProcessing && !isResuming && !isUploading && (
                    <div
                        key="upload"
                        className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-5 motion-safe:duration-300"
                    >
                        <Card className="border-2 border-dashed border-border shadow-sm hover:border-primary/50 transition-colors bg-card/80 backdrop-blur-sm">
                            <CardContent className="p-4 sm:p-10">
                                <div
                                    className={`
                                        flex flex-col items-center justify-center p-6 sm:p-12 text-center cursor-pointer rounded-2xl transition-all duration-300
                                        ${dragActive ? 'bg-primary/10 border-primary' : 'bg-muted/50 hover:bg-muted/80'}
                                    `}
                                    onDragEnter={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDragOver={handleDrag}
                                    onDrop={handleDrop}
                                    onClick={() => fileInputRef.current?.click()}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            fileInputRef.current?.click();
                                        }
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    aria-label="Pilih berkas PDF untuk diunggah"
                                >
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".pdf,application/pdf"
                                        multiple
                                        onChange={handleFileSelect}
                                        className="hidden"
                                    />
                                    <div className={`p-4 rounded-full mb-4 ${dragActive ? 'bg-blue-100 text-blue-600 dark:text-blue-400' : 'bg-blue-50 text-blue-500 dark:bg-blue-900/30'}`}>
                                        <CloudUpload className="h-10 w-10" />
                                    </div>
                                    <h2 className="text-xl font-semibold mb-2 text-foreground">
                                        Seret dan lepas berkas PDF di sini
                                    </h2>
                                    <p className="text-muted-foreground mb-6 max-w-sm">
                                        atau klik untuk memilih berkas (maks. 50 berkas, 10 MiB/berkas, 100 MiB total)
                                    </p>
                                    <span aria-hidden="true" className="inline-flex min-h-11 items-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground">
                                        Pilih berkas
                                    </span>
                                </div>

                                {files.length > 0 && (
                                    <div className="mt-8 space-y-4">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <h3 className="font-medium text-foreground">File Terpilih ({files.length})</h3>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                onClick={clearFiles}
                                                disabled={isUploading}
                                                className="text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                                            >
                                                Hapus semua
                                            </Button>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                            {files.map((file, index) => (
                                                <div key={index} className="flex items-center p-3 bg-card rounded-lg border border-border shadow-sm group hover:shadow-md transition-shadow">
                                                    <div className="p-2 bg-destructive/10 text-destructive rounded mr-3">
                                                        <FileText className="h-4 w-4" />
                                                    </div>
                                                    <div className="flex-1 min-w-0 mr-2">
                                                        <p className="text-sm font-medium truncate text-foreground">{file.name}</p>
                                                        <p className="text-xs text-muted-foreground">{formatFileSize(file.size)}</p>
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        aria-label={`Hapus berkas ${file.name}`}
                                                        className="h-8 w-8 text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            removeFile(index);
                                                        }}
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="flex justify-end pt-4 border-t mt-6">
                                            <Button
                                                onClick={handleUpload}
                                                disabled={isUploading || !unitScope.unitKerjaId}
                                                className="min-w-[150px]"
                                                size="lg"
                                            >
                                                {isUploading ? (
                                                    <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                                                ) : (
                                                    <Upload className="h-5 w-5 mr-2" />
                                                )}
                                                Mulai unggah
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </div>
                )}

                {/* Processing Phase */}
                {(isProcessing || isUploading || isResuming) && (
                    <div
                        key="processing"
                        className="max-w-xl mx-auto mt-12 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300"
                    >
                        <Card className="shadow-lg border-blue-100 dark:border-blue-900">
                            <CardContent className="p-8 text-center space-y-6">
                                <div className="relative inline-flex items-center justify-center">
                                    <div className="absolute inset-0 bg-blue-100 dark:bg-blue-900/30 rounded-full animate-ping opacity-75"></div>
                                    <div className="relative p-4 bg-blue-50 dark:bg-blue-900/50 rounded-full text-blue-600 dark:text-blue-400">
                                        <Loader2 className="h-10 w-10 animate-spin" />
                                    </div>
                                </div>
                                <div role="status" aria-live="polite">
                                    <h3 className="text-xl font-bold text-foreground dark:text-gray-100 mb-2">
                                        {isResuming
                                            ? 'Memulihkan proses tersimpan…'
                                            : isUploading
                                                ? 'Mengunggah berkas…'
                                                : 'Mengekstrak informasi dokumen…'}
                                    </h3>
                                    <p className="text-muted-foreground dark:text-muted-foreground">
                                        {isResuming ? 'Memeriksa status berkas terakhir di server.'
                                            : isUploading ? 'Menunggu penerimaan berkas oleh server. Tetap buka halaman ini.'
                                                : 'Periksa hasil ekstraksi sebelum menyimpannya sebagai arsip.'}
                                    </p>
                                </div>
                                {progressPercentage !== null && <div className="space-y-2">
                                    <div className="flex justify-between text-sm text-muted-foreground dark:text-muted-foreground px-1">
                                        <span>Kemajuan ekstraksi</span>
                                        <span>{progressPercentage}%</span>
                                    </div>
                                    <Progress value={progressPercentage} aria-label="Kemajuan ekstraksi dokumen" className="h-2 w-full" />
                                    <p className="text-xs text-muted-foreground text-right">
                                        {progress.processed} dari {progress.total} berkas diproses
                                    </p>
                                </div>}
                                {!isResuming && (
                                    <div className="pt-2">
                                        <Button type="button" variant="outline" size="sm" onClick={clearFiles}>
                                            <X className="h-4 w-4 mr-1.5" />
                                            Batalkan Proses
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    </div>
                )}

                {/* Results Phase */}
                {batch && !isProcessing && !isUploading && !isResuming && (
                    <div
                        key="results"
                        className="space-y-6 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-5 motion-safe:duration-300"
                    >
                        <Card className="border shadow-sm bg-card">
                            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <CardTitle className="flex items-center gap-2">
                                        <FileText className="h-5 w-5 text-primary" />
                                        Hasil Ekstraksi Data
                                    </CardTitle>
                                    <CardDescription>
                                        Review metadata yang berhasil diekstrak sebelum disimpan ke arsip.
                                    </CardDescription>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant="success" className="px-3 py-1">
                                        <Check className="h-3 w-3 mr-1" />
                                        {progress?.completed || 0} Berhasil
                                    </Badge>
                                    {(progress?.failed || 0) > 0 && (
                                        <Badge variant="danger" className="px-3 py-1">
                                            <AlertCircle className="h-3 w-3 mr-1" />
                                            {progress.failed} Gagal
                                        </Badge>
                                    )}
                                </div>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-1 gap-4">
                                    {batch.items.map((item) => (
                                        <div
                                            key={item.id}
                                            className={`
                                                relative border rounded-lg overflow-hidden transition-all
                                                ${editingItem === item.id
                                                    ? 'border-primary ring-2 ring-primary/20 bg-card shadow-md'
                                                    : 'border-border hover:border-primary/40 bg-card'
                                                }
                                            `}
                                        >
                                            {/* Item Header / Preview */}
                                            <div className="flex flex-col md:flex-row md:items-center p-4 gap-4">
                                                <div className="flex items-center gap-3 flex-1 min-w-0">
                                                    <div className={`p-2 rounded-lg ${item.status === 'completed' ? 'bg-info/10 text-info' : 'bg-destructive/10 text-destructive'}`}>
                                                        <FileType className="h-5 w-5" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="text-sm font-medium text-foreground truncate w-full" title={item.fileName}>
                                                            {item.fileName}
                                                        </p>
                                                        {item.status === 'completed' && editingItem !== item.id && (
                                                            <div className="flex flex-wrap gap-2 mt-1 text-xs text-muted-foreground">
                                                                <Badge variant="secondary" className="text-xs h-5 font-normal">
                                                                    {editedData[item.id]?.nomorBerkas || item.metadata?.nomorSurat || 'No Surat'}
                                                                </Badge>
                                                                <span className="truncate max-w-[200px] opacity-75">
                                                                    {editedData[item.id]?.uraianBerkas || item.metadata?.perihal || 'No Perihal'}
                                                                </span>
                                                            </div>
                                                        )}
                                                        {item.status === 'failed' && (
                                                            <p className="text-xs text-red-500 mt-1">{item.error || 'Gagal memproses file'}</p>
                                                        )}
                                                    </div>
                                                </div>

                                                {item.status === 'completed' && editingItem !== item.id && (
                                                    <div className="flex items-center gap-2 self-end md:self-auto">
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => startEditing(item)}
                                                            className="h-8 gap-2 hover:text-blue-600 dark:hover:text-blue-400 hover:border-blue-200"
                                                        >
                                                            <Edit className="h-3 w-3" />
                                                            Edit Data
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Edit Form */}
                                            {editingItem === item.id && (
                                                <div className="p-4 bg-muted/50 border-t space-y-4 animate-in slide-in-from-top-2 duration-200">
                                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                                                        <div className="space-y-2">
                                                            <Label htmlFor={`unggah-massal-${item.id}-nomor`} className="text-xs font-semibold text-muted-foreground">Nomor Surat</Label>
                                                            <Input
                                                                id={`unggah-massal-${item.id}-nomor`}
                                                                value={editedData[item.id]?.nomorBerkas || ''}
                                                                onChange={(e) => updateEditedData(item.id, 'nomorBerkas', e.target.value)}
                                                                placeholder="Nomor..."
                                                                className="h-9"
                                                            />
                                                        </div>
                                                        <div className="space-y-2 lg:col-span-2">
                                                            <Label htmlFor={`unggah-massal-${item.id}-perihal`} className="text-xs font-semibold text-muted-foreground">Perihal / Uraian</Label>
                                                            <Input
                                                                id={`unggah-massal-${item.id}-perihal`}
                                                                value={editedData[item.id]?.uraianBerkas || ''}
                                                                onChange={(e) => updateEditedData(item.id, 'uraianBerkas', e.target.value)}
                                                                placeholder="Perihal..."
                                                                className="h-9"
                                                            />
                                                        </div>
                                                        <div className="space-y-2">
                                                            <Label htmlFor={`unggah-massal-${item.id}-tahun`} className="text-xs font-semibold text-muted-foreground">Tahun</Label>
                                                            <Input
                                                                id={`unggah-massal-${item.id}-tahun`}
                                                                type="number"
                                                                min="1900"
                                                                max="2200"
                                                                value={editedData[item.id]?.tahun ?? ''}
                                                                onChange={(e) => updateEditedData(item.id, 'tahun', e.target.value)}
                                                                onBlur={(e) => {
                                                                    const parsed = Number.parseInt(e.target.value, 10);
                                                                    if (!Number.isInteger(parsed)) {
                                                                        updateEditedData(item.id, 'tahun', new Date().getFullYear());
                                                                    }
                                                                }}
                                                                className="h-9"
                                                            />
                                                        </div>
                                                        <div className="space-y-2">
                                                            <Label htmlFor={`unggah-massal-${item.id}-jenis`} className="text-xs font-semibold text-muted-foreground">Jenis Arsip</Label>
                                                            <Select
                                                                value={editedData[item.id]?.jenisArsip || 'masuk'}
                                                                onValueChange={(v) => updateEditedData(item.id, 'jenisArsip', v)}
                                                            >
                                                                <SelectTrigger id={`unggah-massal-${item.id}-jenis`} className="h-9">
                                                                    <SelectValue />
                                                                </SelectTrigger>
                                                                <SelectContent>
                                                                    <SelectItem value="masuk">Surat Masuk</SelectItem>
                                                                    <SelectItem value="keluar">Surat Keluar</SelectItem>
                                                                </SelectContent>
                                                            </Select>
                                                        </div>
                                                    </div>
                                                    <div className="flex justify-end gap-2 pt-2">
                                                        <Button
                                                            size="sm"
                                                            onClick={() => setEditingItem(null)}
                                                        >
                                                            <Check className="h-3 w-3 mr-1.5" />
                                                            Selesai Edit
                                                        </Button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                            <CardFooter className="flex flex-col-reverse gap-3 rounded-b-lg border-t bg-muted/50 p-4 sm:flex-row sm:justify-between sm:p-6">
                                <Button variant="ghost" disabled={isConfirming} onClick={clearFiles} className="w-full text-muted-foreground hover:text-destructive sm:w-auto">
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    Batalkan & Bersihkan Batch
                                </Button>
                                <Button
                                    onClick={handleConfirm}
                                    disabled={isConfirming || progress?.completed === 0}
                                    className="w-full sm:w-auto sm:min-w-[200px]"
                                    size="lg"
                                >
                                    {isConfirming ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                                    ) : (
                                        <Save className="h-4 w-4 mr-2" aria-hidden="true" />
                                    )}
                                    {isConfirming ? 'Menyimpan…' : `Simpan ${progress?.completed || 0} Arsip`}
                                </Button>
                            </CardFooter>
                        </Card>
                    </div>
                )}
            </>
        </div>
    );
}
