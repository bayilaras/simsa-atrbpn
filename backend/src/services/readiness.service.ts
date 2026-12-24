import { pool } from '../config/database.js';
import type { PoolClient } from 'pg';
import { malwareScanConfig } from '../config/env.js';
import { getObjectStorageConfigurationStatus } from '../config/blob-storage.js';
import { buildCloudPlatformConfig } from '../config/cloud-platform.js';
import { getEmailConfigurationStatus } from '../config/email.js';
import { getSrikandiConfigurationStatus, srikandiConfig } from '../config/srikandi.js';
import type { OperationalWorker } from '../db/schema/operational-heartbeats.js';
import { blobStorageService } from './blob-storage.service.js';
import { createLogger } from '../utils/logger.js';
import { vercelDeploymentId } from '../utils/deployment-identity.js';
import { isCurrentMalwareEngineEvidence, type MalwareEngineEvidence } from './malware-scanner.service.js';

const log = createLogger('ReadinessService');

export const DATABASE_SCHEMA_READINESS_SQL = `
    WITH RECURSIVE required_columns(table_name, column_name) AS (
        VALUES
            ('users', 'role'),
            ('shared_rate_limits', 'bucket'),
            ('shared_rate_limits', 'key_hash'),
            ('shared_rate_limits', 'hits'),
            ('shared_rate_limits', 'reset_at'),
            ('users', 'unit_kerja_id'),
            ('users', 'is_active'),
            ('users', 'jabatan'),
            ('users', 'nip'),
            ('users', 'firebase_uid'),
            ('users', 'identity_provider'),
            ('users', 'auth_migrated_at'),
            ('surat_keluar', 'klasifikasi_keamanan'),
            ('surat_keluar', 'sifat_surat'),
            ('accounts', 'account_id'),
            ('accounts', 'provider_id'),
            ('accounts', 'password'),
            ('sessions', 'token'),
            ('sessions', 'expires_at'),
            ('file_attachments', 'file_url'),
            ('file_attachments', 'object_generation'),
            ('file_attachments', 'size_bytes'),
            ('file_attachments', 'sha256'),
            ('file_attachments', 'storage_access'),
            ('file_attachments', 'uploaded_by'),
            ('file_attachments', 'integrity_status'),
            ('file_attachments', 'malware_scan_status'),
            ('file_fixity_jobs', 'next_check_at'),
            ('file_fixity_jobs', 'claim_token'),
            ('file_fixity_jobs', 'lease_expires_at'),
            ('file_fixity_jobs', 'last_result'),
            ('arsip', 'inactive_transferred_at'),
            ('arsip', 'inactive_transfer_batch_id'),
            ('penyusutan_arsip', 'execution_evidence'),
            ('penyusutan_arsip', 'execution_evidence_sha256'),
            ('arsip_terjaga', 'legacy_reporting'),
            ('arsip_terjaga_reports', 'sent_evidence'),
            ('arsip_terjaga_reports', 'received_evidence'),
            ('arsip_terjaga_reports', 'verified_by'),
            ('preservasi_track', 'recording_mode'),
            ('preservasi_track', 'source_attachment_id'),
            ('preservasi_track', 'output_attachment_id'),
            ('preservasi_track', 'evidence_attachment_id'),
            ('preservasi_track', 'evidence_snapshot'),
            ('preservasi_track', 'evidence_snapshot_sha256'),
            ('client_blob_uploads', 'blob_url'),
            ('client_blob_uploads', 'purpose'),
            ('client_blob_uploads', 'uploaded_by'),
            ('client_blob_uploads', 'status'),
            ('client_blob_uploads', 'expires_at'),
            ('client_blob_uploads', 'claimed_at'),
            ('client_blob_uploads', 'claimed_entity_type'),
            ('client_blob_uploads', 'claimed_entity_id'),
            ('client_blob_uploads', 'provider'),
            ('client_blob_uploads', 'bucket'),
            ('client_blob_uploads', 'object_generation'),
            ('client_blob_uploads', 'event_id'),
            ('client_blob_uploads', 'expected_size_bytes'),
            ('client_blob_uploads', 'expected_content_type'),
            ('client_blob_uploads', 'authorized_at'),
            ('client_blob_uploads', 'finalized_at'),
            ('client_blob_uploads', 'cleanup_previous_status'),
            ('regulatory_rule_sets', 'source_document_object_generation'),
            ('autentikasi', 'file_lampiran'),
            ('autentikasi', 'file_lampiran_object_generation'),
            ('autentikasi', 'file_lampiran_sha256'),
            ('autentikasi', 'file_lampiran_size_bytes'),
            ('bulk_upload_batches', 'created_by'),
            ('bulk_upload_batches', 'unit_kerja_id'),
            ('bulk_upload_batches', 'status'),
            ('bulk_upload_batches', 'expires_at'),
            ('bulk_upload_items', 'batch_id'),
            ('bulk_upload_items', 'blob_url'),
            ('bulk_upload_items', 'object_generation'),
            ('bulk_upload_items', 'sha256'),
            ('bulk_upload_items', 'status'),
            ('operational_heartbeats', 'worker'),
            ('operational_heartbeats', 'instance_id'),
            ('operational_heartbeats', 'status'),
            ('operational_heartbeats', 'last_seen_at'),
            ('ocr_capacity_control', 'singleton_id'),
            ('ocr_capacity_control', 'max_concurrency'),
            ('ocr_capacity_control', 'lease_duration_seconds'),
            ('ocr_capacity_control', 'retry_after_seconds'),
            ('ocr_processing_leases', 'token'),
            ('ocr_processing_leases', 'item_id'),
            ('ocr_processing_leases', 'lease_expires_at'),
            ('final_object_orphans', 'attachment_id'),
            ('final_object_orphans', 'candidate_kind'),
            ('final_object_orphans', 'cleanup_token'),
            ('final_object_orphans', 'final_locator'),
            ('final_object_orphans', 'final_object_generation'),
            ('final_object_orphans', 'source_locator'),
            ('final_object_orphans', 'source_object_generation'),
            ('final_object_orphans', 'status'),
            ('final_object_orphans', 'not_before'),
            ('final_object_orphans', 'attempts'),
            ('unit_kerja', 'is_unit_pengawas'),
            ('surat_keluar', 'asal_naskah'),
            ('surat_distributions', 'rangkaian_id'),
            ('surat_distributions', 'batas_waktu'),
            ('surat_distributions', 'penanggung_jawab'),
            ('surat_distributions', 'processed_by'),
            ('surat_distributions', 'penyelesaian_surat_keluar_id'),
            ('surat_distributions', 'catatan_penyelesaian'),
            ('surat_distributions', 'ditutup_pengawas'),
            ('rangkaian_surat', 'kode'),
            ('rangkaian_surat', 'status'),
            ('rangkaian_anggota', 'rangkaian_id'),
            ('rangkaian_relasi', 'cancelled_at'),
            ('rangkaian_peserta', 'berakhir_at'),
            ('rangkaian_koreksi_berkas', 'status'),
            ('arsip', 'rangkaian_id'),
            ('arsip_items', 'source_surat_masuk_id'),
            ('arsip_items', 'source_surat_keluar_id'),
            ('dosir_rangkaian', 'rangkaian_id'),
            ('dosir_arsip', 'arsip_id')
    ),
    column_state AS (
        SELECT NOT EXISTS (
            SELECT 1
            FROM required_columns AS required
            WHERE NOT EXISTS (
                SELECT 1
                FROM pg_catalog.pg_attribute AS attribute
                JOIN pg_catalog.pg_class AS relation
                    ON relation.oid = attribute.attrelid
                JOIN pg_catalog.pg_namespace AS namespace
                    ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'public'
                  AND relation.relname = required.table_name
                  AND attribute.attname = required.column_name
                  AND attribute.attnum > 0
                  AND NOT attribute.attisdropped
            )
        ) AS ready
    ),
    required_constraints(table_name, constraint_name) AS (
        VALUES
            ('users', 'users_role_unit_mandate_check'),
            ('shared_rate_limits', 'shared_rate_limits_bucket_check'),
            ('shared_rate_limits', 'shared_rate_limits_key_check'),
            ('shared_rate_limits', 'shared_rate_limits_hits_check'),
            ('file_fixity_jobs', 'file_fixity_jobs_claim_check'),
            ('file_fixity_jobs', 'file_fixity_jobs_result_check'),
            ('preservasi_track', 'preservation_activity_evidence_check'),
            ('arsip', 'arsip_inactive_transfer_pair_check'),
            ('penyusutan_arsip', 'penyusutan_execution_evidence_pair_check'),
            ('arsip_terjaga', 'arsip_terjaga_reporting_state_check'),
            ('arsip_terjaga', 'arsip_terjaga_compliance_state_check'),
            ('arsip_terjaga_reports', 'arsip_terjaga_reports_sent_check'),
            ('arsip_terjaga_reports', 'arsip_terjaga_reports_received_check'),
            ('arsip_terjaga_reports', 'arsip_terjaga_reports_verified_check'),
            ('arsip_terjaga_reports', 'arsip_terjaga_reports_cancelled_check'),
            ('users', 'users_identity_provider_check'),
            ('users', 'users_firebase_identity_check'),
            ('client_blob_uploads', 'client_blob_uploads_status_check'),
            ('client_blob_uploads', 'client_blob_uploads_provider_check'),
            ('client_blob_uploads', 'client_blob_uploads_gcs_metadata_check'),
            ('client_blob_uploads', 'client_blob_uploads_cleanup_previous_status_check'),
            ('file_attachments', 'file_attachments_object_generation_check'),
            ('bulk_upload_items', 'bulk_upload_items_object_generation_check'),
            ('autentikasi', 'autentikasi_file_lampiran_generation_check'),
            ('regulatory_rule_sets', 'regulatory_rule_sets_source_generation_check'),
            ('surat_keluar', 'surat_keluar_klasifikasi_keamanan_check'),
            ('final_object_orphans', 'final_object_orphans_locator_check'),
            ('final_object_orphans', 'final_object_orphans_generation_check'),
            ('final_object_orphans', 'final_object_orphans_candidate_kind_check'),
            ('final_object_orphans', 'final_object_orphans_identity_check'),
            ('final_object_orphans', 'final_object_orphans_status_check'),
            ('final_object_orphans', 'final_object_orphans_attempts_check'),
            ('surat_distributions', 'surat_distributions_status_check'),
            ('rangkaian_surat', 'rangkaian_berkas_check'),
            ('rangkaian_surat', 'rangkaian_gabung_check'),
            ('rangkaian_surat', 'rangkaian_selesai_manual_check'),
            ('rangkaian_relasi', 'rangkaian_relasi_pembatalan_check'),
            ('rangkaian_peserta', 'rangkaian_peserta_berakhir_check')
    ),
    constraint_state AS (
        SELECT NOT EXISTS (
            SELECT 1
            FROM required_constraints AS required
            WHERE NOT EXISTS (
                SELECT 1
                FROM pg_constraint AS constraint_record
                INNER JOIN pg_class AS relation
                    ON relation.oid = constraint_record.conrelid
                INNER JOIN pg_namespace AS namespace
                    ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'public'
                  AND relation.relname = required.table_name
                  AND constraint_record.conname = required.constraint_name
                  AND constraint_record.convalidated
            )
        ) AS ready
    ),
    trigger_state AS (
        SELECT NOT EXISTS (
            SELECT 1 FROM (VALUES
                ('penyusutan_arsip', 'penyusutan_execution_evidence_guard'),
                ('file_attachments', 'disposition_evidence_attachment_guard'),
                ('preservasi_track', 'preservation_activity_immutable_guard'),
                ('file_attachments', 'preservation_attachment_guard'),
                ('file_attachments', 'terjaga_reporting_attachment_guard'),
                ('arsip_terjaga_reports', 'arsip_terjaga_reports_immutable'),
                ('rangkaian_anggota', 'rangkaian_anggota_closed_guard'),
                ('rangkaian_relasi', 'rangkaian_relasi_closed_guard'),
                ('surat_distributions', 'surat_distributions_closed_guard'),
                ('rangkaian_surat', 'rangkaian_surat_status_guard'),
                ('rangkaian_koreksi_berkas', 'rangkaian_koreksi_lifecycle_guard'),
                ('penyusutan_items', 'penyusutan_items_executed_immutable'),
                ('autentikasi', 'autentikasi_finalized_immutable'),
                ('arsip', 'arsip_rangkaian_integrity_guard')
            ) AS required(table_name, trigger_name)
            WHERE NOT EXISTS (
                SELECT 1 FROM pg_catalog.pg_trigger AS trigger_record
                JOIN pg_catalog.pg_class AS relation ON relation.oid = trigger_record.tgrelid
                JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'public' AND relation.relname = required.table_name
                  AND trigger_record.tgname = required.trigger_name
                  AND trigger_record.tgenabled IN ('O','A')
                  AND NOT trigger_record.tgisinternal
            )
        ) AS ready
    ),
    -- Minor 3 (review final): index parsial anti-duplikat disposisi aktif (0047)
    -- adalah bagian dari kontrak skema P1, sama seperti kolom/constraint/trigger
    -- di atas — bukan hanya diperiksa manual lewat runbook.
    index_state AS (
        SELECT NOT EXISTS (
            SELECT 1 FROM (VALUES
                ('surat_distributions_active_target_uidx'),
                ('idx_audit_log_created_id'),
                ('idx_file_attachments_scan_work_queue')
            ) AS required(index_name)
            WHERE NOT EXISTS (
                SELECT 1
                FROM pg_catalog.pg_class AS index_relation
                JOIN pg_catalog.pg_namespace AS namespace
                    ON namespace.oid = index_relation.relnamespace
                JOIN pg_catalog.pg_index AS index_record
                    ON index_record.indexrelid = index_relation.oid
                WHERE namespace.nspname = 'public'
                  AND index_relation.relname = required.index_name
                  AND index_record.indisvalid
            )
        ) AS ready
    ),
    runtime_membership_closure(role_name) AS (
        SELECT parent.rolname
        FROM pg_catalog.pg_roles member
        JOIN pg_catalog.pg_auth_members membership ON membership.member = member.oid
        JOIN pg_catalog.pg_roles parent ON parent.oid = membership.roleid
        WHERE member.rolname = current_user
        UNION
        SELECT parent.rolname
        FROM runtime_membership_closure closure
        JOIN pg_catalog.pg_roles member ON member.rolname = closure.role_name
        JOIN pg_catalog.pg_auth_members membership ON membership.member = member.oid
        JOIN pg_catalog.pg_roles parent ON parent.oid = membership.roleid
    ),
    membership_state AS (
        SELECT
            EXISTS (
                SELECT 1
                FROM pg_catalog.pg_roles member
                JOIN pg_catalog.pg_auth_members membership ON membership.member = member.oid
                JOIN pg_catalog.pg_roles parent ON parent.oid = membership.roleid
                WHERE member.rolname = current_user
                  AND parent.rolname = 'simsa_api_runtime'
                  AND NOT membership.admin_option
                  AND membership.inherit_option
                  AND NOT membership.set_option
            )
            AND (SELECT count(*) FROM runtime_membership_closure) = 1
            AND NOT EXISTS (
                SELECT 1 FROM runtime_membership_closure
                WHERE role_name <> 'simsa_api_runtime'
            )
            AND NOT pg_catalog.pg_has_role(current_user, 'simsa_migrator', 'MEMBER')
            AS ready
    ),
    privilege_state AS (
        SELECT
            has_schema_privilege(current_user, 'public', 'USAGE')
            AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
            AND has_table_privilege(current_user, 'public.users', 'SELECT')
            AND has_table_privilege(current_user, 'public.users', 'INSERT')
            AND has_table_privilege(current_user, 'public.users', 'UPDATE')
            AND has_table_privilege(current_user, 'public.users', 'DELETE')
            AND has_table_privilege(current_user, 'public.audit_log', 'INSERT')
            AND NOT has_table_privilege(current_user, 'public.audit_log', 'UPDATE')
            AND NOT has_table_privilege(current_user, 'public.audit_log', 'DELETE')
            AND has_table_privilege(current_user, 'public.file_fixity_jobs', 'SELECT')
            AND NOT has_table_privilege(current_user, 'public.file_fixity_jobs', 'INSERT')
            AND NOT has_table_privilege(current_user, 'public.file_fixity_jobs', 'UPDATE')
            AND NOT has_table_privilege(current_user, 'public.file_fixity_jobs', 'DELETE')
            AND has_table_privilege(current_user, 'public.arsip_terjaga_reports', 'SELECT')
            AND has_table_privilege(current_user, 'public.arsip_terjaga_reports', 'INSERT')
            AND has_table_privilege(current_user, 'public.arsip_terjaga_reports', 'UPDATE')
            AND NOT has_table_privilege(current_user, 'public.arsip_terjaga_reports', 'DELETE')
            AND NOT has_table_privilege(current_user, 'public.preservasi_track', 'UPDATE')
            AND NOT has_table_privilege(current_user, 'public.preservasi_track', 'DELETE')
            AND NOT has_table_privilege(current_user, 'public.final_object_orphans', 'SELECT')
            AND NOT has_table_privilege(current_user, 'public.final_object_orphans', 'UPDATE')
            AND NOT has_table_privilege(current_user, 'public.final_object_orphans', 'DELETE')
            AND NOT has_function_privilege(
                current_user,
                to_regprocedure(
                    'public.simsa_mark_final_object_reference_candidate(uuid,text,text,text,text,timestamp with time zone)'
                ),
                'EXECUTE'
            )
            AND has_function_privilege(
                current_user,
                to_regprocedure(
                    'public.simsa_reserve_api_final_object_candidate(uuid,text,uuid,timestamp with time zone)'
                ),
                'EXECUTE'
            )
            AND has_function_privilege(
                current_user,
                to_regprocedure(
                    'public.simsa_record_api_final_object_candidate(uuid,text,text,timestamp with time zone)'
                ),
                'EXECUTE'
            )
            AND has_function_privilege(
                current_user,
                to_regprocedure('public.simsa_mark_api_final_object_referenced(uuid,text,text)'),
                'EXECUTE'
            )
            -- Minor 3 (review final): 0046 REVOKE DELETE ON rangkaian_* FROM
            -- simsa_api_runtime (grants/0002); readiness memverifikasi role
            -- runtime yang sedang tersambung TIDAK punya DELETE, sama seperti
            -- diperiksa manual di runbook langkah 4.
            AND NOT has_table_privilege(current_user, 'public.rangkaian_surat', 'DELETE')
            AND NOT has_table_privilege(current_user, 'public.rangkaian_anggota', 'DELETE')
            AND NOT has_table_privilege(current_user, 'public.rangkaian_relasi', 'DELETE')
            AND NOT has_table_privilege(current_user, 'public.rangkaian_peserta', 'DELETE')
            AND NOT has_table_privilege(current_user, 'public.rangkaian_koreksi_berkas', 'DELETE')
            AS ready
    )
    SELECT column_state.ready
        AND constraint_state.ready
        AND trigger_state.ready
        AND index_state.ready
        AND membership_state.ready
        AND privilege_state.ready AS schema_ready
    FROM column_state, constraint_state, trigger_state, index_state, membership_state, privilege_state
`;

