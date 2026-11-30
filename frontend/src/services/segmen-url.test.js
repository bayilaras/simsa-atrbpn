// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('./api', () => ({ default: apiMock }))

import arsipService from './arsip.service'
import auditLogService from './audit-log.service'
import distributionService from './distribution.service'

// :id dari alamat halaman didekode router (%2F menjadi /). Tanpa pengodean,
// tautan rekayasa dapat mengarahkan permintaan ke endpoint API lain.
const ID_REKAYASA = '../users/x?y=1#z'
const TERKODE = encodeURIComponent(ID_REKAYASA)

beforeEach(() => {
    for (const fn of Object.values(apiMock)) fn.mockReset().mockResolvedValue({ success: true, data: {} })
})

describe('segmen alamat API dari service', () => {
    it('id dikodekan sebagai satu segmen', async () => {
        await arsipService.getById(ID_REKAYASA)
        expect(apiMock.get).toHaveBeenLastCalledWith(`/api/arsip/${TERKODE}`)
        await auditLogService.getEntityHistory('surat_masuk', ID_REKAYASA)
        expect(apiMock.get).toHaveBeenLastCalledWith(`/api/audit-log/surat_masuk/${TERKODE}`)
        await distributionService.getById(ID_REKAYASA)
        expect(apiMock.get.mock.calls.at(-1)[0]).toBe(`/api/distributions/${TERKODE}`)
    })

    it('tidak ada alamat API di src/services yang menyisipkan nilai mentah sebagai segmen', () => {
        const folder = path.join(process.cwd(), 'src/services')
        const temuan = []
        for (const berkas of readdirSync(folder)) {
            if (!berkas.endsWith('.js') || berkas.includes('.test.') || berkas === 'blob-upload.service.js') continue
            readFileSync(path.join(folder, berkas), 'utf8').split('\n').forEach((baris, i) => {
                if (!/`(?:\/api\/|\$\{(?:BASE_URL|API_BASE|BASE|BULK_UPLOAD_URL)\}\/)/.test(baris)) return
                if (/\/\$\{(?!encodeURIComponent\()/.test(baris)) temuan.push(`${berkas}:${i + 1}`)
            })
        }
        expect(temuan).toEqual([])
    })
})
