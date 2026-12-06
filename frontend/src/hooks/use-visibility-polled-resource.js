import { useEffect, useState } from 'react'

/**
 * Hook bersama untuk indikator/lencana latar belakang yang hanya memuat saat tab
 * terlihat, menghormati jeda minimum `refreshMs`, membatalkan permintaan via
 * `AbortController` (bila `abortable`), dan dapat menerima pembaruan langsung
 * lewat `CustomEvent` di `window` tanpa permintaan tambahan.
 */
export function useVisibilityPolledResource({
    enabled = true,
    refreshMs,
    initialValue,
    fetcher,
    parseResult = (value) => value,
    eventName,
    parseEvent,
    onEventAccepted,
    abortable = false,
}) {
    const [value, setValue] = useState(initialValue)

    useEffect(() => {
        if (!enabled) return undefined
        let aktif = true
        let controller = null
        let terakhir = -Infinity
        let tungguHingga = 0

        const muat = () => {
            if (document.visibilityState === 'hidden') return
            const sekarang = Date.now()
            if (sekarang < tungguHingga) return
            if (sekarang - terakhir < refreshMs) return
            terakhir = sekarang
            if (abortable) {
                controller?.abort()
                controller = new AbortController()
            }
            let panggilan
            try {
                panggilan = abortable ? fetcher({ signal: controller.signal }) : fetcher()
            } catch (error) {
                panggilan = Promise.reject(error)
            }
            Promise.resolve(panggilan)
                .then((hasil) => {
                    if (!aktif) return
                    const nilaiBaru = parseResult(hasil)
                    if (nilaiBaru !== undefined) setValue(nilaiBaru)
                })
                .catch((error) => {
                    if (!aktif) return
                    const status = error?.status || error?.response?.status
                    if (status === 429 || status === 503) {
                        const retrySeconds = Number(
                            error?.retryAfterSeconds
                            ?? error?.data?.retryAfterSeconds
                            ?? error?.response?.headers?.get?.('Retry-After'),
                        )
                        const delayMs = Number.isFinite(retrySeconds) && retrySeconds > 0
                            ? Math.min(retrySeconds * 1000, 15 * 60 * 1000)
                            : Math.max(refreshMs, 60_000)
                        tungguHingga = Date.now() + delayMs
                    }
                    // Indikator/lencana bukan jalur kritis: nilai terakhir dipertahankan.
                })
        }

        const terimaPeristiwa = eventName && parseEvent
            ? (event) => {
                if (!aktif) return
                const nilaiBaru = parseEvent(event)
                if (nilaiBaru === undefined) return
                terakhir = Date.now()
                onEventAccepted?.(nilaiBaru)
                setValue(nilaiBaru)
            }
            : null

        muat()
        const timer = window.setInterval(muat, refreshMs)
        document.addEventListener('visibilitychange', muat)
        if (terimaPeristiwa) window.addEventListener(eventName, terimaPeristiwa)

        return () => {
            aktif = false
            controller?.abort()
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', muat)
            if (terimaPeristiwa) window.removeEventListener(eventName, terimaPeristiwa)
        }
    }, [enabled, refreshMs, fetcher, parseResult, eventName, parseEvent, onEventAccepted, abortable])

    return enabled ? value : initialValue
}
