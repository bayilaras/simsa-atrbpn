import { Loader2 } from 'lucide-react'

/**
 * Penanda kecil saat daftar dimuat ulang sementara baris sebelumnya tetap
 * tampil (kembali dari halaman detail, ganti filter atau halaman). Baris lama
 * diredupkan dan tidak dapat ditekan sampai jawaban baru tiba.
 */
export function MemperbaruiDaftar() {
    return (
        <p role="status" className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Memperbarui daftar…
        </p>
    )
}

export const KELAS_BARIS_LAMA = 'pointer-events-none opacity-60 transition-opacity'
