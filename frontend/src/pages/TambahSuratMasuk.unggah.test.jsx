import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import TambahSuratMasuk from './TambahSuratMasuk'
import { clearOfflineStorage } from '@/lib/offline-storage'
import { PESAN_UNGGAH_DIBATALKAN } from '@/lib/periksa-isian-surat'

// Isian diperiksa sebelum berkas diunggah, unggahan dapat dibatalkan, dan
// berkas yang ditolak dapat dipilih ulang.

const mocks = vi.hoisted(() => ({
    masuk: { create: vi.fn(), getNextNumber: vi.fn(), getById: vi.fn(), update: vi.fn() },
    dist: { getDistributableUnits: vi.fn(), getOpsi: vi.fn() },
    lacak: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-tu', role: 'admin_unit', unitKerjaId: 'sesditjen' } }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { fileUploads: true } }) }))
vi.mock('@/services/surat-masuk.service', () => ({ suratMasukService: mocks.masuk }))
vi.mock('@/services/distribution.service', () => ({ default: mocks.dist, distributionService: mocks.dist }))
vi.mock('@/services/rangkaian.service', () => ({ rangkaianService: { lacak: mocks.lacak }, default: { lacak: mocks.lacak } }))
vi.mock('@/components/ui/searchable-select', () => ({
    SearchableSelect: ({ id, ariaLabel, value, onValueChange, options, ...rest }) => (
        <select id={id} aria-label={ariaLabel} aria-invalid={rest['aria-invalid']} aria-describedby={rest['aria-describedby']}
            value={value} onChange={event => onValueChange(event.target.value)}>
            <option value="">Pilih</option>
            {options.map(option => {
                const item = typeof option === 'string' ? { value: option, label: option } : option
                return <option key={item.value} value={item.value}>{item.label}</option>
            })}
        </select>
    ),
}))

let router

beforeEach(async () => {
    vi.clearAllMocks()
    await clearOfflineStorage()
    window.sessionStorage.clear()
    Element.prototype.scrollIntoView = vi.fn()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    mocks.masuk.getNextNumber.mockResolvedValue({ nomorSurat: '001/SM/2026' })
    mocks.dist.getDistributableUnits.mockResolvedValue([])
    mocks.dist.getOpsi.mockResolvedValue({ instruksi: [], jalurAksesTerkendali: false })
    mocks.lacak.mockResolvedValue({ kelompok: [] })
})
afterEach(() => { cleanup(); router?.dispose(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function tampil() {
    router = createMemoryRouter([
        { path: '/surat/masuk/tambah', element: <TambahSuratMasuk /> },
        { path: '/surat/masuk', element: <h1>Daftar</h1> },
    ], { initialEntries: ['/surat/masuk/tambah'] })
    return render(<RouterProvider router={router} />)
}

function isi({ perihal = 'Permohonan data', dari = 'Pemda Sintetis', kepada = 'Direktur Jenderal' } = {}) {
    fireEvent.change(screen.getByRole('combobox', { name: 'Jenis surat' }), { target: { value: 'Nota Dinas' } })
    fireEvent.change(screen.getByLabelText(/Tanggal Surat/), { target: { value: '2026-09-23' } })
    fireEvent.change(screen.getByLabelText(/^Perihal/), { target: { value: perihal } })
    fireEvent.change(screen.getByLabelText(/^Dari \(Pengirim\)/), { target: { value: dari } })
    fireEvent.change(screen.getByLabelText(/^Kepada \(Penerima\)/), { target: { value: kepada } })
}

const inputBerkas = (view) => view.container.querySelector('input[type="file"]')
const pdf = () => new File(['%PDF-1.4 uji'], 'surat.pdf', { type: 'application/pdf' })

describe('isian diperiksa sebelum berkas diunggah', () => {
    it.each([
        ['perihal', { perihal: '   ' }, 'Perihal wajib diisi'],
        ['dari', { dari: ' \t ' }, 'Pengirim (Dari) wajib diisi'],
        ['kepada', { kepada: '  ' }, 'Penerima (Kepada) wajib diisi'],
    ])('isian %s yang hanya spasi ditolak tanpa mengunggah', async (_isian, nilai, pesan) => {
        const view = tampil()
        isi(nilai)
        fireEvent.change(inputBerkas(view), { target: { files: [pdf()] } })
        fireEvent.submit(view.container.querySelector('form'))

        expect(await screen.findByRole('alert')).toHaveTextContent(pesan)
        expect(screen.queryByRole('button', { name: 'Simpan tanpa disposisi' })).toBeNull()
        expect(mocks.masuk.create).not.toHaveBeenCalled()
    })

    it('isian yang melebihi batas server ditolak tanpa mengunggah, dengan panjangnya saat ini', async () => {
        const view = tampil()
        isi({ dari: 'd'.repeat(256) })
        fireEvent.change(inputBerkas(view), { target: { files: [pdf()] } })
        fireEvent.submit(view.container.querySelector('form'))

        expect(await screen.findByRole('alert')).toHaveTextContent('Pengirim (Dari) maksimal 255 karakter; saat ini 256 karakter.')
        expect(screen.getByLabelText(/^Dari \(Pengirim\)/)).toHaveAttribute('aria-invalid', 'true')
        expect(mocks.masuk.create).not.toHaveBeenCalled()
    })
})

describe('unggahan berkas dapat dibatalkan', () => {
    async function mulaiUnggah(view) {
        isi()
        fireEvent.change(inputBerkas(view), { target: { files: [pdf()] } })
        fireEvent.submit(view.container.querySelector('form'))
        fireEvent.click(await screen.findByRole('button', { name: 'Simpan tanpa disposisi' }))
        await waitFor(() => expect(mocks.masuk.create).toHaveBeenCalledOnce())
        return mocks.masuk.create.mock.calls[0][2]
    }

    it('Batalkan unggah menghentikan unggahan dan membuka kembali formulir', async () => {
        mocks.masuk.create.mockImplementation((_data, _file, opsi) => new Promise((_selesai, tolak) => {
            opsi.signal.addEventListener('abort', () => tolak(new DOMException('Upload dibatalkan.', 'AbortError')))
        }))
        const view = tampil()
        const opsi = await mulaiUnggah(view)
        expect(opsi.signal.aborted).toBe(false)
        expect(screen.queryByRole('button', { name: 'Batal' })).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Batalkan unggah' }))

        expect(await screen.findByRole('alert')).toHaveTextContent(PESAN_UNGGAH_DIBATALKAN)
        expect(opsi.signal.aborted).toBe(true)
        expect(screen.queryByRole('button', { name: 'Batalkan unggah' })).toBeNull()
        expect(screen.getByRole('button', { name: 'Batal' })).toBeEnabled()
        expect(screen.getByRole('button', { name: 'Simpan' })).toBeEnabled()
        expect(screen.getByLabelText(/^Perihal/)).toHaveValue('Permohonan data')
        expect(screen.getByLabelText(/^Perihal/)).toBeEnabled()
    })

    it('setelah berkas selesai diunggah, penyimpanan tidak lagi dapat dibatalkan', async () => {
        mocks.masuk.create.mockImplementation(() => new Promise(() => {}))
        const view = tampil()
        const opsi = await mulaiUnggah(view)
        expect(screen.getByRole('button', { name: 'Batalkan unggah' })).toBeEnabled()

        act(() => { opsi.onUnggahSelesai() })

        await waitFor(() => expect(screen.queryByRole('button', { name: 'Batalkan unggah' })).toBeNull())
        expect(screen.getByRole('button', { name: 'Batal' })).toBeDisabled()
    })

    it('meninggalkan halaman saat berkas masih diunggah menghentikan unggahan', async () => {
        mocks.masuk.create.mockImplementation(() => new Promise(() => {}))
        const view = tampil()
        const opsi = await mulaiUnggah(view)

        view.unmount()

        expect(opsi.signal.aborted).toBe(true)
    })

    it('tanpa berkas tidak ada yang dapat dibatalkan', async () => {
        mocks.masuk.create.mockImplementation(() => new Promise(() => {}))
        const view = tampil()
        isi()
        fireEvent.submit(view.container.querySelector('form'))
        fireEvent.click(await screen.findByRole('button', { name: 'Simpan tanpa disposisi' }))
        await waitFor(() => expect(mocks.masuk.create).toHaveBeenCalledOnce())

        expect(mocks.masuk.create.mock.calls[0]).toHaveLength(2)
        expect(screen.queryByRole('button', { name: 'Batalkan unggah' })).toBeNull()
    })
})

describe('berkas yang ditolak', () => {
    it('mengosongkan input agar berkas bernama sama dapat dipilih lagi', async () => {
        const view = tampil()
        const input = inputBerkas(view)
        const setel = vi.fn()
        Object.defineProperty(input, 'value', { configurable: true, get: () => 'C:\\fakepath\\surat.exe', set: setel })

        fireEvent.change(input, { target: { files: [new File(['x'], 'surat.exe', { type: 'application/pdf' })] } })

        expect(await screen.findByRole('alert')).toBeInTheDocument()
        expect(setel).toHaveBeenCalledWith('')
    })
})
