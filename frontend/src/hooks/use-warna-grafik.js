import { useEffect, useState } from 'react'

// Grafik chart.js digambar di kanvas, jadi kelas Tailwind tidak berlaku.
// Hook ini membaca token tema (terang/gelap) agar label sumbu, garis bantu,
// dan tooltip tetap kontras di kedua tema.
const CADANGAN = {
    teks: '#475569',
    garis: '#e2e8f0',
    latarTooltip: '#ffffff',
    teksTooltip: '#1e293b',
    tepiTooltip: '#e2e8f0',
}

function bacaToken() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return CADANGAN
    const gaya = window.getComputedStyle(document.documentElement)
    const token = (nama, cadangan) => gaya.getPropertyValue(nama).trim() || cadangan
    return {
        teks: token('--muted-foreground', CADANGAN.teks),
        garis: token('--border', CADANGAN.garis),
        latarTooltip: token('--popover', CADANGAN.latarTooltip),
        teksTooltip: token('--popover-foreground', CADANGAN.teksTooltip),
        tepiTooltip: token('--border', CADANGAN.tepiTooltip),
    }
}

export function useWarnaGrafik() {
    const [warna, setWarna] = useState(bacaToken)
    useEffect(() => {
        if (typeof MutationObserver === 'undefined') return undefined
        // Tema berganti lewat kelas pada <html>.
        const pengamat = new MutationObserver(() => setWarna(bacaToken()))
        pengamat.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
        return () => pengamat.disconnect()
    }, [])
    return warna
}
