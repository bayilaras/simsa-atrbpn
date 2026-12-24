import { AlertTriangle, Archive, Clock, FileText, History, Trash2, XCircle } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export function RetentionSummaryCards({ summary }) {
    return (
        <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="shadow-sm border-l-4 border-l-yellow-400">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Akan Inaktif</CardTitle>
                        <Clock aria-hidden="true" className="h-4 w-4 text-yellow-500 dark:text-yellow-400" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-yellow-600 dark:text-yellow-400">
                            {summary?.summary?.willBeInactive || 0}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                            Berkas dalam 30 hari ke depan
                        </p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-blue-500">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Sudah Inaktif</CardTitle>
                        <Archive aria-hidden="true" className="h-4 w-4 text-blue-500 dark:text-blue-400" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                            {summary?.summary?.alreadyInactive || 0}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                            Berkas masa inaktif berjalan
                        </p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-orange-500">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Akan Kadaluarsa</CardTitle>
                        <AlertTriangle aria-hidden="true" className="h-4 w-4 text-orange-500 dark:text-orange-400" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                            {summary?.summary?.willExpire || 0}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                            Berkas dalam 30 hari ke depan
                        </p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-red-500 bg-red-50/10 dark:bg-red-500/5">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Sudah Kadaluarsa</CardTitle>
                        <XCircle aria-hidden="true" className="h-4 w-4 text-red-500 dark:text-red-400" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                            {summary?.summary?.expired || 0}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                            Berkas perlu tindak lanjut
                        </p>
                    </CardContent>
                </Card>
            </div>

            {summary?.expiredByHasilAkhir && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {Object.entries(summary.expiredByHasilAkhir).map(([key, count]) => {
                        let conf = { label: key, icon: FileText, color: 'bg-muted text-foreground' }
                        if (key === 'musnah') conf = { label: 'Musnah', icon: Trash2, color: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300' }
                        if (key === 'permanen') conf = { label: 'Permanen', icon: Archive, color: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300' }
                        if (key === 'dinilaiKembali') conf = { label: 'Dinilai Kembali', icon: History, color: 'bg-yellow-100 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-300' }
                        if (key === 'belumDitentukan') conf = { ...conf, label: 'Belum Ditentukan' }

                        const Icon = conf.icon

                        return (
                            <div key={key} className="flex items-center gap-3 p-3 rounded-lg border bg-card shadow-sm">
                                <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${conf.color}`}>
                                    <Icon aria-hidden="true" className="h-5 w-5" />
                                </div>
                                <div>
                                    <p className="text-xl font-bold leading-none">{count}</p>
                                    <p className="text-xs text-muted-foreground mt-1 capitalize">{conf.label}</p>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}

            {(summary?.summary?.missingTrigger > 0 || summary?.summary?.held > 0) && (
                <Alert className="border-amber-200 bg-amber-50/60 dark:bg-amber-500/10">
                    <AlertTriangle aria-hidden="true" className="h-4 w-4 text-amber-600" />
                    <AlertTitle>Kontrol retensi aman</AlertTitle>
                    <AlertDescription>
                        {summary?.summary?.missingTrigger || 0} arsip belum memiliki tanggal mulai hitung retensi dan {summary?.summary?.held || 0} arsip sedang legal hold. Keduanya dikeluarkan dari kandidat penyusutan.
                    </AlertDescription>
                </Alert>
            )}
        </>
    )
}
