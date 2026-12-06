import { useCallback, useEffect, useMemo, useState } from 'react'

/** A page belongs to its query, so late responses cannot replace a new filter. */
export function usePaginatedResource(fetchPage, { queryKey = '', enabled = true, pageSize = 20 } = {}) {
    const scope = useMemo(() => ({ queryKey, enabled, fetchPage, pageSize }), [queryKey, enabled, fetchPage, pageSize])
    const [position, setPosition] = useState({ scope, page: 1 })
    const [revision, setRevision] = useState(0)
    const [snapshot, setSnapshot] = useState(null)
    const page = position.scope === scope ? position.page : 1

    useEffect(() => {
        if (!enabled) return
        let active = true
        const controller = new AbortController()
        const params = { page, limit: pageSize }
        Promise.resolve()
            .then(() => (fetchPage.length >= 2 ? fetchPage(params, { signal: controller.signal }) : fetchPage(params)))
            .then(response => {
                if (!active) return
                const rows = Array.isArray(response?.data) ? response.data : []
                const total = Number.isSafeInteger(response?.pagination?.total) ? response.pagination.total : rows.length
                const totalPages = Math.max(1, Math.ceil(total / pageSize))
                // A decision may remove the last item on the current page.
                if (page > totalPages) {
                    setPosition({ scope, page: totalPages })
                    return
                }
                setSnapshot({ scope, page, revision, rows, total, totalPages, response, error: null })
            })
            .catch(error => {
                if (!active || controller.signal.aborted) return
                setSnapshot({ scope, page, revision, rows: [], total: 0, totalPages: 1, error })
            })
        return () => {
            active = false
            controller.abort()
        }
    }, [enabled, fetchPage, page, pageSize, scope, revision])

    const current = enabled && snapshot?.scope === scope && snapshot.page === page && snapshot.revision === revision
    // reload() keeps the same page of the same query on screen until its new
    // answer arrives (refreshing), instead of falling back to the skeleton.
    // A new query or page still starts empty: its old rows would be wrong.
    const refreshing = enabled && !current && snapshot?.scope === scope && snapshot.page === page && !snapshot.error
    const shown = current || refreshing
    const setPage = useCallback(next => setPosition({ scope, page: Math.max(1, next) }), [scope])
    const reload = useCallback(() => setRevision(value => value + 1), [])
    return {
        rows: shown ? snapshot.rows : [],
        response: shown ? snapshot.response : null,
        error: current ? snapshot.error : null,
        loading: enabled && !shown,
        refreshing,
        page,
        total: shown ? snapshot.total : 0,
        totalPages: shown ? snapshot.totalPages : 1,
        setPage,
        reload,
    }
}
