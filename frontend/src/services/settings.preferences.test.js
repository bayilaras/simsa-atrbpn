import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const apiMock = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('./api', () => ({ default: apiMock }))

import settingsService from './settings.service'
import { clearMemoryDrafts } from '@/lib/memory-drafts'

beforeEach(() => {
    apiMock.put.mockReset().mockImplementation(async (_endpoint, body) => ({ ...body, updatedAt: '2026-11-08T01:00:00.000Z' }))
})

describe('settingsService.updatePreferences', () => {
    it('sends only the editable keys when given a preferences response', async () => {
        await settingsService.updatePreferences({
            theme: 'dark', language: 'id', notificationsEnabled: false, emailNotifications: true,
            updatedAt: '2026-11-01T02:00:00.000Z', userId: 'user-1',
        })

        expect(apiMock.put).toHaveBeenCalledOnce()
        expect(apiMock.put.mock.calls[0][0]).toBe('/api/settings/preferences')
        expect(apiMock.put.mock.calls[0][1]).toStrictEqual({
            theme: 'dark', language: 'id', notificationsEnabled: false, emailNotifications: true,
        })
    })

    it('keeps a partial update partial', async () => {
        await settingsService.updatePreferences({ theme: 'system', language: undefined })

        expect(apiMock.put.mock.calls[0][1]).toStrictEqual({ theme: 'system' })
    })
})

describe('settingsService.getPreferences', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        apiMock.get.mockReset().mockResolvedValue({ theme: 'system', notificationsEnabled: true })
        clearMemoryDrafts()
    })
    afterEach(() => { vi.useRealTimers() })

    it('header dan hook notifikasi yang dipasang bersamaan berbagi satu permintaan', async () => {
        const [header, notifikasi] = await Promise.all([settingsService.getPreferences(), settingsService.getPreferences()])
        expect(header).toBe(notifikasi)
        expect(apiMock.get).toHaveBeenCalledOnce()
        expect(apiMock.get).toHaveBeenCalledWith('/api/settings/preferences')

        vi.advanceTimersByTime(10 * 1000 + 1)
        await settingsService.getPreferences()
        expect(apiMock.get).toHaveBeenCalledTimes(2)
    })

    it('menyimpan preferensi, permintaan gagal, dan sesi baru tidak memakai hasil lama', async () => {
        await settingsService.getPreferences()
        await settingsService.updatePreferences({ theme: 'dark' })
        await settingsService.getPreferences()
        expect(apiMock.get).toHaveBeenCalledTimes(2)

        clearMemoryDrafts()
        await settingsService.getPreferences()
        expect(apiMock.get).toHaveBeenCalledTimes(3)

        clearMemoryDrafts()
        apiMock.get.mockRejectedValueOnce(new Error('jaringan'))
        await expect(settingsService.getPreferences()).rejects.toThrow('jaringan')
        await settingsService.getPreferences()
        expect(apiMock.get).toHaveBeenCalledTimes(5)
    })
})
