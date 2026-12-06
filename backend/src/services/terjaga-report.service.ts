import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../config/database';
import { hasPermission, type Role } from '../config/permissions';
import { arsip, arsipTerjaga, arsipTerjagaReports, fileAttachments, users, recordAccessGrants, type TerjagaReport, type TerjagaReportEvidence } from '../db/schema';
import { recordAccessService, type RecordUser, type RecordAccessResult } from './record-access.service';
import { fileAttachmentService, type StoredIntegrityInspection } from './file-attachment.service';
import { isFileReleased } from './file-release-policy';
import auditLogService from './audit-log.service';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { createTerjagaReportSchema, transitionTerjagaReportSchema, type CreateTerjagaReport, type TransitionTerjagaReport } from '../validators/terjaga-report.schemas';
import { scopedRecordByIdWhere, type RecordUnitScope } from '../utils/record-unit-scope';

export interface TerjagaReportingActor extends RecordUser { email?: string; ipAddress?: string; }
type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0];
const canManage = (role: string) => hasPermission(role as Role, 'arsip_terjaga', 'update');
const VERIFIERS = new Set(['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen']);
const jakartaCalendar = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

type ReadOrTxExecutor = Executor | typeof db;

export async function lockTerjagaArchiveContext(
    tx: ReadOrTxExecutor,
    archiveId: string,
    actor: TerjagaReportingActor,
    mutation = true,
    lock = mutation,
) {
    if (!actor.id) throw new ForbiddenError('Akun aktif diperlukan untuk mengakses bukti pelaporan.');
    // Serialize designation/report mutations against retention and legal-hold changes;
    // read-only queries and pre-flight authority checks skip exclusive row locks.
    const archiveQuery = tx.select({ id: arsip.id, unitKerjaId: arsip.unitKerjaId, disposalBatchId: arsip.disposalBatchId })
        .from(arsip).where(eq(arsip.id, archiveId)).limit(1);
    const [archive] = await (lock ? archiveQuery.for('update') : archiveQuery);
    if (!archive) throw new NotFoundError('Arsip terjaga');
    const userQuery = tx.select({ id: users.id, email: users.email, role: users.role, unitKerjaId: users.unitKerjaId, isActive: users.isActive })
        .from(users).where(eq(users.id, actor.id || '')).limit(1);
    const [user] = await (lock ? userQuery.for('update') : userQuery);
    if (!user?.isActive) throw new ForbiddenError('Akun harus aktif untuk mengakses bukti pelaporan.');
    let access = await recordAccessService.check(user, 'arsip', archive.id, tx);
    const lockedGrantId = access.grantId;
    if (lockedGrantId && lock) {
        await tx.select({ id: recordAccessGrants.id }).from(recordAccessGrants).where(eq(recordAccessGrants.id, lockedGrantId)).for('update');
        access = await recordAccessService.check(user, 'arsip', archive.id, tx);
    }
    if (!access.allowed || access.grantId !== lockedGrantId || (mutation && (!access.mutable || !canManage(user.role)))) throw new NotFoundError('Arsip dengan akses pelaporan');
    return { archive, user, access };
}

export async function lockTerjagaContext(
    tx: ReadOrTxExecutor,
    designationId: string,
    actor: TerjagaReportingActor,
    mutation = true,
    unitScope: RecordUnitScope = null,
    lock = mutation,
) {
    const targetWhere = scopedRecordByIdWhere(arsipTerjaga.id, designationId, arsipTerjaga.unitKerjaId, unitScope);
    const [link] = await tx.select({ arsipId: arsipTerjaga.arsipId }).from(arsipTerjaga).where(targetWhere).limit(1);
    if (!link) throw new NotFoundError('Penetapan arsip terjaga');
    const { user, access } = await lockTerjagaArchiveContext(tx, link.arsipId, actor, mutation, lock);
    const designationQuery = tx.select().from(arsipTerjaga).where(targetWhere).limit(1);
    const [designation] = await (lock ? designationQuery.for('update') : designationQuery);
    if (!designation) throw new NotFoundError('Penetapan arsip terjaga');
    if (designation.unitKerjaId !== access.unitKerjaId) throw new ConflictError('Unit penetapan tidak cocok dengan arsip.');
    return { designation, user, access };
}

function independent(report: TerjagaReport, userId: string): boolean {
    return ![report.createdBy, report.sentBy, report.receivedBy, report.sentEvidence?.uploadedBy, report.receivedEvidence?.uploadedBy].includes(userId);
}

function assertCurrentManageAccess(access: RecordAccessResult, lockedGrantId: string | null) {
    if (!access.mutable || access.grantId !== lockedGrantId
        || (access.grantExpiresAt && access.grantExpiresAt <= new Date())) {
        throw new ForbiddenError('Akses pengelolaan arsip telah berakhir.');
    }
}

