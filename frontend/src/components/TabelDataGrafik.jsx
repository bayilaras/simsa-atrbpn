// Alternatif teks untuk grafik: angka yang sama dalam tabel ringkas,
// terlipat secara bawaan agar tampilan tetap rapi, dan terbaca pembaca layar.
export function TabelDataGrafik({ judul, labelKolom, labels = [], datasets = [] }) {
    if (!labels.length || !datasets.length) return null
    return (
        <details className="mt-3 text-sm">
            <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-1 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Lihat data grafik dalam tabel
            </summary>
            <div className="mt-2 max-h-72 overflow-auto rounded-md border">
                <table className="w-full text-left text-xs sm:text-sm">
                    <caption className="sr-only">{judul}</caption>
                    <thead className="sticky top-0 bg-muted">
                        <tr>
                            <th scope="col" className="px-3 py-2 font-medium">{labelKolom}</th>
                            {datasets.map(dataset => (
                                <th key={dataset.label} scope="col" className="px-3 py-2 text-right font-medium">{dataset.label}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {labels.map((label, indeks) => (
                            <tr key={`${label}-${indeks}`} className="border-t">
                                <th scope="row" className="px-3 py-1.5 font-normal">{label}</th>
                                {datasets.map(dataset => (
                                    <td key={dataset.label} className="px-3 py-1.5 text-right tabular-nums">{dataset.data?.[indeks] ?? 0}</td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </details>
    )
}

export default TabelDataGrafik
