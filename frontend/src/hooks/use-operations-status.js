import api from '@/services/api'
import { OPERATIONS_STATUS_EVENT, OPERATIONS_STATUS_REFRESH_MS } from '@/lib/operations-status'
import { useVisibilityPolledResource } from './use-visibility-polled-resource'

const STATUS_DIKENAL = ['healthy', 'attention', 'failed']
const muatStatus = () => api.get('/api/operations/status')
const bacaHasil = (hasil) => (STATUS_DIKENAL.includes(hasil?.data?.status) ? hasil.data.status : undefined)
const bacaPeristiwa = (event) => (STATUS_DIKENAL.includes(event.detail?.status) ? event.detail.status : undefined)

/**
 * Status keseluruhan Monitoring Operasional untuk indikator header Super Admin.
 */
export function useOperationsStatus({ enabled = true, refreshMs = OPERATIONS_STATUS_REFRESH_MS } = {}) {
    const status = useVisibilityPolledResource({
        enabled,
        refreshMs,
        initialValue: null,
        fetcher: muatStatus,
        parseResult: bacaHasil,
        eventName: OPERATIONS_STATUS_EVENT,
        parseEvent: bacaPeristiwa,
    })

    return { status }
}
