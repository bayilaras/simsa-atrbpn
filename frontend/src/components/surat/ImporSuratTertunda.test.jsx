import process from 'node:process'
import { readFileSync } from 'node:fs'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ImportFileDialog, ImportFromGDrive } from './ImporSuratTertunda'

vi.mock('@/components/ImportFileDialog', () => ({ default: ({ type }) => <button type="button">Impor berkas {type}</button> }))
vi.mock('@/components/ImportFromGDrive', () => ({ default: ({ type }) => <button type="button">Impor Sheets {type}</button> }))

afterEach(cleanup)

describe('dialog impor di daftar surat', () => {
    it('daftar surat tidak mengimpor dialog impor secara statis', () => {
        for (const halaman of ['SuratMasuk', 'SuratKeluar']) {
            const sumber = readFileSync(`${process.cwd()}/src/pages/${halaman}.jsx`, 'utf8')
            expect(sumber, halaman).not.toMatch(/from ['"]@\/components\/Import(?:FileDialog|FromGDrive)['"]/)
            expect(sumber, halaman).toContain("from '@/components/surat/ImporSuratTertunda'")
        }
    })

    it('tombol impor muncul setelah berkasnya dimuat, dengan properti yang sama', async () => {
        render(<><ImportFromGDrive type="surat-masuk" /><ImportFileDialog type="surat-masuk" /></>)
        expect(await screen.findByRole('button', { name: 'Impor Sheets surat-masuk' })).toBeInTheDocument()
        expect(await screen.findByRole('button', { name: 'Impor berkas surat-masuk' })).toBeInTheDocument()
    })
})
