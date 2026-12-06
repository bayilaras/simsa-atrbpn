// Permen ATR/BPN 2/2026 Lampiran II. Existing assignments are never automatically mapped.
export const KATEGORI_CONFIG = {
    'kepulauan': { label: 'Arsip Kepulauan', color: 'text-blue-600 dark:text-blue-400 border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-500/15', dotColor: 'bg-blue-600 dark:bg-blue-400' },
    'perjanjian_internasional': { label: 'Arsip Perjanjian Internasional', color: 'text-purple-600 dark:text-purple-400 border-purple-600 dark:border-purple-400 bg-purple-50 dark:bg-purple-500/15', dotColor: 'bg-purple-600 dark:bg-purple-400' },
    'masalah_strategis': { label: 'Arsip Masalah-masalah Pemerintahan yang Strategis', color: 'text-amber-600 dark:text-amber-400 border-amber-600 dark:border-amber-400 bg-amber-50 dark:bg-amber-500/15', dotColor: 'bg-amber-600 dark:bg-amber-400' },
    'kekayaan_negara': { label: 'Kekayaan negara (kategori lama, perlu ditinjau)', color: 'text-slate-600 dark:text-slate-300 border-slate-500 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-500 dark:bg-slate-400', legacy: true },
    'hak_keperdataan': { label: 'Hak keperdataan (kategori lama, perlu ditinjau)', color: 'text-slate-600 dark:text-slate-300 border-slate-500 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-500 dark:bg-slate-400', legacy: true },
    'pertanahan': { label: 'Pertanahan (kategori lama, perlu ditinjau)', color: 'text-slate-600 dark:text-slate-300 border-slate-500 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-500 dark:bg-slate-400', legacy: true },
    'batas_wilayah': { label: 'Batas wilayah (kategori lama, perlu ditinjau)', color: 'text-slate-600 dark:text-slate-300 border-slate-500 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-500 dark:bg-slate-400', legacy: true },
}

export const STATUS_PELAPORAN_CONFIG = {
    'belum_dilaporkan': { label: 'Belum dicatat', color: 'text-slate-600 dark:text-slate-300 border-slate-600 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-600 dark:bg-slate-400' },
    'dicatat': { label: 'Draf/catatan lama', color: 'text-slate-600 dark:text-slate-300 border-slate-600 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-600 dark:bg-slate-400' },
    'dikirim': { label: 'Bukti pengiriman tercatat', color: 'text-amber-600 dark:text-amber-400 border-amber-600 dark:border-amber-400 bg-amber-50 dark:bg-amber-500/15', dotColor: 'bg-amber-600 dark:bg-amber-400' },
    'diterima': { label: 'Bukti penerimaan tercatat', color: 'text-blue-600 dark:text-blue-400 border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-500/15', dotColor: 'bg-blue-600 dark:bg-blue-400' },
    'bukti_diverifikasi': { label: 'Bukti diverifikasi internal', color: 'text-emerald-600 dark:text-emerald-400 border-emerald-600 dark:border-emerald-400 bg-emerald-50 dark:bg-emerald-500/15', dotColor: 'bg-emerald-600 dark:bg-emerald-400' },
}

export const STATUS_KEPATUHAN_CONFIG = {
    'terlambat': { label: 'Terlambat', color: 'text-red-600 dark:text-red-400 border-red-600 dark:border-red-400 bg-red-50 dark:bg-red-500/15', dotColor: 'bg-red-600 dark:bg-red-400' },
    'belum_dinilai': { label: 'Belum Dinilai', color: 'text-slate-600 dark:text-slate-300 border-slate-600 dark:border-slate-400 bg-slate-50 dark:bg-slate-500/15', dotColor: 'bg-slate-600 dark:bg-slate-400' }
}
