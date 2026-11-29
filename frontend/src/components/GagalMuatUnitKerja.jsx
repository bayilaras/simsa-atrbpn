import { AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

// Pengganti pemilih unit kerja bila daftarnya gagal dimuat.
export function GagalMuatUnitKerja({ onCobaLagi, className = '' }) {
    return (
        <div role="alert" className={`flex flex-wrap items-center gap-2 text-sm text-destructive ${className}`}>
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Daftar unit kerja gagal dimuat, pemilih unit belum tersedia.</span>
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={onCobaLagi}>
                Coba lagi
            </Button>
        </div>
    )
}
