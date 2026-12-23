import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'

const LAMA_TANDA_MS = 2000

// Cadangan bila Clipboard API tidak ada (halaman tanpa HTTPS) atau izinnya
// ditolak peramban: salin lewat seleksi teks, lalu kembalikan fokus ke tombol.
function salinLewatSeleksi(teks) {
    if (typeof document.execCommand !== 'function') return false
    const fokusSemula = document.activeElement
    const bantu = document.createElement('textarea')
    bantu.value = teks
    bantu.setAttribute('readonly', '')
    bantu.style.position = 'fixed'
    bantu.style.opacity = '0'
    document.body.appendChild(bantu)
    bantu.focus()
    bantu.select()
    try {
        return document.execCommand('copy')
    } catch {
        return false
    } finally {
        bantu.remove()
        fokusSemula?.focus?.()
    }
}

async function salinKePapanKlip(teks) {
    try {
        await navigator.clipboard.writeText(teks)
        return true
    } catch {
        return salinLewatSeleksi(teks)
    }
}

/**
 * Menyalin satu nilai pendek (misalnya nomor surat) ke papan klip.
 * `label` menamai nilai itu untuk nama tombol dan pesan: "nomor surat".
 * Tidak tampil bila nilainya kosong.
 */
export function TombolSalin({ nilai, label, className }) {
    const { toast } = useToast()
    const [disalin, setDisalin] = useState(false)
    const pewaktu = useRef(null)
    useEffect(() => () => clearTimeout(pewaktu.current), [])

    const teks = typeof nilai === 'string' ? nilai.trim() : ''
    if (!teks) return null

    const salin = async () => {
        if (await salinKePapanKlip(teks)) {
            setDisalin(true)
            clearTimeout(pewaktu.current)
            pewaktu.current = setTimeout(() => setDisalin(false), LAMA_TANDA_MS)
            return
        }
        toast({
            title: 'Tidak dapat menyalin',
            description: `Peramban menolak akses papan klip. Blok ${label} lalu salin secara manual.`,
            variant: 'destructive',
        })
    }

    const Ikon = disalin ? Check : Copy
    return (
        <>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn('size-9 shrink-0', disalin && 'text-emerald-600 dark:text-emerald-400', className)}
                aria-label={`Salin ${label}`}
                title={`Salin ${label}`}
                onClick={salin}
            >
                <Ikon className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span role="status" className="sr-only">{disalin ? `${label} disalin` : ''}</span>
        </>
    )
}

export default TombolSalin
