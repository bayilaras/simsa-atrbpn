import { describe, expect, it } from 'vitest';
import { createArsipTerjagaSchema, updateArsipTerjagaSchema } from '../validators/schemas';

const base = { arsipId: '11111111-1111-4111-8111-111111111111', unitKerjaId: 'ditjen', kategoriTerjaga: 'kepulauan' };
describe('terjaga reporting cannot be asserted through metadata', () => {
    it.each(['statusKepatuhan', 'statusPelaporan', 'nomorLaporanANRI', 'tanggalPelaporan'])(
        'rejects direct creation/update of %s', (field) => {
            const values: Record<string, string> = { statusKepatuhan: 'patuh', statusPelaporan: 'terverifikasi', nomorLaporanANRI: '123', tanggalPelaporan: '2026-09-11' };
            expect(createArsipTerjagaSchema.safeParse({ ...base, [field]: values[field] }).success).toBe(false);
            expect(updateArsipTerjagaSchema.safeParse({ catatan: 'Catatan', [field]: values[field] }).success).toBe(false);
        },
    );
    it('keeps metadata updates free of system-state defaults', () => {
        expect(updateArsipTerjagaSchema.parse({ catatan: 'Catatan' })).toEqual({ catatan: 'Catatan' });
    });
    it('treats blank optional inputs as not provided when a designation is created', () => {
        const parsed = createArsipTerjagaSchema.parse({
            ...base, dasarHukum: '', uraianIsi: '   ', tanggalPenetapan: '', tanggalReviewSelanjutnya: '', catatan: '',
        });
        for (const field of ['dasarHukum', 'uraianIsi', 'tanggalPenetapan', 'tanggalReviewSelanjutnya', 'catatan'] as const) {
            expect(parsed[field]).toBeUndefined();
        }
        expect(parsed.periodePelaporanHari).toBe(365);
    });
    it('lets an update clear optional metadata with null and still validates what is filled in', () => {
        const cleared = { dasarHukum: null, uraianIsi: null, tanggalPenetapan: null, tanggalReviewSelanjutnya: null, catatan: null };
        expect(updateArsipTerjagaSchema.parse(cleared)).toEqual(cleared);
        expect(updateArsipTerjagaSchema.parse({ tanggalReviewSelanjutnya: '2027-12-01' })).toEqual({ tanggalReviewSelanjutnya: '2027-12-01' });
        expect(updateArsipTerjagaSchema.safeParse({ tanggalReviewSelanjutnya: '01-12-2027' }).success).toBe(false);
        expect(updateArsipTerjagaSchema.safeParse({ catatan: 'c'.repeat(2001) }).success).toBe(false);
        expect(updateArsipTerjagaSchema.safeParse({ periodePelaporanHari: null }).success).toBe(false);
        expect(updateArsipTerjagaSchema.safeParse({ kategoriTerjaga: null }).success).toBe(false);
    });
    it.each(['kepulauan', 'perjanjian_internasional', 'masalah_strategis'])('accepts the ATR/BPN category %s', kategoriTerjaga => {
        expect(createArsipTerjagaSchema.safeParse({ ...base, kategoriTerjaga }).success).toBe(true);
        expect(updateArsipTerjagaSchema.safeParse({ kategoriTerjaga }).success).toBe(true);
    });
    it.each(['kekayaan_negara', 'hak_keperdataan', 'pertanahan', 'batas_wilayah'])('rejects new legacy assignments of %s', kategoriTerjaga => {
        expect(createArsipTerjagaSchema.safeParse({ ...base, kategoriTerjaga }).success).toBe(false);
        expect(updateArsipTerjagaSchema.safeParse({ kategoriTerjaga }).success).toBe(false);
    });
});