type RuntimeState = 'ready' | 'standby' | 'not_ready' | 'disabled';

export interface HeartbeatRow {
    worker: OperationalWorker;
    status: 'running' | 'degraded' | 'stopped';
    last_seen_at: Date | string;
    details: Record<string, unknown> | null;
}

export interface ReadinessDependencies {
    probeDatabase(signal: AbortSignal): Promise<void>;
    probeBlob(signal: AbortSignal): Promise<void>;
    probeEmbeddedScanner?(signal: AbortSignal): Promise<void>;
    readHeartbeats(signal: AbortSignal): Promise<HeartbeatRow[]>;
    now(): number;
}

async function withAbortableDatabaseClient<T>(
    signal: AbortSignal,
    operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
    // Pool acquisition has its own connectionTimeoutMillis. If our shorter
    // readiness deadline wins first, a connection acquired later is still
    // observed here and destroyed before it can return to the pool.
    const client = await pool.connect();
    let released = false;
    const release = (destroy = false) => {
        if (released) return;
        released = true;
        client.release(destroy);
    };
    const abort = () => release(true);
    signal.addEventListener('abort', abort, { once: true });
    let failed = false;
    try {
        if (signal.aborted) throw new Error('readiness database operation aborted');
        return await operation(client);
    } catch (error) {
        failed = true;
        throw error;
    } finally {
        signal.removeEventListener('abort', abort);
        release(signal.aborted || failed);
    }
}

