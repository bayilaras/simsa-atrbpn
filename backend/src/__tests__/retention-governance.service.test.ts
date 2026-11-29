import { describe, expect, it } from 'vitest';
import {
    canonicalSha256,
    derivePermanentTransferStatus,
    appraisalCaseTypeAllowed,
    evidenceAttachmentId,
    isEligibleEvidenceAttachment,
    isEligiblePermanentTransferAttachment,
    validateItemOutcomeHierarchy,
} from '../services/retention-governance.service';

describe('retention governance deterministic helpers', () => {
    it('hashes object keys canonically for immutable decision snapshots', () => {
        expect(canonicalSha256({ b: 2, a: { y: 2, x: 1 } }))
            .toBe(canonicalSha256({ a: { x: 1, y: 2 }, b: 2 }));
        expect(canonicalSha256({ a: 1 })).not.toBe(canonicalSha256({ a: 2 }));
    });

    it('derives permanent transfer status only from append-only events', () => {
        expect(derivePermanentTransferStatus([])).toBe('draft');
        expect(derivePermanentTransferStatus(['handover'])).toBe('handed_over');
        expect(derivePermanentTransferStatus(['handover', 'acknowledgement']))
            .toBe('acknowledged');
        expect(derivePermanentTransferStatus([], ['pending'])).toBe('cancellation_pending');
        expect(derivePermanentTransferStatus([], ['rejected'])).toBe('draft');
        expect(derivePermanentTransferStatus([], ['approved'])).toBe('cancelled');
    });

    it('allows Permanen exceptions in a Musnah series but blocks downgrades', () => {
        expect(() => validateItemOutcomeHierarchy('musnah', [
            { outcome: 'permanen' },
        ])).not.toThrow();
        expect(() => validateItemOutcomeHierarchy('permanen', [
            { outcome: 'musnah' },
        ])).toThrow(/tidak dapat diturunkan/i);
    });

    it('accepts only manifest-bound clean private attachments with verified fixity', () => {
        const metadata = {
            entityType: 'arsip',
            entityId: 'archive-1',
            storageAccess: 'private',
            sha256: 'a'.repeat(64),
            integrityStatus: 'verified',
            malwareScanStatus: 'clean',
            lastFixityCheckAt: new Date(),
            fileUrl: 'https://example.private.blob.vercel-storage.com/archive.pdf',
        };
        expect(isEligiblePermanentTransferAttachment(
            metadata,
            'a'.repeat(64),
            ['archive-1'],
        )).toBe(true);
        expect(isEligiblePermanentTransferAttachment(
            { ...metadata, malwareScanStatus: 'not_scanned' },
            'a'.repeat(64),
            ['archive-1'],
        )).toBe(false);
        expect(isEligiblePermanentTransferAttachment(
            metadata,
            'b'.repeat(64),
            ['archive-1'],
        )).toBe(false);
        expect(isEligiblePermanentTransferAttachment(
            metadata,
            'a'.repeat(64),
            ['archive-2'],
        )).toBe(false);
    });
});

describe('jenis kasus appraisal mengikuti aturan JRA arsip', () => {
    const tegas = { calculationMode: 'duration', dispositionCode: 'musnah' };
    it.each([
        ['jra_manual', { calculationMode: 'manual', dispositionCode: 'manual_review' }, true],
        ['jra_manual', tegas, false],
        ['dinilai_kembali', { calculationMode: 'duration', dispositionCode: 'dinilai_kembali' }, true],
        ['dinilai_kembali', { calculationMode: 'manual', dispositionCode: 'manual_review' }, true],
        ['dinilai_kembali', tegas, false],
        ['dinilai_kembali', { calculationMode: 'duration', dispositionCode: 'permanen' }, false],
        // Changing a firm outcome stays possible, but only as a labelled exception.
        ['conditional_exception', tegas, true],
        ['conditional_exception', { calculationMode: 'duration', dispositionCode: 'permanen' }, true],
    ] as const)('%s pada JRA %j: %s', (caseType, retention, boleh) => {
        expect(appraisalCaseTypeAllowed(caseType, retention)).toBe(boleh);
    });

    it('menolak bila aturan pada snapshot tidak terbaca', () => {
        expect(appraisalCaseTypeAllowed('dinilai_kembali', null)).toBe(false);
        expect(appraisalCaseTypeAllowed('jra_manual', { calculationMode: 7 })).toBe(false);
    });
});

describe('lampiran bukti retensi dan appraisal', () => {
    const lampiran = {
        entityType: 'arsip', entityId: 'archive-1', storageAccess: 'private', sha256: 'a'.repeat(64),
        integrityStatus: 'verified', malwareScanStatus: 'clean', lastFixityCheckAt: null,
        fileUrl: 'https://example.private.blob.vercel-storage.com/bukti.pdf',
    };

    it('menerima lampiran bersih milik arsip itu dengan hash yang sama, tanpa menunggu fixity terjadwal', () => {
        expect(isEligibleEvidenceAttachment(lampiran, 'A'.repeat(64), 'archive-1')).toBe(true);
    });

    it.each([
        ['hash berbeda', lampiran, 'b'.repeat(64), 'archive-1'],
        ['milik arsip lain', lampiran, 'a'.repeat(64), 'archive-2'],
        ['bukan lampiran arsip', { ...lampiran, entityType: 'surat_masuk' }, 'a'.repeat(64), 'archive-1'],
        ['belum dipindai', { ...lampiran, malwareScanStatus: 'not_scanned' }, 'a'.repeat(64), 'archive-1'],
        ['tidak ada', null, 'a'.repeat(64), 'archive-1'],
    ])('menolak lampiran %s', (_kasus, berkas, sha, arsipId) => {
        expect(isEligibleEvidenceAttachment(berkas as any, sha, arsipId)).toBe(false);
    });

    it('hanya lokator attachment: yang diperiksa terhadap lampiran; HTTPS dan URN tetap hash yang dinyatakan', () => {
        expect(evidenceAttachmentId('attachment:12345678-1234-4123-8123-123456789abc')).toBe('12345678-1234-4123-8123-123456789abc');
        expect(evidenceAttachmentId('ATTACHMENT:12345678-1234-4123-8123-123456789ABC')).toBe('12345678-1234-4123-8123-123456789abc');
        expect(evidenceAttachmentId('https://jdih.example.test/sk.pdf')).toBeNull();
        expect(evidenceAttachmentId('urn:sk:2026:1')).toBeNull();
        expect(() => evidenceAttachmentId('attachment:bukan-uuid')).toThrow(/attachment:<UUID>/);
    });
});
