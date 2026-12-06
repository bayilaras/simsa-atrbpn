import { useState } from 'react';
import { CATATAN_LAMPIRAN_OPSIONAL } from '@/lib/surat-form-payload';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KepalaBagian } from '@/components/surat/KerangkaFormulirSurat';
import { FileText, Info, Link as LinkIcon, Upload, X } from 'lucide-react';

function formatUkuranLampiran(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LampiranDokumenSection({
    warna = 'primary',
    step = 5,
    idLink,
    idBerkas,
    fileInputRef,
    linkDokumen,
    linkError,
    selectedFile,
    existingFile,
    saveLocked,
    catatanMenyusul,
    onLinkChange,
    onFileSelect,
    onRemoveFile,
}) {
    const [isDragging, setIsDragging] = useState(false);
    const isEmerald = warna === 'emerald';
    const errorId = `${idLink}-error`;

    const dropzoneTone = selectedFile
        ? (isEmerald
            ? 'cursor-default border-emerald-400 dark:border-emerald-500/50 bg-emerald-50/50 dark:bg-emerald-500/10'
            : 'cursor-default border-emerald-400 bg-emerald-50/50')
        : isDragging
            ? (isEmerald
                ? 'cursor-pointer border-emerald-500 bg-emerald-500/5 scale-[1.02] shadow-lg'
                : 'cursor-pointer border-primary bg-primary/5 scale-[1.02] shadow-lg')
            : (isEmerald
                ? 'cursor-pointer border-border hover:border-emerald-300 dark:hover:border-emerald-500/50 hover:bg-emerald-50/30 dark:hover:bg-emerald-500/5 group'
                : 'cursor-pointer border-border hover:border-primary/50 hover:bg-muted/30 group');

    return (
        <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
            <CardContent className="p-6 space-y-5">
                <KepalaBagian
                    warna={warna}
                    icon={Upload}
                    title="Lampiran Dokumen"
                    description="Unggah berkas atau masukkan link dokumen (opsional)"
                    step={step}
                />

                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor={idLink} className="text-sm font-medium flex items-center gap-2">
                            <LinkIcon className="h-4 w-4 text-muted-foreground" />
                            Link Dokumen
                        </Label>
                        <Input
                            id={idLink}
                            aria-invalid={Boolean(linkError)}
                            aria-describedby={linkError ? errorId : undefined}
                            value={linkDokumen}
                            onChange={(e) => onLinkChange(e.target.value)}
                            placeholder="https://drive.google.com/..."
                            className={`h-11 ${isEmerald ? 'focus-visible:ring-emerald-500' : 'focus-visible:ring-primary'}`}
                        />
                    </div>

                    {linkError && <p id={errorId} className="text-sm text-destructive">{linkError}</p>}
                    <div className="relative">
                        <div className="absolute inset-0 flex items-center">
                            <span className="w-full border-t border-border/50" />
                        </div>
                        <div className="relative flex justify-center text-xs uppercase">
                            <span className="bg-card px-2 text-muted-foreground">atau</span>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor={idBerkas} className="text-sm font-medium flex items-center gap-2">
                            <Upload className="h-4 w-4 text-muted-foreground" />
                            Upload Berkas
                        </Label>
                        <div
                            className={`relative border-2 border-dashed rounded-xl p-8 text-center transition-all ${dropzoneTone}`}
                            onClick={() => !selectedFile && fileInputRef.current?.click()}
                            role={selectedFile ? undefined : 'button'}
                            tabIndex={selectedFile || saveLocked ? undefined : 0}
                            aria-label={selectedFile ? undefined : 'Pilih berkas untuk diunggah'}
                            aria-disabled={saveLocked}
                            onKeyDown={selectedFile ? undefined : (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    fileInputRef.current?.click();
                                }
                            }}
                            onDragOver={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                            }}
                            onDragEnter={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsDragging(true);
                            }}
                            onDragLeave={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsDragging(false);
                            }}
                            onDrop={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsDragging(false);
                                onFileSelect({ target: { files: e.dataTransfer.files } });
                            }}
                        >
                            <input
                                id={idBerkas}
                                ref={fileInputRef}
                                type="file"
                                accept=".pdf,application/pdf"
                                onChange={onFileSelect}
                                className="hidden"
                            />
                            {selectedFile ? (
                                <div className="flex flex-wrap items-center justify-center gap-3">
                                    <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-lg">
                                        <FileText className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                                    </div>
                                    <div className="text-left">
                                        <p className="font-medium text-emerald-700 dark:text-emerald-300">{selectedFile.name}</p>
                                        <p className="text-sm text-emerald-600 dark:text-emerald-400">{formatUkuranLampiran(selectedFile.size)}</p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => fileInputRef.current?.click()}
                                    >
                                        Ganti berkas
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="ml-2 hover:bg-red-100 dark:hover:bg-red-500/15 hover:text-red-600 dark:hover:text-red-400"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onRemoveFile();
                                        }}
                                    >
                                        <X className="h-4 w-4" />
                                        <span className="sr-only">Hapus berkas {selectedFile.name}</span>
                                    </Button>
                                </div>
                            ) : isDragging ? (
                                <div className="space-y-2">
                                    <div className={`mx-auto w-12 h-12 rounded-full flex items-center justify-center animate-pulse ${isEmerald ? 'bg-emerald-500/10' : 'bg-primary/10'}`}>
                                        <Upload className={`h-6 w-6 ${isEmerald ? 'text-emerald-600' : 'text-primary'}`} />
                                    </div>
                                    <div>
                                        <p className={`text-sm font-semibold ${isEmerald ? 'text-emerald-600' : 'text-primary'}`}>
                                            Lepaskan file di sini
                                        </p>
                                    </div>
                                </div>
                            ) : existingFile ? (
                                <div className="flex flex-wrap items-center justify-center gap-3">
                                    <div className="p-2 bg-muted rounded-lg">
                                        <FileText className="h-6 w-6 text-primary" />
                                    </div>
                                    <div className="text-left">
                                        <p className="font-medium text-foreground">{existingFile.name || 'Dokumen terlampir'}</p>
                                        <p className="text-xs text-muted-foreground">Lampiran saat ini tersimpan — pilih berkas baru jika ingin mengganti</p>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            fileInputRef.current?.click();
                                        }}
                                    >
                                        Ganti berkas
                                    </Button>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <div className={`mx-auto w-12 h-12 rounded-full bg-muted flex items-center justify-center transition-colors ${isEmerald ? 'group-hover:bg-emerald-500/10' : 'group-hover:bg-primary/10'}`}>
                                        <Upload className={`h-6 w-6 text-muted-foreground transition-colors ${isEmerald ? 'group-hover:text-emerald-600' : 'group-hover:text-primary'}`} />
                                    </div>
                                    <div>
                                        <p className="text-sm font-medium text-foreground">
                                            Seret file ke sini atau klik untuk memilih berkas
                                        </p>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            PDF (maks. 10 MiB)
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className={isEmerald
                        ? 'flex items-start gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-100 dark:border-emerald-500/30'
                        : 'flex items-start gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-100'
                    }>
                        <Info className={`h-4 w-4 shrink-0 mt-0.5 ${isEmerald ? 'text-emerald-600 dark:text-emerald-400' : 'text-blue-500'}`} />
                        <p className={`text-xs ${isEmerald ? 'text-emerald-700 dark:text-emerald-300' : 'text-blue-700 dark:text-blue-300'}`}>
                            <strong>Catatan:</strong> {CATATAN_LAMPIRAN_OPSIONAL}
                            {!linkDokumen && !selectedFile && !existingFile && ` ${catatanMenyusul}`}
                        </p>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
