import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { KemajuanUnggah, StatusDrafIsian } from '@/components/surat/DrafIsianFormulir';
import { AlertCircle, Archive, CheckCircle2, Loader2, Save } from 'lucide-react';

export function AlertHasilFormulirSurat({
    error,
    errorRef,
    konflikVersi,
    onMuatUlang,
    success,
    pesanSukses,
}) {
    return (
        <>
            {error && (
                <Alert ref={errorRef} tabIndex={-1} variant="destructive" className="animate-in slide-in-from-top-2">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        <p>{error}</p>
                        {konflikVersi && (
                            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onMuatUlang}>
                                Muat ulang
                            </Button>
                        )}
                    </AlertDescription>
                </Alert>
            )}

            {success && (
                <Alert className="border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 animate-in slide-in-from-top-2">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription>
                        <p><span className="font-medium">Berhasil!</span> {pesanSukses}</p>
                    </AlertDescription>
                </Alert>
            )}
        </>
    );
}

export function BilahSimpanSurat({
    statusDraf,
    kemajuanUnggah,
    unggahBisaDibatalkan,
    onBatalkanUnggah,
    onBatal,
    saveLocked,
    submitDisabled,
    isSubmitting,
    success,
    isEditMode,
    labelSimpanDanLanjut,
    onSimpanDanLanjut,
    ikonSimpanDanLanjut: IkonSimpanDanLanjut = Archive,
    kelasTombolSimpan = 'min-w-[140px] bg-primary hover:bg-primary/90 rounded-full px-8 shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-all',
}) {
    return (
        <div className="sticky bottom-0 z-30 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-border/50 bg-card/95 px-4 py-3 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] backdrop-blur-md sm:mx-0 sm:rounded-t-xl sm:border-x">
            <div className="mr-auto flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                <div className="hidden sm:block">
                    <StatusDrafIsian status={statusDraf} />
                </div>
                <KemajuanUnggah persen={kemajuanUnggah} />
            </div>

            {unggahBisaDibatalkan ? (
                <Button type="button" variant="outline" size="lg" onClick={onBatalkanUnggah} className="rounded-full px-6">
                    Batalkan unggah
                </Button>
            ) : (
                <Button type="button" variant="outline" size="lg" disabled={saveLocked} onClick={onBatal} className="rounded-full px-6">
                    Batal
                </Button>
            )}
            {!isEditMode && !success && labelSimpanDanLanjut && onSimpanDanLanjut && (
                <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    disabled={submitDisabled}
                    onClick={onSimpanDanLanjut}
                    className="rounded-full border border-primary/25 px-6"
                >
                    <IkonSimpanDanLanjut className="mr-2 h-4 w-4" aria-hidden="true" />
                    {labelSimpanDanLanjut}
                </Button>
            )}
            <Button
                type="submit"
                size="lg"
                disabled={submitDisabled}
                className={kelasTombolSimpan}
            >
                {isSubmitting ? (
                    <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        {kemajuanUnggah !== null && kemajuanUnggah < 100 ? `Mengunggah ${kemajuanUnggah}%` : 'Menyimpan...'}
                    </>
                ) : (
                    <>
                        <Save className="h-4 w-4 mr-2" />
                        {success ? 'Tersimpan' : isEditMode ? 'Perbarui' : 'Simpan'}
                    </>
                )}
            </Button>
        </div>
    );
}
