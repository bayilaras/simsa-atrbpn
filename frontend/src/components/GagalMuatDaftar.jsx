import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Pengganti keadaan kosong bila daftar gagal dimuat. "Belum ada data" hanya
// benar bila server memang menjawab kosong; saat permintaannya gagal, pengguna
// diberi tahu dan dapat mencoba lagi.
export function GagalMuatDaftar({ judul = 'Data gagal dimuat', onCobaLagi }) {
    return (
        <div role="alert" className="space-y-3 py-16 text-center">
            <AlertTriangle aria-hidden="true" className="mx-auto h-8 w-8 text-destructive" />
            <h3 className="text-lg font-medium">{judul}</h3>
            <p className="text-sm text-muted-foreground">Daftar ini belum tentu kosong. Periksa koneksi, lalu coba lagi.</p>
            {onCobaLagi && (
                <Button type="button" variant="outline" size="sm" onClick={onCobaLagi}>
                    <RefreshCw aria-hidden="true" className="mr-2 h-3.5 w-3.5" />
                    Coba lagi
                </Button>
            )}
        </div>
    );
}

export default GagalMuatDaftar;
