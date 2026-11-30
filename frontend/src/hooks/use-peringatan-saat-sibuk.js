import { useEffect } from 'react'
import { tandaiBelumDisimpan } from '@/lib/perubahan-belum-disimpan'

/**
 * Selama proses yang tidak dapat dilanjutkan setelah halaman dimuat ulang
 * (mis. impor bertahap) masih berjalan, peramban menanyakan konfirmasi saat
 * tab ditutup atau dimuat ulang, dan pembaruan aplikasi tidak memuat ulang
 * tab ini dengan sendirinya.
 */
export function usePeringatanSaatSibuk(sibuk) {
    useEffect(() => {
        if (!sibuk) return undefined
        const token = {}
        const handler = (event) => {
            event.preventDefault()
            event.returnValue = '' // Chrome memerlukan ini
        }
        window.addEventListener('beforeunload', handler)
        tandaiBelumDisimpan(token, true)
        return () => {
            window.removeEventListener('beforeunload', handler)
            tandaiBelumDisimpan(token, false)
        }
    }, [sibuk])
}
