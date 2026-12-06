import { ArrowDownLeft, CheckCircle, Clock, Loader2, Send, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export function DistributionStatsCards({ stats }) {
    if (!stats) return null
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Surat Masuk</CardTitle>
                    <div className="p-2 bg-blue-100 dark:bg-blue-500/15 rounded-full">
                        <ArrowDownLeft aria-hidden="true" className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{stats.inbox?.total || 0}</div>
                    <p className="text-xs text-muted-foreground mt-1">
                        <span className="font-medium text-orange-600 dark:text-orange-400">{stats.inbox?.pending || 0}</span> menunggu diterima
                    </p>
                </CardContent>
            </Card>
            <Card className="shadow-sm border-l-4 border-l-orange-500 card-hover">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Perlu Proses</CardTitle>
                    <div className="p-2 bg-orange-100 dark:bg-orange-500/15 rounded-full">
                        <Clock aria-hidden="true" className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                        {(stats.inbox?.pending || 0) + (stats.inbox?.received || 0)}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">Belum tuntas</p>
                </CardContent>
            </Card>
            <Card className="shadow-sm border-l-4 border-l-emerald-500 card-hover">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Selesai</CardTitle>
                    <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-full">
                        <CheckCircle aria-hidden="true" className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.inbox?.processed || 0}</div>
                    <p className="text-xs text-muted-foreground mt-1">Telah diproses</p>
                </CardContent>
            </Card>
            <Card className="shadow-sm border-l-4 border-l-indigo-500 card-hover">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Surat Dikirim</CardTitle>
                    <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-full">
                        <Send aria-hidden="true" className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">{stats.outbox?.total || 0}</div>
                    <p className="text-xs text-muted-foreground mt-1">
                        <span className="font-medium text-orange-600 dark:text-orange-400">{stats.outbox?.pending || 0}</span> belum diterima
                    </p>
                </CardContent>
            </Card>
        </div>
    )
}

export function DistributionRejectDialog({
    open,
    onOpenChange,
    selectedDistribution,
    rejectReason,
    onRejectReasonChange,
    actionLoading,
    onCancel,
    onConfirm,
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={!actionLoading} aria-busy={actionLoading}>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-destructive">
                        <XCircle aria-hidden="true" className="h-5 w-5" />
                        Tolak Distribusi
                    </DialogTitle>
                    <DialogDescription>
                        Surat akan dikembalikan ke pengirim. Harap berikan alasan penolakan yang jelas.
                    </DialogDescription>
                </DialogHeader>
                <div className="py-4 space-y-4">
                    <div className="bg-muted/30 p-3 rounded-md text-sm border border-border/50">
                        <span className="font-semibold text-foreground">Surat:</span> {selectedDistribution?.masked ? 'Dikecualikan' : selectedDistribution?.surat?.perihal}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="reject-distribution-reason">Alasan penolakan <span aria-hidden="true" className="text-destructive">*</span></Label>
                        <Textarea
                            id="reject-distribution-reason"
                            aria-label="Alasan penolakan"
                            aria-required="true"
                            aria-describedby="reject-distribution-reason-hint"
                            placeholder="Tuliskan alasan penolakan di sini..."
                            value={rejectReason}
                            onChange={(e) => onRejectReasonChange(e.target.value)}
                            disabled={actionLoading}
                            rows={4}
                            className="bg-background focus:bg-background"
                        />
                        <p id="reject-distribution-reason-hint" className="text-xs text-muted-foreground">Alasan wajib diisi sebelum surat dikembalikan ke pengirim.</p>
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onCancel} disabled={actionLoading}>
                        Batal
                    </Button>
                    <Button type="button" variant="destructive" onClick={onConfirm} disabled={actionLoading}>
                        {actionLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                        {actionLoading ? 'Mengirim...' : 'Tolak & Kembalikan'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
