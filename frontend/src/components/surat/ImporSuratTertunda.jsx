import { lazy, Suspense } from 'react'
import { muatHalaman } from '@/lib/muat-halaman'

// Dialog impor (Google Sheets, CSV/XLSX) beserta pustakanya ±96 kB dan hanya
// dipakai administrator. Berkasnya diunduh setelah daftar surat tampil, bukan
// bersama berkas halaman daftar.
const ImportFromGDriveTertunda = lazy(muatHalaman(() => import('@/components/ImportFromGDrive')))
const ImportFileDialogTertunda = lazy(muatHalaman(() => import('@/components/ImportFileDialog')))

export function ImportFromGDrive(props) {
    return <Suspense fallback={null}><ImportFromGDriveTertunda {...props} /></Suspense>
}

export function ImportFileDialog(props) {
    return <Suspense fallback={null}><ImportFileDialogTertunda {...props} /></Suspense>
}