const defaultDependencies: ReadinessDependencies = {
    async probeDatabase(signal) {
        const schemaReady = await withAbortableDatabaseClient(signal, async (client) => {
            // The runtime login intentionally cannot read the migration journal.
            // Validate the complete migration-0037 schema/constraint contract
            // instead of weakening least privilege for a timestamp probe.
            const result = await client.query<{ schema_ready: boolean }>(
                DATABASE_SCHEMA_READINESS_SQL,
            );
            return result.rows[0]?.schema_ready === true;
        });
        // Keep the reason private: timedProbe maps this to the stable public
        // probe_failed code while the server log retains the diagnostic.
        if (!schemaReady) throw new Error('database schema readiness contract failed');
    },
    async probeBlob(signal) {
        await blobStorageService.probeConnectivity({ abortSignal: signal });
    },
    async probeEmbeddedScanner(signal) {
        const { malwareScanWorker } = await import('./malware-scan.worker.js');
        await malwareScanWorker.healthCheck(signal);
    },
    async readHeartbeats(signal) {
        return withAbortableDatabaseClient(signal, async (client) => {
            const result = await client.query<HeartbeatRow>(`
                SELECT worker, status, last_seen_at, details
                FROM operational_heartbeats
                WHERE worker IN ('malware-scan', 'srikandi')
            `);
            return result.rows;
        });
    },
    now: Date.now,
};

