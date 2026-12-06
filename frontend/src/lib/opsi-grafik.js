/**
 * Bangun opsi dasar Chart.js berbasis token warna tema dan preferensi gerak.
 *
 * @param {object} warna - Objek warna dari `useWarnaGrafik()`
 * @param {object} [opsi]
 * @param {boolean} [opsi.reducedMotion=false]
 * @param {'top' | 'bottom'} [opsi.posisiLegenda='top']
 * @param {number} [opsi.ukuranTeksSumbu=12]
 * @param {boolean} [opsi.tampilkanWarnaTooltip=false]
 * @param {boolean} [opsi.bulatSumbuY=false]
 * @param {'x' | 'y'} [opsi.indexAxis]
 */
export function buatOpsiGrafikDasar(warna, {
    reducedMotion = false,
    posisiLegenda = 'top',
    ukuranTeksSumbu = 12,
    tampilkanWarnaTooltip = false,
    bulatSumbuY = false,
    indexAxis,
} = {}) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        ...(indexAxis ? { indexAxis } : {}),
        animation: reducedMotion ? false : undefined,
        plugins: {
            legend: {
                position: posisiLegenda,
                labels: {
                    usePointStyle: true,
                    boxWidth: 8,
                    ...(posisiLegenda === 'bottom' ? { padding: 20 } : {}),
                    color: warna.teks,
                    font: { size: 12, family: 'Inter Variable, sans-serif' },
                },
            },
            tooltip: {
                backgroundColor: warna.latarTooltip,
                titleColor: warna.teksTooltip,
                bodyColor: warna.teksTooltip,
                borderColor: warna.tepiTooltip,
                borderWidth: 1,
                padding: 10,
                cornerRadius: 8,
                displayColors: tampilkanWarnaTooltip,
            },
        },
        scales: {
            y: {
                beginAtZero: true,
                grid: { color: warna.garis, borderDash: [4, 4] },
                border: bulatSumbuY ? { display: false, dash: [3, 3] } : undefined,
                ticks: {
                    font: { size: ukuranTeksSumbu },
                    color: warna.teks,
                    ...(bulatSumbuY ? { precision: 0 } : {}),
                },
            },
            x: {
                grid: { display: false },
                ...(bulatSumbuY ? { border: { display: false } } : {}),
                ticks: { font: { size: ukuranTeksSumbu }, color: warna.teks },
            },
        },
        interaction: {
            mode: 'index',
            intersect: false,
        },
    };
}
