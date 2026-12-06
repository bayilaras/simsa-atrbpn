import { useEffect, useId, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import retentionGovernanceService from '@/services/retention-governance.service'
import arsipService from '@/services/arsip.service'
import api from '@/services/api'
import { listFrom, shortId } from './retention-governance-helpers'

export function PaginationControls({ resource }) {
    const { page, total, totalPages, loading, error, setPage } = resource
    return (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-0">
            <p role="status" className="text-xs text-muted-foreground">
                {loading ? 'Memuat daftar…' : error ? 'Daftar belum tersedia.' : `${total} data · Halaman ${page} dari ${totalPages}`}
            </p>
            <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</Button>
                <Button type="button" size="sm" variant="outline" disabled={loading || Boolean(error) || page >= totalPages} onClick={() => setPage(page + 1)}>Berikutnya</Button>
            </div>
        </div>
    )
}

export function OutcomeBadge({ value }) {
    const label = value === 'musnah' ? 'Musnah' : value === 'permanen' ? 'Permanen' : 'Dinilai Kembali'
    return <Badge variant="outline">{label}</Badge>
}

export function EvidenceLocator({ uri }) {
    if (!uri) return <span>—</span>
    return /^https:\/\//i.test(uri)
        ? <a className="break-all text-primary underline" href={uri} target="_blank" rel="noopener noreferrer">Buka bukti</a>
        : <span className="break-all font-mono text-xs">{uri}</span>
}

export function ArchivePicker({ value, onChange, onSelect, label = 'Arsip' }) {
    const id = useId()
    const [query, setQuery] = useState('')
    const [results, setResults] = useState([])
    const [searching, setSearching] = useState(false)
    const [searchError, setSearchError] = useState('')
    const chooseSeqRef = useRef(0)

    useEffect(() => {
        if (query.trim().length < 3) return undefined
        let active = true
        const timer = window.setTimeout(async () => {
            try {
                setSearching(true)
                setSearchError('')
                const response = await arsipService.search({ q: query.trim(), limit: 8 })
                if (active) setResults(response.data || [])
            } catch {
                if (active) {
                    setResults([])
                    setSearchError('Pencarian arsip gagal dimuat. Coba ketik ulang.')
                }
            } finally {
                if (active) setSearching(false)
            }
        }, 300)
        return () => {
            active = false
            window.clearTimeout(timer)
        }
    }, [query])

    const choose = async (archive) => {
        const seq = ++chooseSeqRef.current
        onChange(archive.id)
        setQuery(`${archive.nomorBerkas || 'Tanpa nomor'} — ${archive.uraianBerkas || archive.jenisArsip || archive.id}`)
        setResults([])
        setSearchError('')
        if (onSelect) {
            try {
                const detail = await arsipService.getById(archive.id)
                if (seq === chooseSeqRef.current) onSelect(detail || archive)
            } catch {
                if (seq === chooseSeqRef.current) onSelect(archive)
            }
        }
    }

    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{label}</Label>
            <div className="relative">
                <Input
                    id={id}
                    value={query}
                    onChange={(event) => {
                        const next = event.target.value
                        setQuery(next)
                        if (next.trim().length < 3) {
                            setResults([])
                            setSearchError('')
                        }
                        if (value) onChange('')
                    }}
                    placeholder="Cari nomor atau uraian arsip (min. 3 karakter)"
                    className="pr-9"
                />
                {searching && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-muted-foreground" />}
                {query.trim().length >= 3 && results.length > 0 && (
                    <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-md border bg-popover p-1 shadow-lg">
                        {results.map((archive) => (
                            <button key={archive.id} type="button" className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => choose(archive)}>
                                <span className="font-medium">{archive.nomorBerkas || 'Tanpa nomor berkas'}</span>
                                <span className="block truncate text-xs text-muted-foreground">{archive.uraianBerkas || archive.jenisArsip || archive.id}</span>
                            </button>
                        ))}
                    </div>
                )}
            </div>
            {query.trim().length >= 3 && searchError && <p role="alert" className="text-xs text-destructive">{searchError}</p>}
            {value && <p className="font-mono text-xs break-all text-muted-foreground">ID terpilih: {value}</p>}
        </div>
    )
}

