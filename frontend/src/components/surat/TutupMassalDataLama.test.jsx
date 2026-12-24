import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TutupMassalDataLama from './TutupMassalDataLama'

const mocks = vi.hoisted(() => ({ ringkasan: vi.fn(), tutup: vi.fn() }))
vi.mock('@/services/rangkaian.service', () => ({
    rangkaianService: { getRingkasanDataLama: mocks.ringkasan, tutupMassalDataLama: mocks.tutup },
}))
vi.mock('@/components/KlasifikasiPicker', () => ({
    KlasifikasiPicker: ({ onChange }) => <button type="button" onClick={() => onChange('KU.01', { id: 3 })}>Pilih KU.01</button>,
}))

describe('TutupMassalDataLama', () => {
    beforeEach(() => vi.clearAllMocks())
    afterEach(cleanup)

    // FE-M2: respons di-flush dengan act sebelum menilai, agar test gagal bila panel tetap tampil;
    // cabang .catch (layanan belum tersedia / flag server mati → galat) ikut dijalankan.
    it('kontrol positif: tampil bila server mengizinkan (dapatMenutup true)', async () => {
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: true, perTahun: [] })
        render(<TutupMassalDataLama />)
        expect(await screen.findByRole('heading', { name: 'Tutup massal data lama' })).toBeInTheDocument()
    })

    it('tersembunyi bila server menjawab dapatMenutup false (bukan pengawas atau flag server mati)', async () => {
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: false, perTahun: [] })
        const { container } = render(<TutupMassalDataLama />)
        await waitFor(() => expect(mocks.ringkasan).toHaveBeenCalled())
        await act(async () => {})
        expect(container).toBeEmptyDOMElement()
    })

    it('tersembunyi bila layanan ringkasan gagal (cabang .catch)', async () => {
        mocks.ringkasan.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }))
        const { container } = render(<TutupMassalDataLama />)
        await waitFor(() => expect(mocks.ringkasan).toHaveBeenCalled())
        await act(async () => {})
        expect(container).toBeEmptyDOMElement()
        expect(screen.queryByRole('heading', { name: 'Tutup massal data lama' })).not.toBeInTheDocument()
    })

    it('pratinjau lalu penerapan mengirim expectedCount dari pratinjau', async () => {
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: true, perTahun: [{ tahun: 2022, jumlah: 5 }, { tahun: 2023, jumlah: 2 }] })
        mocks.tutup
            .mockResolvedValueOnce({ jumlah: 4, tanpaKlasifikasi: 1, contoh: ['RS-2022-000001'], contohTanpaKlasifikasi: ['RS-2022-000009'], terpotong: false, diterapkan: 0 })
            .mockResolvedValueOnce({ jumlah: 4, tanpaKlasifikasi: 1, contoh: [], contohTanpaKlasifikasi: [], terpotong: false, diterapkan: 4 })
        render(<TutupMassalDataLama />)
        fireEvent.change(await screen.findByLabelText('Tahun'), { target: { value: '2022' } })
        fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))
        expect(await screen.findByText(/4 alur surat siap diberkaskan/)).toBeInTheDocument()
        const terapkan = screen.getByRole('button', { name: 'Tutup massal 4 rangkaian' })
        expect(terapkan).toBeDisabled()
        fireEvent.click(screen.getByLabelText(/Saya memahami/))
        fireEvent.click(terapkan)
        await waitFor(() => expect(mocks.tutup).toHaveBeenLastCalledWith({ tahun: 2022, dryRun: false, konfirmasi: true, expectedCount: 4 }))
        expect(await screen.findByText('4 alur surat diberkaskan.')).toBeInTheDocument()
    })

    it('memanggil onSelesai setelah penerapan agar daftar dimuat ulang', async () => {
        const onSelesai = vi.fn()
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: true, perTahun: [{ tahun: 2022, jumlah: 1 }] })
        mocks.tutup
            .mockResolvedValueOnce({ jumlah: 1, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: false, diterapkan: 0 })
            .mockResolvedValueOnce({ jumlah: 1, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: false, diterapkan: 1 })
        render(<TutupMassalDataLama onSelesai={onSelesai} />)
        fireEvent.click(await screen.findByRole('button', { name: 'Pratinjau' }))
        fireEvent.click(await screen.findByLabelText(/Saya memahami/))
        fireEvent.click(screen.getByRole('button', { name: 'Tutup massal 1 rangkaian' }))
        await waitFor(() => expect(onSelesai).toHaveBeenCalledTimes(1))
    })

    it('mengubah filter membatalkan pratinjau', async () => {
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: true, perTahun: [{ tahun: 2022, jumlah: 5 }] })
        mocks.tutup.mockResolvedValue({ jumlah: 5, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: false, diterapkan: 0 })
        render(<TutupMassalDataLama />)
        fireEvent.click(await screen.findByRole('button', { name: 'Pratinjau' }))
        await screen.findByText(/5 alur surat siap diberkaskan/)
        fireEvent.click(screen.getByRole('button', { name: 'Pilih KU.01' }))
        expect(screen.queryByRole('button', { name: /Tutup massal 5/ })).not.toBeInTheDocument()
    })

    it('pratinjau kedua terlihat setelah penerapan pertama (F1)', async () => {
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: true, perTahun: [{ tahun: 2022, jumlah: 5 }] })
        mocks.tutup
            // Backend membatasi jumlah ≤ 500 per panggilan; sisanya ditandai terpotong.
            .mockResolvedValueOnce({ jumlah: 500, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: true, diterapkan: 0 })
            .mockResolvedValueOnce({ jumlah: 500, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: true, diterapkan: 500 })
            .mockResolvedValueOnce({ jumlah: 100, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: false, diterapkan: 0 })
        render(<TutupMassalDataLama />)
        fireEvent.click(await screen.findByRole('button', { name: 'Pratinjau' }))
        await screen.findByText(/500 alur surat siap diberkaskan/)
        fireEvent.click(screen.getByLabelText(/Saya memahami/))
        fireEvent.click(screen.getByRole('button', { name: 'Tutup massal 500 rangkaian' }))
        expect(await screen.findByText('500 alur surat diberkaskan.')).toBeInTheDocument()

        // Klik Pratinjau lagi setelah penerapan: pratinjau baru harus tampil, bukan hasil lama yang tersembunyi.
        fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))
        expect(await screen.findByText(/100 alur surat siap diberkaskan/)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Tutup massal 100 rangkaian' })).toBeInTheDocument()
        expect(screen.queryByText('500 alur surat diberkaskan.')).not.toBeInTheDocument()
    })

    it('mengabaikan respons pratinjau usang dan mengunci filter saat sibuk (F2)', async () => {
        mocks.ringkasan.mockResolvedValue({ dapatMenutup: true, perTahun: [{ tahun: 2022, jumlah: 5 }, { tahun: 2023, jumlah: 2 }] })
        let resolveDryRun
        mocks.tutup.mockImplementationOnce(() => new Promise(resolve => { resolveDryRun = resolve }))
        render(<TutupMassalDataLama />)

        const tahunSelect = await screen.findByLabelText('Tahun')
        fireEvent.change(tahunSelect, { target: { value: '2022' } })
        fireEvent.click(screen.getByRole('button', { name: 'Pratinjau' }))

        // Selagi permintaan untuk filter tahun=2022 masih tertunda, filter dan tombol harus terkunci.
        expect(tahunSelect).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Pratinjau' })).toBeDisabled()

        // Simulasikan filter berubah sebelum respons lama tiba (mis. lewat kontrol yang seharusnya terkunci).
        fireEvent.change(tahunSelect, { target: { value: '2023' } })

        resolveDryRun({ jumlah: 5, tanpaKlasifikasi: 0, contoh: [], contohTanpaKlasifikasi: [], terpotong: false, diterapkan: 0 })
        await waitFor(() => expect(tahunSelect).not.toBeDisabled())

        // Respons usang (untuk tahun=2022) tidak boleh mengisi pratinjau setelah filter berganti ke 2023.
        expect(screen.queryByText(/alur surat siap diberkaskan/)).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Tutup massal/ })).not.toBeInTheDocument()
        expect(mocks.tutup).toHaveBeenCalledTimes(1)
        expect(mocks.tutup).toHaveBeenCalledWith({ tahun: 2022, dryRun: true })
    })
})
