import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePaginatedResource } from './use-paginated-resource'

const response = (id, total) => ({ data: [{ id }], pagination: { total } })

describe('paginated resource request lifetime', () => {
    it('resets the page and rejects old responses when the query changes', async () => {
        let resolveOld
        const loader = vi.fn().mockResolvedValueOnce(response('a-first', 50))
            .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
            .mockResolvedValue(response('b-first', 1))
        const { result, rerender } = renderHook(({ queryKey }) => usePaginatedResource(loader, { queryKey }), {
            initialProps: { queryKey: 'unit-a' },
        })
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('a-first'))
        act(() => result.current.setPage(2))
        await waitFor(() => expect(loader).toHaveBeenCalledTimes(2))
        rerender({ queryKey: 'unit-b' })
        expect(result.current.rows).toEqual([])
        expect(result.current.page).toBe(1)
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('b-first'))
        await act(async () => resolveOld(response('a-late', 50)))
        expect(result.current.rows[0]?.id).toBe('b-first')
        // Returning to an earlier filter must start a fresh first page too.
        loader.mockResolvedValueOnce(response('a-new', 50))
        rerender({ queryKey: 'unit-a' })
        expect(result.current.rows).toEqual([])
        expect(result.current.page).toBe(1)
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('a-new'))
        expect(loader).toHaveBeenLastCalledWith({ page: 1, limit: 20 })
    })

    it('reloads the last valid page after a mutation removes the final page', async () => {
        const loader = vi.fn().mockResolvedValueOnce(response('first', 21))
            .mockResolvedValueOnce(response('last', 21))
            .mockResolvedValueOnce({ data: [], pagination: { total: 20 } })
            .mockResolvedValue(response('remaining', 20))
        const { result } = renderHook(() => usePaginatedResource(loader))
        await waitFor(() => expect(result.current.loading).toBe(false))
        act(() => result.current.setPage(2))
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('last'))
        act(() => result.current.reload())
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('remaining'))
        expect(result.current.page).toBe(1)
        expect(loader).toHaveBeenLastCalledWith({ page: 1, limit: 20 })
    })

    it('reload keeps the current rows visible until the new answer arrives', async () => {
        let resolveReload
        const loader = vi.fn().mockResolvedValueOnce(response('before', 1))
            .mockImplementationOnce(() => new Promise(resolve => { resolveReload = resolve }))
        const { result } = renderHook(() => usePaginatedResource(loader))
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('before'))
        act(() => result.current.reload())
        await waitFor(() => expect(loader).toHaveBeenCalledTimes(2))
        expect(result.current).toMatchObject({ rows: [{ id: 'before' }], loading: false, refreshing: true, total: 1 })
        await act(async () => resolveReload(response('after', 1)))
        expect(result.current).toMatchObject({ rows: [{ id: 'after' }], loading: false, refreshing: false })
    })

    it('passes AbortSignal to 2-argument loaders and aborts in-flight requests on query change', async () => {
        const signals = []
        const loader = (params, options) => {
            signals.push(options?.signal)
            return new Promise(resolve => {
                if (params.page === 1 && signals.length === 2) resolve(response('next-query', 1))
            })
        }
        const { result, rerender, unmount } = renderHook(
            ({ queryKey }) => usePaginatedResource(loader, { queryKey }),
            { initialProps: { queryKey: 'q1' } },
        )
        await waitFor(() => expect(signals).toHaveLength(1))
        expect(signals[0]).toBeInstanceOf(AbortSignal)
        expect(signals[0].aborted).toBe(false)

        rerender({ queryKey: 'q2' })
        expect(signals[0].aborted).toBe(true)
        await waitFor(() => expect(result.current.rows[0]?.id).toBe('next-query'))
        expect(signals[1].aborted).toBe(false)

        unmount()
        expect(signals[1].aborted).toBe(true)
    })
})