async function timedProbe(
    dependency: 'database' | 'blob_storage' | 'malware_scanner' | 'worker_heartbeats',
    probe: (signal: AbortSignal) => Promise<void>,
    timeoutMs = 5_000,
) {
    const startedAt = Date.now();
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            probe(controller.signal),
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    controller.abort();
                    reject(new Error('probe timed out'));
                }, timeoutMs);
            }),
        ]);
        return { ready: true, latencyMs: Date.now() - startedAt };
    } catch (error) {
        log.error({ err: error, dependency }, 'Readiness dependency probe failed');
        return {
            ready: false,
            latencyMs: Date.now() - startedAt,
            reason: error instanceof Error && error.message === 'probe timed out'
                ? 'probe_timeout'
                : 'probe_failed',
        };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export function evaluateWorkerReadiness(
    rows: HeartbeatRow[],
    worker: OperationalWorker,
    required: boolean,
    staleAfterMs: number,
    now: number,
) {
    if (!required) return { required: false, state: 'disabled' as RuntimeState };
    const candidates = rows
        .filter((candidate) => candidate.worker === worker)
        .map((candidate) => ({
            ...candidate,
            seenAtMs: new Date(candidate.last_seen_at).getTime(),
        }))
        .sort((left, right) => right.seenAtMs - left.seenAtMs);
    if (candidates.length === 0) {
        return { required: true, state: 'not_ready' as RuntimeState, reason: 'heartbeat_missing' };
    }
    const live = candidates.find((candidate) => (
        candidate.status === 'running'
        && Number.isFinite(candidate.seenAtMs)
        && Math.max(0, now - candidate.seenAtMs) <= staleAfterMs
    ));
    const row = live || candidates[0];
    const lastSeenAt = row.seenAtMs;
    const ageMs = Number.isFinite(lastSeenAt) ? Math.max(0, now - lastSeenAt) : Number.POSITIVE_INFINITY;
    const ready = row.status === 'running' && ageMs <= staleAfterMs;
    return {
        required: true,
        state: ready ? 'ready' as RuntimeState : 'not_ready' as RuntimeState,
        status: row.status,
        ageMs,
        details: row.details || {},
        ...(!ready ? { reason: ageMs > staleAfterMs ? 'heartbeat_stale' : `worker_${row.status}` } : {}),
    };
}

/**
 * Vercel Cron wakes the scanner every four hours (±59 min, backend/vercel.json),
 * so standby that outlasts eight hours means wakes are not reaching the worker
 * (a rejected dispatch publishes no heartbeat): report it as a fault.
 */
const ON_DEMAND_STANDBY_WINDOW_MS = 8 * 3_600_000;

/**
 * Verified definitions live only in the /tmp of the instance that refreshed
 * them, so the 24-hour lease lapses on an idle day and a superseded deployment
 * may have recorded the newest (failed) run. Neither is a fault of this
 * deployment: report `standby` (served, scanner refreshes on its next run).
 * A failed run of this deployment, or no run at all, stays `not_ready`.
 */
export function evaluateOnDemandMalwareReadiness(rows: HeartbeatRow[], now: number, deploymentId = vercelDeploymentId()) {
    const candidates = rows.filter(row => row.worker === 'malware-scan')
        .sort((left, right) => new Date(right.last_seen_at).getTime() - new Date(left.last_seen_at).getTime());
    const row = candidates[0];
    const seen = row ? new Date(row.last_seen_at).getTime() : NaN;
    const proof = row?.details?.engineEvidence;
    const onDemand = row?.details?.runtime === 'on-demand' && Number.isFinite(seen) && seen <= now;
    const lastSeenAt = onDemand ? new Date(seen).toISOString() : undefined;
    if (onDemand && row.status === 'running' && isCurrentMalwareEngineEvidence(proof, now)
        && Date.parse(proof.definitionsVerifiedAt) <= seen) {
        return { required: true, state: 'ready' as RuntimeState, runtime: 'on-demand',
            lastSeenAt, definitionsExpiresAt: proof.definitionsExpiresAt };
    }
    if (onDemand && deploymentId && row.details?.deploymentId !== deploymentId
        && now - seen <= ON_DEMAND_STANDBY_WINDOW_MS) {
        return { required: true, state: 'standby' as RuntimeState, reason: 'awaiting_first_run_on_deployment',
            runtime: 'on-demand', lastSeenAt };
    }
    // A structurally valid proof judged just before its own expiry: lapsed, not forged.
    const expires = Date.parse(String((proof as Partial<MalwareEngineEvidence> | undefined)?.definitionsExpiresAt));
    if (onDemand && row.status === 'running' && Number.isFinite(expires) && expires <= now
        && now - expires <= ON_DEMAND_STANDBY_WINDOW_MS && isCurrentMalwareEngineEvidence(proof, expires - 1)
        && Date.parse(proof.definitionsVerifiedAt) <= seen) {
        return { required: true, state: 'standby' as RuntimeState, reason: 'definitions_lease_expired',
            runtime: 'on-demand', lastSeenAt, definitionsExpiresAt: proof.definitionsExpiresAt };
    }
    return { required: true, state: 'not_ready' as RuntimeState,
        reason: onDemand && row.status === 'degraded' ? 'on_demand_refresh_failed' : 'on_demand_verification_missing_or_expired' };
}

export async function collectReadiness(
    dependencies: ReadinessDependencies = defaultDependencies,
) {
    const blobConfiguration = getObjectStorageConfigurationStatus();
    const emailConfiguration = getEmailConfigurationStatus();
    const srikandiConfiguration = getSrikandiConfigurationStatus();
    const cloud = buildCloudPlatformConfig();
    const storageDisabled = cloud.storageProvider === 'disabled';
    const disabledStorageValid = !storageDisabled || (cloud.validationErrors.length === 0
        && malwareScanConfig.mode === 'disabled' && !malwareScanConfig.workerEnabled);

    const embeddedScannerRequired = !storageDisabled && malwareScanConfig.mode === 'clamav'
        && malwareScanConfig.workerEnabled
        && malwareScanConfig.worker.runtime === 'embedded';
    let heartbeatRows: HeartbeatRow[] = [];
    const [database, blobStorage, embeddedScanner, heartbeatRuntime] = await Promise.all([
        timedProbe('database', dependencies.probeDatabase),
        blobConfiguration.configured && blobConfiguration.ready
            ? timedProbe('blob_storage', dependencies.probeBlob)
            : Promise.resolve({
                ready: !blobConfiguration.required,
                skipped: true,
                ...(blobConfiguration.required && !blobConfiguration.ready
                    ? { reason: 'configuration_invalid' }
                    : {}),
            }),
        embeddedScannerRequired
            ? timedProbe(
                'malware_scanner',
                dependencies.probeEmbeddedScanner || defaultDependencies.probeEmbeddedScanner!,
            )
            : Promise.resolve({ ready: true, skipped: true }),
        storageDisabled && !srikandiConfig.enabled
            ? Promise.resolve({ ready: true, skipped: true }) : timedProbe('worker_heartbeats', async (signal) => {
            const rows = await dependencies.readHeartbeats(signal);
            // A non-cooperative injected dependency may settle after timeout;
            // never let that late result mutate the readiness snapshot.
            if (!signal.aborted) heartbeatRows = rows;
        }),
    ]);

    const heartbeatError = heartbeatRuntime.ready
        ? null
        : ('reason' in heartbeatRuntime && heartbeatRuntime.reason) || 'heartbeat query failed';

    const malwareRequired = !storageDisabled && malwareScanConfig.mode === 'clamav'
        && malwareScanConfig.workerEnabled
        && ['external', 'on-demand'].includes(malwareScanConfig.worker.runtime);
    const malwareWorker = heartbeatError && malwareRequired
        ? { required: true, state: 'not_ready' as RuntimeState, reason: 'heartbeat_query_failed' }
        : malwareRequired && malwareScanConfig.worker.runtime === 'on-demand'
            ? evaluateOnDemandMalwareReadiness(heartbeatRows, dependencies.now())
        : evaluateWorkerReadiness(
            heartbeatRows,
            'malware-scan',
            malwareRequired,
            Math.max(60_000, malwareScanConfig.worker.intervalMs * 4),
            dependencies.now(),
        );
    const srikandiWorker = heartbeatError && srikandiConfig.enabled
        ? { required: true, state: 'not_ready' as RuntimeState, reason: 'heartbeat_query_failed' }
        : evaluateWorkerReadiness(
            heartbeatRows,
            'srikandi',
            srikandiConfig.enabled,
            Math.max(60_000, srikandiConfig.workerPollMs * 6),
            dependencies.now(),
        );

    const requiredReady = database.ready && disabledStorageValid
        && (!blobConfiguration.required || blobConfiguration.ready)
        && blobStorage.ready
        && embeddedScanner.ready
        && malwareWorker.state !== 'not_ready'
        && srikandiWorker.state !== 'not_ready';
    const optionalConfigurationInvalid = emailConfiguration.validationErrors.length > 0
        || srikandiConfiguration.validationErrors.length > 0;
    // Uploads stay quarantined until a scan proves them; a standby scanner only
    // delays that proof, so the API keeps serving and reports itself degraded.
    const degraded = optionalConfigurationInvalid || malwareWorker.state === 'standby';

    return {
        status: requiredReady ? (degraded ? 'degraded' : 'ready') : 'not_ready',
        timestamp: new Date(dependencies.now()).toISOString(),
        dependencies: {
            database,
            blobStorage: { ...blobConfiguration, runtime: blobStorage },
            malwareScanner: malwareScanConfig.mode === 'disabled'
                ? { state: 'disabled', runtime: embeddedScanner }
                : malwareScanConfig.worker.runtime === 'external'
                    ? { state: 'delegated_to_worker' }
                    : malwareScanConfig.worker.runtime === 'on-demand'
                        ? { state: 'on_demand', runtime: malwareWorker }
                    : { state: embeddedScanner.ready ? 'ready' : 'not_ready', runtime: embeddedScanner },
            malwareWorker,
            srikandiWorker,
            email: emailConfiguration,
            srikandi: srikandiConfiguration,
        },
    };
}

// The Blob probe is a list(), an advanced operation capped at 2,000 per 30 days
// on Vercel Hobby. Served readiness (monitoring page every 60 s, scanner wake,
// hourly monitor) reuses a passed probe for ten minutes; a failure never is.
const BLOB_PROBE_REUSE_MS = 10 * 60_000;
const SCHEMA_PROBE_REUSE_MS = 10 * 60_000;
let blobProbeReusableUntil = 0;
let schemaProbeReusableUntil = 0;
const servingDependencies: ReadinessDependencies = {
    ...defaultDependencies,
    async probeDatabase(signal) {
        if (Date.now() < schemaProbeReusableUntil) {
            try {
                await withAbortableDatabaseClient(signal, async (client) => {
                    await client.query('SELECT 1');
                });
                return;
            } catch (error) {
                schemaProbeReusableUntil = 0;
                throw error;
            }
        }
        await defaultDependencies.probeDatabase(signal);
        if (!signal.aborted) schemaProbeReusableUntil = Date.now() + SCHEMA_PROBE_REUSE_MS;
    },
    async probeBlob(signal) {
        if (Date.now() < blobProbeReusableUntil) return;
        await defaultDependencies.probeBlob(signal);
        if (!signal.aborted) blobProbeReusableUntil = Date.now() + BLOB_PROBE_REUSE_MS;
    },
};

let cachedReadiness: Awaited<ReturnType<typeof collectReadiness>> | null = null;
let cachedUntil = 0;
let readinessInFlight: Promise<Awaited<ReturnType<typeof collectReadiness>>> | null = null;

/** Coalesce load-balancer probes so they cannot amplify database/Blob traffic. */
export async function getReadiness(): Promise<Awaited<ReturnType<typeof collectReadiness>>> {
    const now = Date.now();
    if (cachedReadiness && now < cachedUntil) return cachedReadiness;
    if (readinessInFlight) return readinessInFlight;

    readinessInFlight = collectReadiness(servingDependencies).then((result) => {
        cachedReadiness = result;
        cachedUntil = Date.now() + 5_000;
        return result;
    }).finally(() => {
        readinessInFlight = null;
    });
    return readinessInFlight;
}
