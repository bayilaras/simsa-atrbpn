import { describe, expect, it } from 'vitest';
import { resolveSuratCalendar } from '../utils/surat-numbering.js';

describe('surat numbering calendar contract', () => {
    it('uses the letter date when no explicit year is supplied', () => {
        expect(resolveSuratCalendar({ tanggalSurat: '2026-03-17' })).toEqual({
            tahun: 2026,
            bulan: 3,
        });
    });

    it('falls back to the Jakarta calendar when no letter date is supplied', () => {
        // 31 Dec 20:00 UTC = 1 Jan 03:00 WIB; the server clock runs in UTC.
        const tzAsli = process.env.TZ;
        process.env.TZ = 'UTC';
        try {
            expect(resolveSuratCalendar({}, new Date('2026-12-31T20:00:00.000Z'))).toEqual({
                tahun: 2027,
                bulan: 1,
            });
        } finally {
            if (tzAsli === undefined) delete process.env.TZ; else process.env.TZ = tzAsli;
        }
    });

    it('rejects a year that disagrees with the letter date', () => {
        expect(() => resolveSuratCalendar({
            tahun: 2025,
            tanggalSurat: '2026-03-17',
        })).toThrow('Tahun penomoran harus sama');
    });

    it('rejects a calendar date that only JavaScript normalization would accept', () => {
        expect(() => resolveSuratCalendar({ tanggalSurat: '2026-02-31' }))
            .toThrow('Tanggal surat tidak valid');
    });
});
