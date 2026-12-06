import { unduhBlob } from '@/lib/unduh-blob'

const TEMPLATES = {
    'surat-masuk': {
        namaBerkas: 'template-impor-surat-masuk-simsa.csv',
        header: ['No. Agenda', 'Nomor Surat', 'Tanggal Surat', 'Tanggal Diterima', 'Jenis Surat', 'Sifat Surat', 'Dari', 'Kepada', 'Perihal'],
        contoh: ['1', 'B/100/PTPP.01/XII/2026', '01/12/2026', '02/12/2026', 'Surat Dinas', 'Biasa', 'Kanwil BPN Contoh', 'Direktur Jenderal PTPP', 'Undangan Rapat Koordinasi Contoh'],
    },
    'surat-keluar': {
        namaBerkas: 'template-impor-surat-keluar-simsa.csv',
        header: ['No. Urut', 'Nomor Surat', 'Tanggal Surat', 'Jenis Naskah', 'Sifat Surat', 'Kepada', 'Perihal', 'Kode Klasifikasi'],
        contoh: ['1', 'ND-100/DJ-PTPP/XII/2026', '01/12/2026', 'Nota Dinas', 'Biasa', 'Sekretaris Direktorat Jenderal', 'Tindak Lanjut Koordinasi Contoh', 'OT.01'],
    },
    arsip: {
        namaBerkas: 'template-impor-arsip-simsa.csv',
        header: ['Nomor Berkas', 'Tanggal', 'Uraian', 'Jenis Arsip', 'No. Filing Cabinet', 'No. Laci', 'No. Folder', 'Kode Lokasi Simpan'],
        contoh: ['ARS-2026-001', '01/12/2026', 'Berkas Rapat Koordinasi Contoh', 'masuk', 'FC-01', 'L-01', 'F-01', ''],
    },
}

function escapeCsvCell(value) {
    const teks = String(value ?? '')
    return /[",;\r\n]/.test(teks) ? `"${teks.replace(/"/g, '""')}"` : teks
}

export function buatIsiTemplateCsv(type) {
    const def = TEMPLATES[type]
    if (!def) return null
    const baris = [
        def.header.map(escapeCsvCell).join(','),
        def.contoh.map(escapeCsvCell).join(','),
    ].join('\r\n')
    // UTF-8 BOM agar Excel di Windows langsung mengenali pengodean karakter.
    return `\uFEFF${baris}\r\n`
}

export function unduhTemplateCsv(type) {
    const def = TEMPLATES[type]
    const isi = buatIsiTemplateCsv(type)
    if (!def || !isi) return false
    const blob = new Blob([isi], { type: 'text/csv;charset=utf-8' })
    unduhBlob(blob, def.namaBerkas)
    return true
}