type EvidenceMismatch = { attachmentId: string; expectedHash: string; actualHash: string };
type EvidenceCheck = { snapshot: TerjagaReportEvidence; mismatch?: never } | { snapshot?: never; mismatch: EvidenceMismatch };

async function evidence(
    tx: Executor,
    id: string,
    archiveId: string,
    expected?: TerjagaReportEvidence,
    prechecked?: Map<string, StoredIntegrityInspection>,
): Promise<EvidenceCheck> {
    const [attachment] = await tx.select().from(fileAttachments).where(eq(fileAttachments.id, id)).limit(1).for('update');
    if (!attachment || attachment.entityType !== 'arsip' || attachment.entityId !== archiveId || !isFileReleased(attachment)) {
        throw new ConflictError('Bukti harus berupa lampiran arsip yang sama, privat, bersih dan terverifikasi integritasnya.');
    }
    const pre = prechecked?.get(id);
    const checked = pre && typeof fileAttachmentService.commitVerifiedIntegrity === 'function'
        ? await fileAttachmentService.commitVerifiedIntegrity(pre, tx)
        : await fileAttachmentService.verifyIntegrity(id, tx);
    if (checked && !checked.matches) {
        // The caller must retain this quarantine with a critical rejection
        // audit, rather than rolling the detected corruption back to verified.
        return { mismatch: { attachmentId: id, expectedHash: checked.expectedHash, actualHash: checked.actualHash } };
    }
    if (!checked || !isFileReleased(checked.attachment)
        || (expected && (expected.sha256 !== checked.actualHash || expected.objectGeneration !== checked.attachment.objectGeneration || expected.sizeBytes !== checked.attachment.sizeBytes))) {
        throw new ConflictError('Bukti tidak tersedia atau pemeriksaan hash/integritas gagal.');
    }
    const snapshot: TerjagaReportEvidence = {
        attachmentId: id, fileName: attachment.fileName, sha256: checked.actualHash,
        sizeBytes: attachment.sizeBytes, objectGeneration: attachment.objectGeneration,
        uploadedBy: attachment.uploadedBy, checkedAt: new Date().toISOString(),
    };
    return { snapshot };
}

async function audit(tx: Executor, actor: TerjagaReportingActor, archiveId: string, reportId: string, action: string, before: TerjagaReport | null, after: TerjagaReport) {
    await auditLogService.logActionOrThrow({
        userId: actor.id || undefined, userEmail: actor.email, ipAddress: actor.ipAddress,
        action: action === 'create' ? 'create' : 'status_change', entityType: 'arsip', entityId: archiveId,
        changes: { designation: 'terjaga', reportId, reportAction: action, before: before || undefined, after },
    }, tx);
}

