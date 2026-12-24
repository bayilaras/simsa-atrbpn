import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ResourcePagination } from '@/components/ResourcePagination'
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { TableSkeleton } from '@/components/skeletons'
import { usePaginatedResource } from '@/hooks/use-paginated-resource'
import rangkaianService from '@/services/rangkaian.service'
import TutupMassalDataLama from '@/components/surat/TutupMassalDataLama'
import { LABEL_STATUS_RANGKAIAN } from '@/lib/lacak-labels'
import { lacakHref } from '@/lib/lacak-link'

const OPSI_ASAL = [['', 'Semua (tanpa data lama)'], ['surat_masuk', 'Surat masuk'], ['inisiatif', 'Inisiatif'], ['data_lama', 'Data lama']]
const OPSI_STATUS = [['', 'Semua status'], ['aktif', 'Aktif'], ['selesai', 'Selesai'], ['diberkaskan', 'Diberkaskan']]
const KELAS_SELECT = 'h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]'

const tanggal = value => (value ? new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')

export function BerkasRangkaianTab() {
    const [filter, setFilter] = useState({ unitPengolahId: '', status: '', asal: '' })
    const [unitOpsi, setUnitOpsi] = useState([])

    useEffect(() => {
        let aktif = true
        rangkaianService.unitKerjaOpsi()
            .then(rows => { if (aktif) setUnitOpsi(rows) })
            .catch(() => { if (aktif) setUnitOpsi([]) })
        return () => { aktif = false }
    }, [])

    const fetchPage = useCallback(({ page, limit }) => rangkaianService.list({
        unitPengolahId: filter.unitPengolahId || undefined,
        status: filter.status || undefined,
        asal: filter.asal || undefined,
        page,
        limit,
    }), [filter])
    const resource = usePaginatedResource(fetchPage, { queryKey: JSON.stringify(filter), pageSize: 20 })
    const ubah = kunci => event => setFilter(previous => ({ ...previous, [kunci]: event.target.value }))

    return (
        <section aria-label="Berkas Alur Surat" className="space-y-4">
            <p className="text-sm text-muted-foreground">
                Alur lama yang sudah ditutup tetapi belum mempunyai berkas arsip dapat dilengkapi dari{' '}
                <Link to="/surat/lacak?tab=perlu-dilengkapi&kategori=berkas_tanpa_arsip&dataLama=1" className="font-medium underline underline-offset-2">daftar Berkas lama tanpa arsip</Link>.
            </p>
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                    <label htmlFor="berkas-unit" className="text-sm font-medium">Unit pengolah</label>
                    <select id="berkas-unit" data-slot="select-trigger" className={KELAS_SELECT} value={filter.unitPengolahId} onChange={ubah('unitPengolahId')}>
                        <option value="">Semua unit</option>
                        {unitOpsi.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
                    </select>
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor="berkas-status" className="text-sm font-medium">Status</label>
                    <select id="berkas-status" data-slot="select-trigger" className={KELAS_SELECT} value={filter.status} onChange={ubah('status')}>
                        {OPSI_STATUS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor="berkas-asal" className="text-sm font-medium">Asal</label>
                    <select id="berkas-asal" data-slot="select-trigger" className={KELAS_SELECT} value={filter.asal} onChange={ubah('asal')}>
                        {OPSI_ASAL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </div>
            </div>

            {filter.asal === 'data_lama' && <TutupMassalDataLama onSelesai={resource.reload} />}

            <div className="rounded-md border">
                {resource.loading ? (
                    <TableSkeleton columns={7} rows={5} />
                ) : resource.error && resource.rows.length === 0 ? (
                    <GagalMuatDaftar judul="Berkas alur surat gagal dimuat" onCobaLagi={resource.reload} />
                ) : (
                    <>
                        <Table responsive>
                            <TableHeader className="bg-muted/50">
                                <TableRow>
                                    <TableHead>Kode</TableHead>
                                    <TableHead>Judul</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Unit pengolah</TableHead>
                                    <TableHead>Tahun</TableHead>
                                    <TableHead>Anggota</TableHead>
                                    <TableHead>Diberkaskan</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {resource.rows.map(row => (
                                    <TableRow key={row.id}>
                                        <TableCell data-label="Kode" className="font-mono text-xs">
                                            {row.dapatDibuka
                                                ? <Link to={lacakHref({ rangkaianId: row.id })} className="underline-offset-2 hover:underline">{row.kode}</Link>
                                                : <span title="Alur surat ini tidak dapat Anda buka">{row.kode}</span>}
                                        </TableCell>
                                        <TableCell data-label="Judul">{row.judul}</TableCell>
                                        <TableCell data-label="Status"><Badge variant="secondary">{LABEL_STATUS_RANGKAIAN[row.status] ?? row.status}</Badge></TableCell>
                                        <TableCell data-label="Unit pengolah">{row.unitPengolah?.nama ?? '—'}</TableCell>
                                        <TableCell data-label="Tahun">{row.tahun}</TableCell>
                                        <TableCell data-label="Anggota">{row.jumlahAnggota ?? '—'}</TableCell>
                                        <TableCell data-label="Diberkaskan">{tanggal(row.diberkaskanAt)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                        {!resource.error && resource.rows.length === 0 && (
                            <p role="status" className="p-4 text-sm text-muted-foreground">Belum ada alur surat untuk filter ini.</p>
                        )}
                    </>
                )}
            </div>
            <ResourcePagination resource={resource} label="berkas alur surat" />
        </section>
    )
}
