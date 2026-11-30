// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'

const frontendRoot = process.cwd()
const baca = (...bagian) => readFileSync(path.join(frontendRoot, ...bagian))

// Lebar dan tinggi dari header IHDR berkas PNG.
function ukuranPng(buffer) {
    expect(buffer.subarray(1, 4).toString('latin1')).toBe('PNG')
    return { lebar: buffer.readUInt32BE(16), tinggi: buffer.readUInt32BE(20) }
}

describe('ikon aplikasi dan logo', () => {
    it('manifest memuat ikon PNG 192 dan 512 yang ukurannya sesuai, tanpa kunci orientasi', () => {
        const manifest = JSON.parse(baca('public', 'manifest.json').toString('utf8'))
        expect(manifest).not.toHaveProperty('orientation')
        for (const ukuran of [192, 512]) {
            const ikon = manifest.icons.find((item) => item.sizes === `${ukuran}x${ukuran}`)
            expect(ikon).toMatchObject({ type: 'image/png' })
            expect(ukuranPng(baca('public', ikon.src))).toEqual({ lebar: ukuran, tinggi: ukuran })
        }
    })

    it('index.html menautkan apple-touch-icon PNG 180 px dan favicon kecil', () => {
        const html = baca('index.html').toString('utf8')
        const appleTouch = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(html)?.[1]
        expect(appleTouch).toBeTruthy()
        expect(ukuranPng(baca('public', appleTouch))).toEqual({ lebar: 180, tinggi: 180 })
        expect(html).toContain('<link rel="icon" type="image/png" href="/logo-simsa-96.png" />')
    })

    it('logo yang tampil 32-44 px memakai berkas 96x96, bukan logo 220 px', () => {
        expect(ukuranPng(baca('public', 'logo-simsa-96.png'))).toEqual({ lebar: 96, tinggi: 96 })
        expect(baca('public', 'logo-simsa-96.png').length).toBeLessThan(20_000)
        for (const berkas of ['src/App.jsx', 'src/pages/Login.jsx', 'src/components/app-sidebar.jsx']) {
            const isi = baca(berkas).toString('utf8')
            expect(isi, berkas).not.toContain('/logo-simsa.png')
            expect(isi, berkas).toContain('/logo-simsa-96.png')
        }
    })
})
