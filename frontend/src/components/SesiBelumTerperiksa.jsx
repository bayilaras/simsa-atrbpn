import { useState } from 'react'
import { Loader2, RefreshCw, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/button'

// Server tidak menjawab saat sesi diperiksa (jaringan putus atau layanan
// sedang terganggu). Sesi mungkin masih sah, jadi pengguna tidak dibawa ke
// halaman masuk; ia dapat mencoba lagi dari sini.
export function SesiBelumTerperiksa({ onCobaLagi }) {
    const [mencoba, setMencoba] = useState(false)

    const cobaLagi = async () => {
        if (mencoba) return
        setMencoba(true)
        try {
            await onCobaLagi?.()
        } finally {
            setMencoba(false)
        }
    }

    return (
        <main className="flex min-h-svh items-center justify-center bg-background p-6">
            <div role="alert" className="max-w-md space-y-4 text-center">
                <WifiOff aria-hidden="true" className="mx-auto h-10 w-10 text-muted-foreground" />
                <h1 className="text-xl font-semibold">Belum dapat terhubung ke server</h1>
                <p className="text-muted-foreground">
                    Sesi Anda belum dapat diperiksa. Periksa koneksi internet, lalu coba lagi. Anda tidak perlu masuk ulang bila sesi masih berlaku.
                </p>
                <Button type="button" onClick={cobaLagi} disabled={mencoba}>
                    {mencoba
                        ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />
                        : <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />}
                    {mencoba ? 'Menghubungkan…' : 'Coba lagi'}
                </Button>
            </div>
        </main>
    )
}

export default SesiBelumTerperiksa