export function PermanentDecisionPicker({ arsipId, value, onChange }) {
    const id = useId()
    const [decisions, setDecisions] = useState([])
    const [loadedFor, setLoadedFor] = useState(null)

    useEffect(() => {
        let active = true
        if (!arsipId) return undefined
        retentionGovernanceService.listAppraisals({ arsipId, status: 'approved', limit: 100 })
            .then((response) => {
                if (active) {
                    setDecisions(listFrom(response).filter((item) => (
                        item.proposedOutcome === 'permanen' && item.appraisalDecisionId
                    )))
                    setLoadedFor(arsipId)
                }
            })
            .catch(() => {
                if (active) {
                    setDecisions([])
                    setLoadedFor(arsipId)
                }
            })
        return () => { active = false }
    }, [arsipId])

    return (
        <div className="space-y-2">
            <Label htmlFor={id}>Keputusan penilaian Permanen</Label>
            <Select value={value} onValueChange={onChange} disabled={!arsipId || loadedFor !== arsipId || decisions.length === 0}>
                <SelectTrigger id={id}><SelectValue placeholder={loadedFor !== arsipId ? 'Memuat keputusan…' : decisions.length ? 'Pilih keputusan' : 'Belum ada keputusan Permanen'} /></SelectTrigger>
                <SelectContent>{decisions.map((decision) => <SelectItem key={decision.appraisalDecisionId} value={decision.appraisalDecisionId}>{decision.nomorBerkas || shortId(decision.arsipId)} · keputusan {shortId(decision.appraisalDecisionId)}</SelectItem>)}</SelectContent>
            </Select>
        </div>
    )
}

export function VerifiedAttachmentPicker({ archiveIds, value, onChange, label }) {
    const id = useId()
    const [attachments, setAttachments] = useState([])
    const [loadedKey, setLoadedKey] = useState('')
    const idsKey = [...new Set((archiveIds || []).filter(Boolean))].sort().join(',')
    const visibleAttachments = loadedKey === idsKey ? attachments : []
    const loadingAttachments = Boolean(idsKey && loadedKey !== idsKey)

    useEffect(() => {
        let active = true
        if (!idsKey) return undefined
        const ids = idsKey.split(',')
        Promise.allSettled(ids.map((archiveId) => api.get(`/api/upload/arsip/${archiveId}`)))
            .then((results) => {
                if (!active) return
                const eligible = results.flatMap((result) => (
                    result.status === 'fulfilled' ? listFrom(result.value) : []
                )).filter((attachment) => (
                    attachment.storageAccess === 'private'
                    && attachment.integrityStatus === 'verified'
                    && attachment.malwareScanStatus === 'clean'
                    && /^[0-9a-f]{64}$/i.test(attachment.sha256 || '')
                    && attachment.lastFixityCheckAt
                ))
                setAttachments(eligible)
                setLoadedKey(idsKey)
            })
        return () => { active = false }
    }, [idsKey])

    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{label}</Label>
            <Select
                value={value || ''}
                disabled={!idsKey || loadingAttachments || visibleAttachments.length === 0}
                onValueChange={(attachmentId) => {
                    const attachment = visibleAttachments.find((item) => item.id === attachmentId)
                    if (attachment) onChange({
                        attachmentId: attachment.id,
                        uri: `attachment:${attachment.id}`,
                        sha256: attachment.sha256.toLowerCase(),
                    })
                }}
            >
                <SelectTrigger id={id}><SelectValue placeholder={loadingAttachments ? 'Memuat lampiran…' : visibleAttachments.length ? 'Pilih lampiran terverifikasi' : 'Belum ada lampiran yang lolos verifikasi'} /></SelectTrigger>
                <SelectContent>{visibleAttachments.map((attachment) => (
                    <SelectItem key={attachment.id} value={attachment.id}>
                        {attachment.fileName || shortId(attachment.id)} · {shortId(attachment.sha256)}
                    </SelectItem>
                ))}</SelectContent>
            </Select>
            {value && <p className="break-all font-mono text-xs text-muted-foreground">attachment:{value}</p>}
            {!loadingAttachments && idsKey && visibleAttachments.length === 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                    Unggah dokumen pada detail arsip, lalu tunggu pemindaian malware dan verifikasi fixity berstatus bersih.
                </p>
            )}
        </div>
    )
}
