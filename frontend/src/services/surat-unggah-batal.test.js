import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Unggah berkas surat dapat dibatalkan: sinyal pembatal diteruskan ke unggahan,
// dan surat tidak dikirim ke server bila pembatalan datang tepat saat unggahan
// selesai.

const mocks = vi.hoisted(() => ({ upload: vi.fn(), post: vi.fn(), put: vi.fn(), get: vi.fn() }))
vi.mock('./blob-upload.service', () => ({ uploadFileToBlob: mocks.upload }))
vi.mock('./api', () => {
    const api = { post: mocks.post, put: mocks.put, get: mocks.get }
    return { api, default: api }
})

import { suratMasukService } from './surat-masuk.service'
import { suratKeluarService } from './surat-keluar.service'

const berkas = { name: 'surat.pdf', type: 'application/pdf', size: 10 }

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.upload.mockResolvedValue({ url: 'https://blob.example.test/surat.pdf' })
    mocks.post.mockResolvedValue({ data: { id: 'baru' } })
    mocks.put.mockResolvedValue({ data: { id: 'lama' } })
})
afterEach(() => vi.restoreAllMocks())

describe.each([
    ['surat masuk', suratMasukService, 'surat-masuk'],
    ['surat keluar', suratKeluarService, 'surat-keluar'],
])('unggah berkas %s', (_nama, service, folder) => {
    it.each([
        ['create', (opsi) => service.create({ perihal: 'p' }, berkas, opsi), () => mocks.post],
        ['update', (opsi) => service.update('id-1', { perihal: 'p' }, berkas, opsi), () => mocks.put],
    ])('%s meneruskan sinyal pembatal dan memberi tahu saat unggahan selesai', async (_aksi, jalankan, kirim) => {
        const pembatal = new AbortController()
        const onUnggahSelesai = vi.fn()
        const onProgress = vi.fn()

        await jalankan({ onProgress, signal: pembatal.signal, onUnggahSelesai })

        expect(mocks.upload).toHaveBeenCalledWith(berkas, { folder, onProgress, signal: pembatal.signal })
        expect(onUnggahSelesai).toHaveBeenCalledOnce()
        expect(kirim()).toHaveBeenCalledOnce()
        expect(kirim().mock.calls[0][1]).toMatchObject({ filePath: 'https://blob.example.test/surat.pdf', fileOriginalName: 'surat.pdf' })
    })

    it.each([
        ['create', (opsi) => service.create({ perihal: 'p' }, berkas, opsi)],
        ['update', (opsi) => service.update('id-1', { perihal: 'p' }, berkas, opsi)],
    ])('%s tidak menyimpan surat bila dibatalkan tepat saat unggahan selesai', async (_aksi, jalankan) => {
        const pembatal = new AbortController()
        const onUnggahSelesai = vi.fn()
        mocks.upload.mockImplementation(async () => {
            pembatal.abort()
            return { url: 'https://blob.example.test/surat.pdf' }
        })

        await expect(jalankan({ signal: pembatal.signal, onUnggahSelesai })).rejects.toMatchObject({ name: 'AbortError' })

        expect(onUnggahSelesai).not.toHaveBeenCalled()
        expect(mocks.post).not.toHaveBeenCalled()
        expect(mocks.put).not.toHaveBeenCalled()
    })

    it('tanpa opsi tetap berjalan seperti sebelumnya', async () => {
        await service.create({ perihal: 'p' }, berkas)
        expect(mocks.upload).toHaveBeenCalledWith(berkas, { folder, onProgress: undefined, signal: undefined })
        expect(mocks.post).toHaveBeenCalledOnce()
    })
})
