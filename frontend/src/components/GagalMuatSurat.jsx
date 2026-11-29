import { Link } from 'react-router-dom';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

// Pengganti formulir ubah surat bila datanya gagal dimuat: formulir kosong
// tidak ditampilkan, sehingga tidak ada isian kosong yang bisa diketik lalu
// tersimpan sebagai draf surat ini.
export default function GagalMuatSurat({ onCobaLagi, kembaliKe, labelKembali }) {
    return (
        <div className="mx-auto max-w-xl space-y-4 py-12 text-center">
            <Alert variant="destructive" className="text-left">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                    <p className="font-medium">Gagal memuat data surat</p>
                    <p>Formulir tidak ditampilkan karena isinya belum dapat dimuat. Periksa koneksi, lalu coba lagi.</p>
                </AlertDescription>
            </Alert>
            <div className="flex flex-wrap justify-center gap-2">
                <Button type="button" onClick={onCobaLagi}>
                    <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />
                    Coba lagi
                </Button>
                <Button asChild variant="outline">
                    <Link to={kembaliKe}>{labelKembali}</Link>
                </Button>
            </div>
        </div>
    );
}
