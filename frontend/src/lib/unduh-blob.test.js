import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JEDA_LEPAS_URL_MS, lepasUrlObjekNanti, unduhBlob } from './unduh-blob'
import { unduhEkspor } from './unduh-ekspor'
import { downloadImportReport } from './import-report'

// A12: alamat objek unduhan dilepas setelah jeda, bukan langsung setelah
// click(); Safari dapat menggagalkan unduhan yang alamatnya sudah dilepas.
const mocks = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get } }))

let createObjectURL
let revokeObjectURL
let klik
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    createObjectURL = vi.fn().mockReturnValue('blob:unduhan')
    revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = createObjectURL
        static revokeObjectURL = revokeObjectURL
    })
    klik = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
        klik.push({ href: this.href, download: this.download, terpasang: document.body.contains(this) })
    })
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

const lepasSetelahJeda = () => {
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(JEDA_LEPAS_URL_MS - 1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:unduhan')
}

describe('unduhan berkas dari blob', () => {
    it('unduhBlob mengeklik tautan terpasang lalu melepas alamat setelah jeda', () => {
        unduhBlob(new Blob(['isi']), 'laporan.pdf')
        expect(klik).toEqual([{ href: 'blob:unduhan', download: 'laporan.pdf', terpasang: true }])
        expect(document.querySelector('a[download]')).toBeNull()
        lepasSetelahJeda()
    })

    it('lepasUrlObjekNanti menunda pelepasan', () => {
        lepasUrlObjekNanti('blob:unduhan')
        lepasSetelahJeda()
    })

    it('unduhEkspor melepas alamat setelah jeda', async () => {
        mocks.get.mockResolvedValue({
            headers: new Headers({ 'Content-Disposition': 'attachment; filename="rekap.xlsx"' }),
            blob: async () => new Blob(['x']),
        })
        await expect(unduhEkspor('/api/export/x', {}, 'cadangan.xlsx')).resolves.toBe('rekap.xlsx')
        expect(klik[0].download).toBe('rekap.xlsx')
        lepasSetelahJeda()
    })

    it('laporan impor melepas alamat setelah jeda', () => {
        downloadImportReport([], 'surat-masuk')
        expect(klik).toHaveLength(1)
        lepasSetelahJeda()
    })
})
