import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePaginatedResource } from '@/hooks/use-paginated-resource';
import { useKunciSimpan } from '@/hooks/use-kunci-simpan';
import { ResourcePagination } from '@/components/ResourcePagination';
import { TableSkeleton } from '@/components/skeletons';
import { Clock3, Eye, FileKey2, Loader2, LockKeyhole, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/AuthContext';
import { ADMIN_ROLES } from '@/lib/role-access';
import { mintaSegarkanMenungguKeputusan, PARAM_TAB_AKSES, TAB_AKSES_PERLU_KEPUTUSAN } from '@/lib/menunggu-keputusan';
import { useToast } from '@/hooks/use-toast';
import { pesanGalat } from '@/lib/pesan-galat';
import recordAccessGrantService from '@/services/record-access-grant.service';
import { LABEL_JENIS_REKAMAN, rekamanDariNavigasi } from '@/lib/akses-rekaman';

const STATUS = {
    pending: { label: 'Menunggu', className: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
    approved: { label: 'Disetujui', className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
    denied: { label: 'Ditolak', className: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
    revoked: { label: 'Dicabut', className: 'bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300' },
    expired: { label: 'Kedaluwarsa', className: 'bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300' },
};

const ENTITY_LABEL = LABEL_JENIS_REKAMAN;
// Mode tayang membatasi tombol di penampil berkas; isi berkas tetap terkirim ke layar peminta.
const CATATAN_TAYANG_SAJA = 'Tayang saja hanya menyembunyikan tombol unduh, cetak, dan buka di tab baru. Isi berkas tetap tampil di layar peminta dan dapat disalin; setiap penayangan tercatat di Audit Log.';
const FORM_KOSONG = { entityType: 'arsip', entityId: '', purpose: '', accessMode: 'view' };

function formatDate(value) {
    if (!value) return '—';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '—';
    return parsed.toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

function buatDefaultExpiry() {
    const date = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
}

function AccessTable({ rows, reviewer, onDecision, currentUserId }) {
    if (!rows.length) {
        return <div className="py-10 text-center text-sm text-muted-foreground">Belum ada permohonan pada daftar ini.</div>;
    }

    return (
        <div>
            <Table responsive>
                <TableHeader>
                    <TableRow>
                        {reviewer && <TableHead>Pemohon</TableHead>}
                        <TableHead>Rekod</TableHead>
                        <TableHead>Klasifikasi</TableHead>
                        <TableHead>Tujuan / Mode</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Masa berlaku</TableHead>
                        {reviewer && <TableHead className="text-right">Tindakan</TableHead>}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => {
                        const status = STATUS[row.status] || { label: row.status, className: '' };
                        return (
                            <TableRow key={row.id}>
                                {reviewer && (
                                    <TableCell data-label="Pemohon">
                                        <div className="font-medium">{row.requesterName || 'Tanpa nama'}</div>
                                        <div className="text-xs text-muted-foreground">{row.requesterEmail}</div>
                                    </TableCell>
                                )}
                                <TableCell data-label="Rekod">
                                    <div className="font-medium">{ENTITY_LABEL[row.entityType] || row.entityType}</div>
                                    <div className="max-w-[220px] truncate font-mono text-xs text-muted-foreground" title={row.entityId}>{row.entityId}</div>
                                    <div className="text-xs text-muted-foreground">Unit {row.unitKerjaId}</div>
                                </TableCell>
                                <TableCell data-label="Klasifikasi" className="capitalize">{String(row.requiredClassification || '').replace('_', ' ')}</TableCell>
                                <TableCell data-label="Tujuan / Mode" className="max-w-[320px]">
                                    <div className="whitespace-pre-wrap text-sm">{row.purpose}</div>
                                    <div className="mt-1 text-xs font-medium text-muted-foreground">
                                        {row.accessMode === 'download'
                                            ? 'Tayang dan unduh'
                                            : row.accessMode === 'manage'
                                                ? 'Tayang dan kelola (tanpa unduh)'
                                                : 'Tayang saja'}
                                    </div>
                                </TableCell>
                                <TableCell data-label="Status">
                                    <Badge className={status.className}>{status.label}</Badge>
                                    <div className="mt-1 text-xs text-muted-foreground">{formatDate(row.requestedAt)}</div>
                                </TableCell>
                                <TableCell data-label="Masa berlaku">{formatDate(row.expiresAt)}</TableCell>
                                {reviewer && (
                                    <TableCell data-label="Tindakan" className="text-right">
                                        <div className="flex flex-wrap justify-end gap-2">
                                            {row.status === 'pending' && (
                                                currentUserId && (row.requesterId === currentUserId || row.targetUserId === currentUserId) ? (
                                                    <span className="text-xs text-muted-foreground">
                                                        Permohonan Anda — diputuskan Super Admin lain
                                                    </span>
                                                ) : (
                                                    <>
                                                        <Button size="sm" onClick={() => onDecision('approve', row)}>Setujui</Button>
                                                        <Button size="sm" variant="destructive" onClick={() => onDecision('deny', row)}>Tolak</Button>
                                                    </>
                                                )
                                            )}
                                            {row.status === 'approved' && (
                                                <Button size="sm" variant="outline" onClick={() => onDecision('revoke', row)}>Cabut</Button>
                                            )}
                                        </div>
                                    </TableCell>
                                )}
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div>
    );
}

const loadMine = params => recordAccessGrantService.listMine(params);
const loadPending = params => recordAccessGrantService.listForReview({ ...params, status: 'pending' });
const loadApproved = params => recordAccessGrantService.listForReview({ ...params, status: 'approved' });

export default function RecordAccessGrants() {
    const { user, canWrite } = useAuth();
    const canRequestManage = typeof canWrite === 'function'
        ? canWrite()
        : Boolean(user && ADMIN_ROLES.includes(user.role));
    const { toast } = useToast();
    const location = useLocation();
    const navigate = useNavigate();
    // Rekaman yang dititipkan halaman detail (tombol Minta Akses): formulir
    // langsung terbuka dan terisi, tanpa mengetik ID.
    const [rekamanTerpilih, setRekamanTerpilih] = useState(() => rekamanDariNavigasi(location.state));
    const canReview = user?.role === 'super_admin';
    // Lencana menu dan Dashboard menaut langsung ke tab "Perlu Keputusan".
    const tabAwal = canReview && new URLSearchParams(location.search).get(PARAM_TAB_AKSES) === TAB_AKSES_PERLU_KEPUTUSAN
        ? 'pending'
        : 'mine';
    const mine = usePaginatedResource(loadMine, { queryKey: user?.id });
    const pending = usePaginatedResource(loadPending, { queryKey: user?.id, enabled: canReview });
    const approved = usePaginatedResource(loadApproved, { queryKey: user?.id, enabled: canReview });
    const loading = mine.loading || pending.loading || approved.loading;
    const [requestOpen, setRequestOpen] = useState(() => Boolean(rekamanTerpilih));
    const [decision, setDecision] = useState(null);
    const [submitting, jalankanSimpan] = useKunciSimpan();
    const [requestForm, setRequestForm] = useState(() => (rekamanTerpilih
        ? { ...FORM_KOSONG, entityType: rekamanTerpilih.entityType, entityId: rekamanTerpilih.entityId }
        : FORM_KOSONG));
    const [decisionReason, setDecisionReason] = useState('');
    const [expiresAt, setExpiresAt] = useState('');

    // State navigasi dipakai sekali; memuat ulang halaman tidak membuka formulir lagi.
    useEffect(() => {
        if (location.state?.mintaAkses) navigate(location.pathname, { replace: true, state: null });
    }, [location.pathname, location.state, navigate]);

    const aturFormulirTerbuka = (open) => {
        if (submitting) return;
        setRequestOpen(open);
        if (!open && rekamanTerpilih) {
            setRekamanTerpilih(null);
            setRequestForm(FORM_KOSONG);
        }
    };

    const load = () => { mine.reload(); pending.reload(); approved.reload(); };

    const submitRequest = async () => {
        await jalankanSimpan(async () => {
            try {
                await recordAccessGrantService.request(requestForm);
                setRequestOpen(false);
                setRekamanTerpilih(null);
                setRequestForm(FORM_KOSONG);
                toast({ title: 'Permohonan dikirim', description: 'Akses belum aktif sampai disetujui pejabat berwenang.' });
                mintaSegarkanMenungguKeputusan();
                await load();
            } catch (error) {
                toast({ title: 'Permohonan gagal', description: pesanGalat(error, 'Permohonan belum dapat dikirim.'), variant: 'destructive' });
            }
        });
    };

    const openDecision = (action, grant) => {
        setDecision({ action, grant });
        setDecisionReason('');
        setExpiresAt(buatDefaultExpiry());
    };

    const submitDecision = async () => {
        if (!decision) return;
        await jalankanSimpan(async () => {
            try {
                const payload = { reason: decisionReason };
                if (decision.action === 'approve') {
                    const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
                    if (!parsedExpiry || Number.isNaN(parsedExpiry.getTime())) {
                        toast({ title: 'Batas berlaku belum valid', description: 'Pilih tanggal dan waktu berakhir yang valid.', variant: 'destructive' });
                        return;
                    }
                    payload.expiresAt = parsedExpiry.toISOString();
                    await recordAccessGrantService.approve(decision.grant.id, payload);
                } else if (decision.action === 'deny') {
                    await recordAccessGrantService.deny(decision.grant.id, payload);
                } else {
                    await recordAccessGrantService.revoke(decision.grant.id, payload);
                }
                setDecision(null);
                toast({ title: 'Keputusan tersimpan', description: 'Status dan jejak audit akses telah diperbarui.' });
                mintaSegarkanMenungguKeputusan();
                await load();
            } catch (error) {
                toast({ title: 'Keputusan gagal', description: pesanGalat(error, 'Keputusan belum dapat disimpan.'), variant: 'destructive' });
            }
        });
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <h1 className="flex items-center gap-2 text-2xl font-bold"><FileKey2 className="h-6 w-6 text-primary" /> Persetujuan Akses Arsip</h1>
                    <p className="mt-1 text-muted-foreground">Akses diberikan sesuai kebutuhan tugas, tujuan penggunaan, masa berlaku, dan kewenangan pengguna.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                    <Button className="w-full sm:w-auto" variant="outline" onClick={load} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Muat ulang</Button>
                    <Button className="w-full sm:w-auto" onClick={() => setRequestOpen(true)}><LockKeyhole className="mr-2 h-4 w-4" /> Minta akses</Button>
                </div>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle>Kontrol akses berjangka</CardTitle>
                    <CardDescription>Peran administratif tidak otomatis membuka berkas digital Terbatas, Rahasia, atau Sangat Rahasia. Persetujuan untuk setiap rekod tetap diperlukan.</CardDescription>
                </CardHeader>
                <CardContent>
                    <Tabs key={`${location.search}:${tabAwal}`} defaultValue={tabAwal}>
                        <TabsList className="h-auto flex-wrap">
                            <TabsTrigger value="mine"><Eye className="mr-2 h-4 w-4" /> Permohonan Saya</TabsTrigger>
                            {canReview && <TabsTrigger value="pending"><Clock3 className="mr-2 h-4 w-4" /> Perlu Keputusan ({pending.total})</TabsTrigger>}
                            {canReview && <TabsTrigger value="approved">Disetujui ({approved.total})</TabsTrigger>}
                        </TabsList>
                        <TabsContent value="mine" className="mt-4">
                            {mine.loading ? (
                                <TableSkeleton columns={5} rows={4} />
                            ) : !mine.error && (
                                <AccessTable rows={mine.rows} reviewer={false} onDecision={openDecision} />
                            )}
                            <ResourcePagination resource={mine} label="permohonan saya" />
                        </TabsContent>
                        {canReview && (
                            <>
                                <TabsContent value="pending" className="mt-4">
                                    {pending.loading ? (
                                        <TableSkeleton columns={7} rows={4} />
                                    ) : !pending.error && (
                                        <AccessTable rows={pending.rows} reviewer onDecision={openDecision} currentUserId={user?.id} />
                                    )}
                                    <ResourcePagination resource={pending} label="perlu keputusan" />
                                </TabsContent>
                                <TabsContent value="approved" className="mt-4">
                                    {approved.loading ? (
                                        <TableSkeleton columns={7} rows={4} />
                                    ) : !approved.error && (
                                        <AccessTable rows={approved.rows} reviewer onDecision={openDecision} currentUserId={user?.id} />
                                    )}
                                    <ResourcePagination resource={approved} label="disetujui" />
                                </TabsContent>
                            </>
                        )}
                    </Tabs>
                </CardContent>
            </Card>

            <Dialog open={requestOpen} onOpenChange={aturFormulirTerbuka}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Minta akses rekod terkendali</DialogTitle>
                        <DialogDescription>
                            {rekamanTerpilih
                                ? 'Rekod sudah dipilih dari halaman yang baru Anda buka. Jelaskan tujuan kedinasan yang dapat diverifikasi.'
                                : 'Cara termudah: buka rekod dari daftarnya, lalu pilih Minta Akses agar formulir ini terisi sendiri. Bila mengisi sendiri, ID rekod adalah deret kode di akhir alamat halaman detailnya.'}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        {rekamanTerpilih ? (
                            <div className="space-y-1 rounded-md border bg-muted/40 p-3" role="group" aria-label="Rekod yang diminta">
                                <div className="text-xs text-muted-foreground">Rekod yang diminta · {ENTITY_LABEL[rekamanTerpilih.entityType]}</div>
                                <div className="break-words font-medium">{rekamanTerpilih.nomor || (rekamanTerpilih.perihal ? 'Tanpa nomor' : 'Rekod dari halaman yang baru Anda buka')}</div>
                                {rekamanTerpilih.perihal && <div className="break-words text-sm text-muted-foreground">{rekamanTerpilih.perihal}</div>}
                            </div>
                        ) : (
                        <>
                        <div className="space-y-2">
                            <Label htmlFor="request-entity-type">Jenis rekod</Label>
                            <Select value={requestForm.entityType} onValueChange={(value) => setRequestForm((form) => ({ ...form, entityType: value }))}>
                                <SelectTrigger id="request-entity-type"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="arsip">Arsip</SelectItem>
                                    <SelectItem value="surat_masuk">Surat Masuk</SelectItem>
                                    <SelectItem value="surat_keluar">Surat Keluar</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="request-entity-id">ID rekod</Label>
                            <Input id="request-entity-id" value={requestForm.entityId} onChange={(event) => setRequestForm((form) => ({ ...form, entityId: event.target.value.trim() }))} placeholder="Kode di akhir alamat halaman detail" autoComplete="off" />
                        </div>
                        </>
                        )}
                        <div className="space-y-2">
                            <Label htmlFor="request-access-mode">Mode akses</Label>
                            <Select value={requestForm.accessMode} onValueChange={(value) => setRequestForm((form) => ({ ...form, accessMode: value }))}>
                                <SelectTrigger id="request-access-mode"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="view">Tayang saja</SelectItem>
                                    <SelectItem value="download">Tayang dan unduh</SelectItem>
                                    {canRequestManage && <SelectItem value="manage">Tayang dan kelola (tanpa unduh)</SelectItem>}
                                </SelectContent>
                            </Select>
                            {requestForm.accessMode === 'view' && <p className="text-xs text-muted-foreground">{CATATAN_TAYANG_SAJA}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="request-purpose">Tujuan kedinasan</Label>
                            <Textarea id="request-purpose" value={requestForm.purpose} onChange={(event) => setRequestForm((form) => ({ ...form, purpose: event.target.value }))} placeholder="Jelaskan kebutuhan, kegiatan, atau dasar penugasan (minimal 20 karakter)." rows={4} />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={submitting} onClick={() => aturFormulirTerbuka(false)}>Batal</Button>
                        <Button disabled={submitting || requestForm.purpose.trim().length < 20 || !requestForm.entityId} onClick={submitRequest}>
                            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                            {submitting ? 'Mengirim…' : 'Kirim permohonan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(decision)} onOpenChange={(open) => { if (!submitting && !open) setDecision(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{decision?.action === 'approve' ? 'Setujui akses' : decision?.action === 'deny' ? 'Tolak akses' : 'Cabut akses'}</DialogTitle>
                        <DialogDescription>Keputusan disimpan permanen bersama pelaku, waktu, alasan, rekod, dan pemohon.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        {decision?.action === 'approve' && decision.grant.accessMode === 'view' && (
                            <p className="rounded-md border bg-muted/40 p-3 text-sm">{CATATAN_TAYANG_SAJA}</p>
                        )}
                        {decision?.action === 'approve' && (
                            <div className="space-y-2">
                                <Label htmlFor="akses-rekaman-berlaku-sampai">Berlaku sampai</Label>
                                <Input id="akses-rekaman-berlaku-sampai" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
                                <p className="text-xs text-muted-foreground">Minimal 15 menit dan maksimal 30 hari.</p>
                            </div>
                        )}
                        <div className="space-y-2">
                            <Label htmlFor="akses-rekaman-alasan">Alasan keputusan</Label>
                            <Textarea id="akses-rekaman-alasan" value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} rows={4} placeholder="Minimal 10 karakter." />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={submitting} onClick={() => setDecision(null)}>Batal</Button>
                        <Button disabled={submitting || decisionReason.trim().length < 10 || (decision?.action === 'approve' && !expiresAt)} onClick={submitDecision}>
                            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                            {submitting ? 'Menyimpan…' : 'Simpan keputusan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
