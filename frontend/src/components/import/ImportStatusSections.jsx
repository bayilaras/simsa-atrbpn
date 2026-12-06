import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'

/**
 * Tampilan kemajuan impor bertahap yang dipakai bersama oleh `ImportFileDialog`
 * dan `ImportFromGDrive`.
 */
export function ImportProgressSection({
    progress,
    sinkron,
    continueSeconds,
    stopping,
    onStop,
    showSpinner = false,
    labelSedangMengimpor = 'Mengimpor data…',
    catatanJendela = 'Biarkan jendela ini terbuka. Berkas yang panjang diimpor per bagian; baris yang sudah tersimpan tetap tercatat bila impor dihentikan.',
    renderStopButton,
}) {
    const persentase = progress?.totalRows
        ? Math.round((progress.processedRows / progress.totalRows) * 100)
        : 0

    return (
        <div className={`flex flex-col items-center ${showSpinner ? 'py-12' : 'py-6'} text-center`}>
            {showSpinner && (
                <Loader2 aria-hidden="true" className="mb-4 h-10 w-10 animate-spin text-primary" />
            )}
            <div role="status" aria-live="polite" className="flex w-full flex-col items-center text-center">
                <p className="text-sm font-medium text-muted-foreground">{labelSedangMengimpor}</p>
                {progress && (
                    <>
                        <div
                            role="progressbar"
                            aria-label="Kemajuan impor"
                            aria-valuemin={0}
                            aria-valuemax={progress.totalRows}
                            aria-valuenow={progress.processedRows}
                            className="mt-4 h-2 w-full max-w-sm overflow-hidden rounded-full bg-muted"
                        >
                            <div
                                className="h-full bg-primary transition-[width]"
                                style={{ width: `${persentase}%` }}
                            />
                        </div>
                        <p className="mt-2 text-sm text-foreground">{`${progress.processedRows} dari ${progress.totalRows} baris diproses`}</p>
                        <p className="text-xs text-muted-foreground">
                            {`Tersimpan ${progress.importedRows}${sinkron ? ` · diperbarui ${progress.updatedRows}` : ''} · duplikat ${progress.duplicateRows} · dilewati ${progress.skippedRows}`}
                        </p>
                    </>
                )}
                {continueSeconds > 0 && (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                        Batas permintaan impor tercapai; dilanjutkan otomatis dalam {continueSeconds} detik.
                    </p>
                )}
            </div>
            <p className="mt-3 max-w-sm text-center text-xs text-muted-foreground">
                {catatanJendela}
            </p>
            {renderStopButton ? (
                renderStopButton({ stopping, onStop })
            ) : (
                <button
                    type="button"
                    data-slot="button"
                    onClick={onStop}
                    disabled={stopping}
                    className="mt-4 min-h-11 rounded-lg border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
                >
                    {stopping ? 'Menghentikan setelah bagian ini…' : 'Hentikan setelah bagian ini'}
                </button>
            )}
        </div>
    )
}

/**
 * Kotak ringkasan hasil impor (`role="status"`) yang dipakai bersama oleh
 * `ImportFileDialog` dan `ImportFromGDrive`.
 */
export function ImportSummaryBanner({ summary, result }) {
    const kelasKotak = summary.tone === 'warning'
        ? 'border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15'
        : summary.tone === 'success'
            ? 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15'
            : 'border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15'

    return (
        <div role="status" aria-live="polite" className={`flex items-start gap-3 rounded-lg border p-4 ${kelasKotak}`}>
            {summary.tone === 'success' ? (
                <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            ) : (
                <AlertCircle
                    aria-hidden="true"
                    className={`mt-0.5 h-5 w-5 ${summary.tone === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'}`}
                />
            )}
            <div>
                <p className="font-medium text-foreground">{summary.title}</p>
                {result.notice && (
                    <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">{result.notice}</p>
                )}
                <p className="mt-1 text-sm text-muted-foreground">
                    {summary.duplicateOnly
                        ? 'Seluruh baris sudah tercatat; tidak ada data baru yang ditambahkan.'
                        : `${result.importedRows} dari ${result.totalRows} baris berhasil diimpor`}
                </p>
                {result.updatedRows > 0 && (
                    <p className="mt-1 text-sm text-blue-600 dark:text-blue-400">{`${result.updatedRows} baris diperbarui dari sumber`}</p>
                )}
                {summary.lockedRows > 0 && (
                    <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">{`${summary.lockedRows} baris tidak diperbarui; lihat rincian di bawah.`}</p>
                )}
                {result.skippedRows > 0 && (
                    <p className="mt-1 text-sm text-amber-600 dark:text-amber-400">
                        {result.skippedRows} baris dilewati (data tidak valid/kosong)
                    </p>
                )}
                {summary.duplicateLines.map((line) => (
                    <p key={line} className="mt-1 text-sm text-blue-600 dark:text-blue-400">{line}</p>
                ))}
            </div>
        </div>
    )
}
