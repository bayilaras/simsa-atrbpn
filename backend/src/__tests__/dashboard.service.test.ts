import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { jakartaYearMonth } from '../utils/jakarta-date';

// ─── Chainable DB Mock ───
const resultQueue: any[] = [];
function enqueue(...results: any[]) { resultQueue.push(...results); }

const mockChain: any = new Proxy({}, {
    get(_target, prop) {
        if (prop === 'then') {
            const val = resultQueue.shift() ?? [];
            return (resolve: any) => resolve(val);
        }
        return (..._args: any[]) => mockChain;
    },
});

const mockDb = {
    select: (..._a: any[]) => mockChain,
    insert: (..._a: any[]) => mockChain,
    update: (..._a: any[]) => mockChain,
    delete: (..._a: any[]) => mockChain,
};

vi.mock('../config/database', () => ({ db: mockDb }));

const { arsipService } = await import('../services/arsip.service');
const canonicalEvaluationSpy = vi.spyOn(arsipService, 'evaluateCanonicalRetention');
const { dashboardService } = await import('../services/dashboard.service');

describe('DashboardService', () => {
    beforeEach(() => {
        resultQueue.length = 0;
        canonicalEvaluationSpy.mockImplementation((row: any) => {
            const isManual = row.retensiAktif === null && row.retensiInaktif === null;
            const hasCachedExpiryForTest = Boolean(row.tanggalKadaluarsa);
            const tenDaysFromNow = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
                .toISOString().slice(0, 10);
            const expiry = isManual ? null
                : hasCachedExpiryForTest ? tenDaysFromNow
                    : row.retentionTriggerDate?.startsWith('2000') ? '2002-01-01' : '2092-01-01';
            const status = isManual ? 'aktif'
                : row.retentionTriggerDate?.startsWith('2000') ? 'kadaluarsa' : 'aktif';
            return {
                verified: true,
                blockReason: null,
                calculationEligible: !isManual,
                calculationBlockReason: isManual ? 'memerlukan penilaian manusia' : null,
                normalizedRetention: {
                    activeMonths: isManual ? null : 12,
                    inactiveMonths: isManual ? null : 12,
                    calculationMode: isManual ? 'manual' : 'duration',
                    dispositionCode: isManual ? 'manual_review' : 'musnah',
                },
                dates: {
                    tanggalAktifBerakhir: expiry,
                    tanggalInaktifBerakhir: expiry,
                    tanggalKadaluarsa: expiry,
                },
                effectiveDispositionCode: isManual ? null : 'musnah',
                status,
            } as any;
        });
    });

    describe('getStats', () => {
        beforeEach(() => {
            vi.spyOn(arsipService, 'getExpiring').mockResolvedValue([]);
        });
        afterEach(() => { vi.mocked(arsipService.getExpiring).mockRestore(); });

        it('should return dashboard stats object', async () => {
            // Bulan berjalan menurut WIB, sama dengan layanan (UTC bisa masih bulan sebelumnya).
            const { month } = jakartaYearMonth();
            enqueue([{ count: 50 }]);   // totalMasuk
            enqueue([{ count: 30 }]);   // totalKeluar
            enqueue([{ total: 25, masuk: 15, keluar: 10 }]);
            enqueue([{ month, count: 8 }]);
            enqueue([{ month, count: 4 }]);
            enqueue([]);                 // masuk status breakdown
            enqueue([]);                 // keluar status breakdown

            const result = await dashboardService.getStats();
            expect(result).toMatchObject({ totalMasuk: 50, totalKeluar: 30,
                totalArsip: 25, arsipMasuk: 15, arsipKeluar: 10,
                masukBulanIni: 8, keluarBulanIni: 4 });
            expect(result).toHaveProperty('monthlyTrend');
            expect(result).not.toHaveProperty('segmenKadaluarsa');
            expect(arsipService.getExpiring).not.toHaveBeenCalled();
        });

        it('should accept optional unitKerjaId filter', async () => {
            // Same mock pattern, filtered by unitKerjaId
            for (let i = 0; i < 7; i++) {
                enqueue(i < 2 ? [{ count: 0 }] : []);
            }

            const result = await dashboardService.getStats('ditjen');
            expect(result).toHaveProperty('totalMasuk');
            expect(result.totalMasuk).toBe(0);
        });

        it('should accept optional tahun parameter', async () => {
            for (let i = 0; i < 7; i++) {
                enqueue(i < 2 ? [{ count: 0 }] : []);
            }

            const result = await dashboardService.getStats(null, 2024);
            expect(result).toHaveProperty('totalMasuk');
        });
    });

    describe('getRecentActivity', () => {
        it('should return an array of recent activities sorted newest first', async () => {
            const older = new Date('2026-03-01T08:00:00Z');
            const newer = new Date('2026-03-02T09:00:00Z');
            enqueue([{ id: '1', type: 'masuk', nomorSurat: 'SM-1', perihal: 'Masuk', createdAt: older }]);
            enqueue([{ id: '2', type: 'keluar', nomorSurat: 'SK-2', perihal: 'Keluar', createdAt: newer }]);

            const result = await dashboardService.getRecentActivity();
            expect(result).toHaveLength(2);
            expect(result.map(item => item.id)).toEqual(['2', '1']);
            expect(result[0]).toMatchObject({ id: '2', type: 'keluar', nomorSurat: 'SK-2' });
        });

        it('should enforce limit parameter across merged masuk and keluar rows', async () => {
            enqueue([
                { id: 'm1', type: 'masuk', createdAt: new Date('2026-03-05T00:00:00Z') },
                { id: 'm2', type: 'masuk', createdAt: new Date('2026-03-03T00:00:00Z') },
            ]);
            enqueue([
                { id: 'k1', type: 'keluar', createdAt: new Date('2026-03-04T00:00:00Z') },
            ]);

            const result = await dashboardService.getRecentActivity(null, 2);
            expect(result.map(item => item.id)).toEqual(['m1', 'k1']);
        });

        it('should accept unitKerjaId filter and return scoped rows', async () => {
            enqueue([{ id: 'm-unit', type: 'masuk', createdAt: new Date('2026-03-01T00:00:00Z') }]);
            enqueue([]);

            const result = await dashboardService.getRecentActivity('ditjen');
            expect(result).toEqual([
                expect.objectContaining({ id: 'm-unit', type: 'masuk' }),
            ]);
        });
    });

    describe('getExpiringArchives', () => {
        it('should return expiring archives with computed daysLeft', async () => {
            enqueue([
                { id: 'arsip-1', tanggalKadaluarsa: '2090-06-01', retentionTriggerDate: '2089-06-01', legalHold: false },
            ]);

            const result = await dashboardService.getExpiringArchives();
            expect(result).toHaveLength(1);
            expect(result[0]).toMatchObject({ id: 'arsip-1' });
            expect(result[0].tanggalKadaluarsa).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(typeof result[0].daysLeft).toBe('number');
            expect(result[0].daysLeft).toBeGreaterThan(0);
        });

        it('should accept daysAhead parameter and cap output at 10 rows', async () => {
            enqueue(Array.from({ length: 12 }, (_, idx) => ({
                id: `arsip-${idx + 1}`,
                tanggalKadaluarsa: '2090-06-01',
                retentionTriggerDate: '2089-06-01',
                legalHold: false,
            })));

            const result = await dashboardService.getExpiringArchives(null, 90);
            expect(result).toHaveLength(10);
            expect(result[0].id).toBe('arsip-1');
            expect(result[9].id).toBe('arsip-10');
        });

        it('should return empty array when no expiring archives', async () => {
            enqueue([]);

            const result = await dashboardService.getExpiringArchives();
            expect(result).toHaveLength(0);
        });

        it('should exclude held and missing-trigger records defensively', async () => {
            enqueue([
                { id: 'eligible', tanggalKadaluarsa: '2090-06-01', retentionTriggerDate: '2089-06-01', legalHold: false },
                { id: 'held', tanggalKadaluarsa: '2090-06-01', retentionTriggerDate: '2089-06-01', legalHold: true },
                { id: 'missing-trigger', tanggalKadaluarsa: '2090-06-01', retentionTriggerDate: null, legalHold: false },
            ]);

            const result = await dashboardService.getExpiringArchives();
            expect(result.map(item => item.id)).toEqual(['eligible']);
        });
    });

    describe('getUnitKerjaComparison', () => {
        it('fails closed to an empty array when allowRelatedUnits is false and unitKerjaId is missing', async () => {
            const result = await dashboardService.getUnitKerjaComparison();
            expect(result).toEqual([]);
        });

        it('should return aggregated comparison data for all units when allowRelatedUnits is true', async () => {
            const units = [
                { id: 'ditjen', name: 'Ditjen PTPP', parentId: null },
                { id: 'sesditjen', name: 'Sesditjen', parentId: 'ditjen' },
            ];
            enqueue(units); // allUnits
            enqueue(units); // unitNames
            enqueue([{ unitId: 'ditjen', count: 10 }, { unitId: 'sesditjen', count: 8 }]); // masukCounts
            enqueue([{ unitId: 'ditjen', count: 5 }, { unitId: 'sesditjen', count: 4 }]);  // keluarCounts
            enqueue([{ unitId: 'ditjen', count: 3 }, { unitId: 'sesditjen', count: 2 }]);  // arsipCounts

            const result = await dashboardService.getUnitKerjaComparison(null, 2026, null, true);
            expect(result).toEqual([
                { name: 'Ditjen PTPP', masuk: 10, keluar: 5, arsip: 3 },
                { name: 'Sesditjen', masuk: 8, keluar: 4, arsip: 2 },
            ]);
        });

        it('should return scoped comparison data for a single unitKerjaId', async () => {
            enqueue([{ id: 'ditjen', name: 'Ditjen PTPP' }]);
            enqueue([{ unitId: 'ditjen', count: 10 }]);
            enqueue([{ unitId: 'ditjen', count: 5 }]);
            enqueue([{ unitId: 'ditjen', count: 3 }]);

            const result = await dashboardService.getUnitKerjaComparison('ditjen', 2026);
            expect(result).toEqual([
                { name: 'Ditjen PTPP', masuk: 10, keluar: 5, arsip: 3 },
            ]);
        });
    });

    describe('getWidgetData retention lifecycle', () => {
        it('uses explicit triggers and excludes held/missing-trigger records from lifecycle statuses', async () => {
            canonicalEvaluationSpy.mockClear();
            // Held (event-3) and missing-trigger records are counted in SQL only.
            enqueue([{ total: 5, held: 1, missingTrigger: 1, unverifiedRules: 0 }]); // lifecycle counters
            enqueue([
                { currentRetentionTriggerEventId: 'event-1', retentionTriggerDate: '2090-01-01', retensiAktif: '1 tahun', retensiInaktif: '1 tahun', legalHold: false, ruleProvenanceStatus: 'verified' },
                { currentRetentionTriggerEventId: 'event-2', retentionTriggerDate: '2000-01-01', retensiAktif: '1 tahun', retensiInaktif: '1 tahun', legalHold: false, ruleProvenanceStatus: 'verified' },
                { currentRetentionTriggerEventId: 'event-4', retentionTriggerDate: '2026-01-01', retensiAktif: null, retensiInaktif: null, legalHold: false, ruleProvenanceStatus: 'verified' },
            ]); // evaluable lifecycle evidence
            enqueue([]); // storage
            enqueue([{ count: 0 }]); // lending borrowed
            enqueue([{ count: 0 }]); // lending overdue
            enqueue([]); // penyusutan statuses
            enqueue([{ count: 0 }]); // vital unprotected
            enqueue([]); // terjaga reporting stages
            enqueue([{ count: 0 }]); // vital total
            enqueue([]); // media breakdown

            const result = await dashboardService.getWidgetData('u1');
            expect(result.archiveLifecycle).toMatchObject({
                aktif: 1,
                inaktif: 0,
                kadaluarsa: 1,
                belumDitentukan: 1,
                held: 1,
                missingTrigger: 1,
                manualReview: 1,
                unverifiedRules: 0,
                total: 5,
            });
            expect(canonicalEvaluationSpy).toHaveBeenCalledTimes(3);
        });
    });
});
