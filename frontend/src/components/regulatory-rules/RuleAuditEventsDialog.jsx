import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import regulatoryRuleSetService from '@/services/regulatory-rule-set.service'
import {
    AUDIT_PAGE_SIZE,
    auditPaginationFrom,
    EMPTY_AUDIT_PAGINATION,
    formatRuleTimestamp,
} from './regulatory-rules-helpers'

function AuditPagination({ pagination, loading, onPageChange }) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <p className="text-xs text-muted-foreground">{pagination.total} peristiwa · Halaman {pagination.page} dari {pagination.totalPages}</p>
            <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" disabled={loading || pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)}>Sebelumnya</Button>
                <Button type="button" size="sm" variant="outline" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => onPageChange(pagination.page + 1)}>Berikutnya</Button>
            </div>
        </div>
    )
}

export function RuleAuditEventsDialog({ ruleSet, onClose }) {
    const { toast } = useToast()
    const [events, setEvents] = useState([])
    const [eventsIntegrity, setEventsIntegrity] = useState(null)
    const [eventsLoading, setEventsLoading] = useState(false)
    const [eventsPagination, setEventsPagination] = useState(EMPTY_AUDIT_PAGINATION)

    const loadEventsPage = useCallback(async (targetRuleSet, page, checkIntegrity = false) => {
        if (!targetRuleSet) return
        setEventsLoading(true)
        try {
            const [eventsResult, integrityResult] = await Promise.allSettled([
                regulatoryRuleSetService.listEvents(targetRuleSet.id, { page, limit: AUDIT_PAGE_SIZE }),
                checkIntegrity ? regulatoryRuleSetService.verifyEventIntegrity(targetRuleSet.id) : Promise.resolve(null),
            ])
            if (eventsResult.status === 'rejected') throw eventsResult.reason
            setEvents(eventsResult.value.data || [])
            setEventsPagination(auditPaginationFrom(eventsResult.value, page))
            if (checkIntegrity) {
                setEventsIntegrity(integrityResult.status === 'fulfilled'
                    ? integrityResult.value?.data
                    : { valid: false, error: integrityResult.reason?.message || 'Verifikasi gagal' })
            }
        } catch (error) {
            toast({ title: 'Jejak audit gagal dimuat', description: error.message, variant: 'destructive' })
        } finally {
            setEventsLoading(false)
        }
    }, [toast])

    useEffect(() => {
        if (!ruleSet) return undefined
        let active = true
        async function fetchInitial() {
            setEventsLoading(true)
            try {
                const [eventsResult, integrityResult] = await Promise.allSettled([
                    regulatoryRuleSetService.listEvents(ruleSet.id, { page: 1, limit: AUDIT_PAGE_SIZE }),
                    regulatoryRuleSetService.verifyEventIntegrity(ruleSet.id),
                ])
                if (!active) return
                if (eventsResult.status === 'rejected') throw eventsResult.reason
                setEvents(eventsResult.value.data || [])
                setEventsPagination(auditPaginationFrom(eventsResult.value, 1))
                setEventsIntegrity(integrityResult.status === 'fulfilled'
                    ? integrityResult.value?.data
                    : { valid: false, error: integrityResult.reason?.message || 'Verifikasi gagal' })
            } catch (error) {
                if (active) toast({ title: 'Jejak audit gagal dimuat', description: error.message, variant: 'destructive' })
            } finally {
                if (active) setEventsLoading(false)
            }
        }
        void fetchInitial()
        return () => { active = false }
    }, [ruleSet, toast])

    return (
        <Dialog open={Boolean(ruleSet)} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>Jejak audit versi {ruleSet?.version}</DialogTitle>
                    <DialogDescription>Perubahan isi, bukti, dan status tersusun kronologis serta saling ditautkan oleh hash.</DialogDescription>
                </DialogHeader>
                {eventsIntegrity && (
                    <Alert variant={eventsIntegrity.valid ? 'default' : 'destructive'}>
                        {eventsIntegrity.valid ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4" />}
                        <AlertTitle>{eventsIntegrity.valid ? 'Rantai audit utuh' : 'Integritas rantai audit bermasalah'}</AlertTitle>
                        <AlertDescription>
                            {eventsIntegrity.valid
                                ? `${eventsIntegrity.checkedEvents || 0} peristiwa diverifikasi ulang dari isi dan hash sebelumnya.`
                                : eventsIntegrity.error || `Rantai terputus pada peristiwa ${eventsIntegrity.brokenEventId || 'yang tidak diketahui'}.`}
                        </AlertDescription>
                    </Alert>
                )}
                {eventsLoading ? (
                    <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
                ) : events.length === 0 ? (
                    <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">Belum ada peristiwa audit.</p>
                ) : (
                    <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
                        {events.map((event) => (
                            <div key={event.id} className="rounded-md border p-3 text-sm">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Badge variant="outline">{event.entityType}</Badge>
                                        <span className="font-semibold">{event.action}</span>
                                        {event.itemCode && <span className="font-mono text-xs">{event.itemCode}</span>}
                                    </div>
                                    <span className="text-xs text-muted-foreground">{formatRuleTimestamp(event.createdAt)}</span>
                                </div>
                                <p className="mt-2">{event.reason || 'Tanpa catatan tambahan'}</p>
                                <p className="mt-2 text-xs text-muted-foreground">Pelaku: {event.actorEmail || event.actorId || 'sistem'}</p>
                                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">Hash: {event.eventHash}</p>
                            </div>
                        ))}
                    </div>
                )}
                {eventsPagination.total > 0 && (
                    <AuditPagination
                        pagination={eventsPagination}
                        loading={eventsLoading}
                        onPageChange={(page) => loadEventsPage(ruleSet, page)}
                    />
                )}
                <DialogFooter sticky><Button variant="outline" onClick={onClose}>Tutup</Button></DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