export const terjagaReportService = {
    async list(designationId: string, actor: TerjagaReportingActor) {
        const { designation, user, access } = await lockTerjagaContext(db, designationId, actor, false);
        const [reports, attachments] = await Promise.all([
            db.select().from(arsipTerjagaReports).where(eq(arsipTerjagaReports.designationId, designationId))
                .orderBy(desc(arsipTerjagaReports.createdAt), desc(arsipTerjagaReports.id)),
            db.select({
                id: fileAttachments.id, fileName: fileAttachments.fileName, sizeBytes: fileAttachments.sizeBytes,
                storageAccess: fileAttachments.storageAccess, sha256: fileAttachments.sha256,
                malwareScanStatus: fileAttachments.malwareScanStatus, integrityStatus: fileAttachments.integrityStatus,
            }).from(fileAttachments).where(and(eq(fileAttachments.entityType, 'arsip'), eq(fileAttachments.entityId, designation.arsipId))),
        ]);
        const actorIds = [...new Set(reports.flatMap(report => [report.createdBy, report.sentBy, report.receivedBy, report.verifiedBy, report.cancelledBy]).filter((id): id is string => Boolean(id)))];
        const participants = actorIds.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, actorIds)) : [];
        const labels = new Map(participants.map(participant => [participant.id, participant.name || participant.email]));
        return {
            reports: reports.map(report => ({ ...report, createdByName: labels.get(report.createdBy), verifiedByName: report.verifiedBy ? labels.get(report.verifiedBy) : null, canVerify: access.mutable && VERIFIERS.has(user.role) && report.status === 'received' && independent(report, user.id) })),
            attachments: attachments.map(attachment => ({ ...attachment, released: isFileReleased(attachment) })),
            canManage: access.mutable && canManage(user.role),
            legacyReporting: designation.legacyReporting,
        };
    },

    async createDraft(designationId: string, raw: CreateTerjagaReport, actor: TerjagaReportingActor) {
        const input = createTerjagaReportSchema.parse(raw);
        return db.transaction(async tx => {
            const { designation, user } = await lockTerjagaContext(tx, designationId, actor);
            const [open] = await tx.select({ id: arsipTerjagaReports.id }).from(arsipTerjagaReports)
                .where(and(eq(arsipTerjagaReports.designationId, designationId), inArray(arsipTerjagaReports.status, ['draft', 'sent', 'received']))).limit(1);
            if (open) throw new ConflictError('Selesaikan atau batalkan catatan pelaporan yang masih terbuka.');
            const [report] = await tx.insert(arsipTerjagaReports).values({ ...input, designationId, createdBy: user.id }).returning();
            await tx.update(arsipTerjaga).set({ statusPelaporan: 'dicatat', nomorLaporanANRI: input.nomorLaporan, tanggalPelaporan: input.tanggalPelaporan, updatedAt: new Date() }).where(eq(arsipTerjaga.id, designationId));
            await audit(tx, { ...actor, id: user.id, email: user.email }, designation.arsipId, report.id, 'create', null, report);
            return report;
        });
    },

    async transition(designationId: string, reportId: string, raw: TransitionTerjagaReport, actor: TerjagaReportingActor) {
        const input = transitionTerjagaReportSchema.parse(raw);
        const prechecked = new Map<string, StoredIntegrityInspection>();
        if (
            input.action !== 'cancel'
            && typeof fileAttachmentService.inspectStoredIntegrity === 'function'
            && typeof fileAttachmentService.commitVerifiedIntegrity === 'function'
        ) {
            // Phase 1: Non-locking live authority & state pre-flight before any remote Blob download.
            const { designation, user } = await lockTerjagaContext(db, designationId, actor, true, null, false);
            const [existingReport] = await db.select()
                .from(arsipTerjagaReports)
                .where(and(eq(arsipTerjagaReports.id, reportId), eq(arsipTerjagaReports.designationId, designationId)))
                .limit(1);
            if (!existingReport) throw new NotFoundError('Catatan pelaporan');
            if (['verified', 'cancelled'].includes(existingReport.status)) {
                throw new ConflictError('Catatan pelaporan final tidak dapat diubah.');
            }
            let candidateIds: string[] = [];
            if (input.action === 'send' || input.action === 'receive') {
                if (existingReport.status !== (input.action === 'send' ? 'draft' : 'sent')) {
                    throw new ConflictError('Urutan pelaporan harus dicatat, dikirim, lalu diterima.');
                }
                const nowPre = new Date();
                if (input.occurredOn < (input.action === 'send' ? existingReport.tanggalPelaporan : existingReport.sentOn!) || input.occurredOn > jakartaCalendar.format(nowPre)) {
                    throw new ConflictError('Tanggal bukti harus berurutan dan tidak boleh di masa depan.');
                }
                candidateIds = [input.attachmentId];
            } else if (input.action === 'verify') {
                if (existingReport.status !== 'received') {
                    throw new ConflictError('Bukti pengiriman dan penerimaan harus dicatat sebagai diterima terlebih dahulu.');
                }
                if (!VERIFIERS.has(user.role) || !independent(existingReport, user.id)) {
                    throw new ForbiddenError('Verifikasi wajib oleh pemeriksa independen, bukan pembuat, pencatat atau pengunggah bukti sendiri.');
                }
                candidateIds = [existingReport.sentAttachmentId, existingReport.receivedAttachmentId]
                    .filter((item): item is string => Boolean(item));
            }
            const uniqueCandidateIds = [...new Set(candidateIds)];
            if (uniqueCandidateIds.length > 0) {
                const candidateAttachments = await db.select().from(fileAttachments)
                    .where(inArray(fileAttachments.id, uniqueCandidateIds));
                if (
                    candidateAttachments.length !== uniqueCandidateIds.length
                    || candidateAttachments.some(att => att.entityType !== 'arsip' || att.entityId !== designation.arsipId || !isFileReleased(att))
                ) {
                    throw new ConflictError('Bukti harus berupa lampiran arsip yang sama, privat, bersih dan terverifikasi integritasnya.');
                }
                // Phase 2: Stream & hash Blob bytes outside any DB transaction/lock.
                const inspected = await Promise.all(
                    uniqueCandidateIds.map(async (attachmentId) => [
                        attachmentId,
                        await fileAttachmentService.inspectStoredIntegrity(attachmentId),
                    ] as const),
                );
                for (const [attachmentId, item] of inspected) {
                    if (item) prechecked.set(attachmentId, item);
                }
            }
        }
        const outcome = await db.transaction(async tx => {
            const { designation, user, access: lockedAccess } = await lockTerjagaContext(tx, designationId, actor);
            const [report] = await tx.select().from(arsipTerjagaReports).where(and(eq(arsipTerjagaReports.id, reportId), eq(arsipTerjagaReports.designationId, designationId))).limit(1).for('update');
            if (!report) throw new NotFoundError('Catatan pelaporan');
            if (['verified', 'cancelled'].includes(report.status)) throw new ConflictError('Catatan pelaporan final tidak dapat diubah.');
            const now = new Date();
            const actorAudit = { ...actor, id: user.id, email: user.email };
            const rejectMismatch = async (mismatch: EvidenceMismatch) => {
                const access = await recordAccessService.check(user, 'arsip', designation.arsipId, tx);
                assertCurrentManageAccess(access, lockedAccess.grantId);
                await auditLogService.logActionOrThrow({ userId: user.id, userEmail: user.email, ipAddress: actor.ipAddress,
                    action: 'verify_integrity', entityType: 'arsip', entityId: designation.arsipId,
                    changes: { operation: 'terjaga_evidence_rejected', reportId, reportAction: input.action, ...mismatch } }, tx);
                assertCurrentManageAccess(access, lockedAccess.grantId);
                return { failure: 'Integritas bukti tidak cocok; berkas dikarantina dan pelaporan tidak dilanjutkan.' };
            };
            const change: Partial<TerjagaReport> = {};
            let mirror = designation.statusPelaporan;
            if (input.action === 'send' || input.action === 'receive') {
                if (report.status !== (input.action === 'send' ? 'draft' : 'sent')) throw new ConflictError('Urutan pelaporan harus dicatat, dikirim, lalu diterima.');
                if (input.occurredOn < (input.action === 'send' ? report.tanggalPelaporan : report.sentOn!) || input.occurredOn > jakartaCalendar.format(now)) {
                    throw new ConflictError('Tanggal bukti harus berurutan dan tidak boleh di masa depan.');
                }
                const checked = await evidence(tx, input.attachmentId, designation.arsipId, undefined, prechecked);
                if (checked.mismatch) return rejectMismatch(checked.mismatch);
                const snapshot = checked.snapshot;
                if (input.action === 'send') {
                    Object.assign(change, { status: 'sent', sentAttachmentId: input.attachmentId, sentEvidence: snapshot, sentBy: user.id, sentOn: input.occurredOn, sentAt: now, sentNotes: input.notes });
                    mirror = 'dikirim';
                } else {
                    Object.assign(change, { status: 'received', receivedAttachmentId: input.attachmentId, receivedEvidence: snapshot, receivedBy: user.id, receivedOn: input.occurredOn, receivedAt: now, receivedNotes: input.notes });
                    mirror = 'diterima';
                }
            } else if (input.action === 'verify') {
                if (report.status !== 'received') throw new ConflictError('Bukti pengiriman dan penerimaan harus dicatat sebagai diterima terlebih dahulu.');
                if (!VERIFIERS.has(user.role) || !independent(report, user.id)) throw new ForbiddenError('Verifikasi wajib oleh pemeriksa independen, bukan pembuat, pencatat atau pengunggah bukti sendiri.');
                const sent = await evidence(tx, report.sentAttachmentId!, designation.arsipId, report.sentEvidence!, prechecked);
                if (sent.mismatch) return rejectMismatch(sent.mismatch);
                const received = await evidence(tx, report.receivedAttachmentId!, designation.arsipId, report.receivedEvidence!, prechecked);
                if (received.mismatch) return rejectMismatch(received.mismatch);
                if ([sent.snapshot.uploadedBy, received.snapshot.uploadedBy].includes(user.id)) throw new ForbiddenError('Pemeriksa harus independen dari pengunggah bukti.');
                Object.assign(change, { status: 'verified', verifiedBy: user.id, verifiedAt: now, verificationNotes: input.notes });
                mirror = 'bukti_diverifikasi';
            } else {
                Object.assign(change, { status: 'cancelled', cancelledBy: user.id, cancelledAt: now, cancellationNotes: input.notes });
                mirror = 'dicatat';
            }
            // A long byte verification may outlive an access grant; check it again before committing.
            const access = await recordAccessService.check(user, 'arsip', designation.arsipId, tx);
            assertCurrentManageAccess(access, lockedAccess.grantId);
            const [updated] = await tx.update(arsipTerjagaReports).set(change).where(and(eq(arsipTerjagaReports.id, report.id), eq(arsipTerjagaReports.status, report.status))).returning();
            if (!updated) throw new ConflictError('Catatan pelaporan telah berubah.');
            // Reporting evidence never assigns legal/institutional compliance, nor clears overdue assessment.
            await tx.update(arsipTerjaga).set({ statusPelaporan: mirror, updatedAt: now }).where(eq(arsipTerjaga.id, designationId));
            await audit(tx, actorAudit, designation.arsipId, report.id, input.action, report, updated);
            assertCurrentManageAccess(access, lockedAccess.grantId);
            return { updated };
        });
        if ('failure' in outcome) throw new ConflictError(outcome.failure);
        return outcome.updated;
    },
};
