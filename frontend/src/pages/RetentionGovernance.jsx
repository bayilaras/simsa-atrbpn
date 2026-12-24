import { useCallback, useState } from 'react'
import { Scale, ShieldCheck } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/context/AuthContext'
import { usePaginatedResource } from '@/hooks/use-paginated-resource'
import { ADMIN_ROLES } from '@/lib/role-access'
import retentionGovernanceService from '@/services/retention-governance.service'
import { AppraisalsTab } from '@/components/retention-governance/AppraisalsTab'
import { RetentionEventsTab } from '@/components/retention-governance/RetentionEventsTab'
import { PermanentTransfersTab } from '@/components/retention-governance/PermanentTransfersTab'
import { PAGE_SIZE } from '@/components/retention-governance/retention-governance-helpers'

const fetchTransfers = ({ page, limit }) => retentionGovernanceService.listPermanentTransfers({ page, limit })

export default function RetentionGovernance() {
    const { user } = useAuth()
    const canOperate = ADMIN_ROLES.includes(user?.role)
    const [tab, setTab] = useState('appraisals')
    const [appraisalStatus, setAppraisalStatus] = useState('all')
    const [eventStatus, setEventStatus] = useState('pending')

    // Each list loads on its own: a page or filter change refetches only that
    // list, and the tabs stay mounted. All three still load on open because
    // the tab counters need every total.
    const fetchAppraisals = useCallback(({ page, limit }) => retentionGovernanceService.listAppraisals({
        ...(appraisalStatus === 'all' ? {} : { status: appraisalStatus }), page, limit,
    }), [appraisalStatus])
    const fetchEvents = useCallback(({ page, limit }) => retentionGovernanceService.listRetentionEvents({
        verificationStatus: eventStatus, page, limit,
    }), [eventStatus])

    const appraisalList = usePaginatedResource(fetchAppraisals, { queryKey: appraisalStatus, pageSize: PAGE_SIZE })
    const eventList = usePaginatedResource(fetchEvents, { queryKey: eventStatus, pageSize: PAGE_SIZE })
    const transferList = usePaginatedResource(fetchTransfers, { pageSize: PAGE_SIZE })

    const loadErrors = [
        appraisalList.error && `Penilaian: ${appraisalList.error.message || 'gagal dimuat'}`,
        eventList.error && `Peristiwa retensi: ${eventList.error.message || 'gagal dimuat'}`,
        transferList.error && `Penyerahan: ${transferList.error.message || 'gagal dimuat'}`,
    ].filter(Boolean)

    const counters = {
        appraisal: appraisalList.loading ? '…' : appraisalList.total,
        events: eventList.loading ? '…' : eventList.total,
        transfers: transferList.loading ? '…' : transferList.total,
    }

    return (
        <div className="space-y-6">
            <div>
                <h1 className="flex items-center gap-2 text-2xl font-bold"><Scale className="h-6 w-6 text-violet-600 dark:text-violet-400" /> Tata Kelola Retensi</h1>
                <p className="text-sm text-muted-foreground">Penilaian oleh petugas, verifikasi tanggal mulai hitung retensi, keputusan per komponen, dan penyerahan arsip permanen.</p>
            </div>

            <Alert>
                <ShieldCheck className="h-4 w-4" />
                <AlertTitle>Tidak ada keputusan otomatis</AlertTitle>
                <AlertDescription>
                    Musnah hanya berarti layak diajukan. Persetujuan, legal hold, bukti peristiwa, dan pengecualian komponen tetap ditelaah petugas berbeda.
                    {!canOperate && ' Anda berada dalam mode audit baca-saja.'}
                </AlertDescription>
            </Alert>

            {loadErrors.length > 0 && (
                <Alert variant="destructive">
                    <AlertTitle>Sebagian data tata kelola tidak dapat dimuat</AlertTitle>
                    <AlertDescription>{loadErrors.join(' · ')}</AlertDescription>
                </Alert>
            )}

            <Tabs value={tab} onValueChange={setTab}>
                <TabsList className="w-full sm:w-auto">
                    <TabsTrigger value="appraisals">Penilaian ({counters.appraisal})</TabsTrigger>
                    <TabsTrigger value="events">Tanggal Mulai Hitung Retensi ({counters.events})</TabsTrigger>
                    <TabsTrigger value="transfers">Penyerahan Permanen ({counters.transfers})</TabsTrigger>
                </TabsList>

                <TabsContent value="appraisals" className="space-y-4">
                    <AppraisalsTab
                        user={user}
                        canOperate={canOperate}
                        appraisalStatus={appraisalStatus}
                        onStatusChange={setAppraisalStatus}
                        appraisalList={appraisalList}
                    />
                </TabsContent>

                <TabsContent value="events" className="space-y-4">
                    <RetentionEventsTab
                        user={user}
                        canOperate={canOperate}
                        eventStatus={eventStatus}
                        onStatusChange={setEventStatus}
                        eventList={eventList}
                    />
                </TabsContent>

                <TabsContent value="transfers" className="space-y-4">
                    <PermanentTransfersTab
                        user={user}
                        canOperate={canOperate}
                        transferList={transferList}
                    />
                </TabsContent>
            </Tabs>
        </div>
    )
}
