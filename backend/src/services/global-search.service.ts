import { db } from '../config/database';
import { suratMasuk, suratKeluar, arsip, dosir } from '../db/schema';
import { sql, or, ilike, desc, and, eq, isNull, inArray, type AnyColumn } from 'drizzle-orm';
import { bacaArsipSql, klasifikasiInSql, type PenggunaVisibilitas } from './access/visibility-spec';
import { escapeLike, LIKE_ESCAPE } from '../utils/nomor-surat';

export interface GlobalSearchParams {
    query: string;
    unitKerjaId?: string;
    modules?: ('surat_masuk' | 'surat_keluar' | 'arsip' | 'dosir')[];
    tahun?: number;
    limit?: number;
    page?: number;
    /** null means all classes (super_admin); [] fails closed. */
    securityClassifications?: string[] | null;
    /**
     * false skips the per-module count(*) queries (search suggestions only need
     * the first rows); counts then hold the number of rows fetched.
     */
    withCounts?: boolean;
}

export interface GlobalSearchResult {
    type: 'surat_masuk' | 'surat_keluar' | 'arsip' | 'dosir';
    id: string;
    title: string;
    subtitle: string;
    excerpt: string;
    matchedIn: string[];
    createdAt: Date;
    metadata: Record<string, any>;
}

export interface GlobalSearchResponse {
    results: GlobalSearchResult[];
    counts: {
        surat_masuk: number;
        surat_keluar: number;
        arsip: number;
        dosir: number;
        total: number;
    };
    pagination: {
        page: number;
        limit: number;
        total: number;
        /** Masih ada hasil sesudah halaman ini dalam jangkauan MAX_SCAN. */
        hasMore: boolean;
    };
}

interface ModuleSearchResult {
    items: GlobalSearchResult[];
    total: number;
}

// Urutan tiap modul memakai waktu input sampai milidetik, sama dengan Date di
// penggabungan JavaScript; sisa mikrodetik tidak ikut agar pengikat id
// menentukan urutan yang sama di basis data dan di penggabungan.
const terbaruDulu = (createdAt: AnyColumn) => desc(sql`date_trunc('milliseconds', ${createdAt})`);

// Pengikat urutan untuk hasil berwaktu input sama dari modul berbeda.
const URUTAN_JENIS: Record<GlobalSearchResult['type'], number> = { surat_masuk: 0, surat_keluar: 1, arsip: 2, dosir: 3 };

class GlobalSearchService {
    private readonly DEFAULT_LIMIT = 20;
    private readonly MAX_LIMIT = 100;
    private readonly MAX_TERMS = 8;
    // Upper bound on rows pulled per module before merging; caps the cost of deep paging
    private readonly MAX_SCAN = 1000;

    private arsipClassificationCondition(classes: string[] | null | undefined) {
        if (classes === undefined || classes === null) return undefined;
        if (classes.length === 0) return sql`false`;
        return inArray(
            sql<string>`lower(coalesce(${arsip.klasifikasiKeamanan}, 'biasa'))`,
            classes,
        );
    }

    private suratMasukClassificationCondition(classes: string[] | null | undefined) {
        return klasifikasiInSql(suratMasuk.sifatSurat, classes);
    }

    /**
     * Search across all modules
     */
    async search(params: GlobalSearchParams): Promise<GlobalSearchResponse> {
        const {
            query,
            unitKerjaId,
            modules = ['surat_masuk', 'surat_keluar', 'arsip', 'dosir'],
            tahun,
            limit = this.DEFAULT_LIMIT,
            page = 1,
            securityClassifications,
            withCounts = true,
        } = params;

        if (!query || query.trim().length < 2) {
            return this.emptyResponse();
        }

        const searchTerms = this.extractSearchTerms(query);
        // Without a word the module queries would carry no text predicate and
        // return every record in scope as a match.
        if (searchTerms.length === 0) return this.emptyResponse();
        const results: GlobalSearchResult[] = [];
        const counts = { surat_masuk: 0, surat_keluar: 0, arsip: 0, dosir: 0, total: 0 };

        const effectiveLimit = Math.min(Math.max(Math.trunc(limit) || this.DEFAULT_LIMIT, 1), this.MAX_LIMIT);
        const effectivePage = Math.max(Math.trunc(page) || 1, 1);
        // Every module must contribute enough rows to cover the requested page after merging
        const fetchLimit = Math.min(effectivePage * effectiveLimit, this.MAX_SCAN);

        // Search each module in parallel
        const searchPromises: Promise<void>[] = [];

        if (modules.includes('surat_masuk')) {
            searchPromises.push(
                this.searchSuratMasuk(searchTerms, unitKerjaId, tahun, fetchLimit, securityClassifications, withCounts).then(({ items, total }) => {
                    counts.surat_masuk = total;
                    results.push(...items);
                })
            );
        }

        if (modules.includes('surat_keluar')) {
            searchPromises.push(
                this.searchSuratKeluar(searchTerms, unitKerjaId, tahun, fetchLimit, securityClassifications, withCounts).then(({ items, total }) => {
                    counts.surat_keluar = total;
                    results.push(...items);
                })
            );
        }

        if (modules.includes('arsip')) {
            searchPromises.push(
                this.searchArsip(searchTerms, unitKerjaId, fetchLimit, securityClassifications, withCounts).then(({ items, total }) => {
                    counts.arsip = total;
                    results.push(...items);
                })
            );
        }

        if (modules.includes('dosir')) {
            searchPromises.push(
                this.searchDosir(searchTerms, unitKerjaId, fetchLimit, withCounts).then(({ items, total }) => {
                    counts.dosir = total;
                    results.push(...items);
                })
            );
        }

        await Promise.all(searchPromises);

        // Waktu input terbaru lebih dulu; jenis dan id sebagai pengikat agar
        // halaman berikutnya tidak mengulang atau melewatkan hasil.
        results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            || URUTAN_JENIS[a.type] - URUTAN_JENIS[b.type]
            || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

        counts.total = counts.surat_masuk + counts.surat_keluar + counts.arsip + counts.dosir;

        // Paginate. Tiap modul menyumbang paling banyak MAX_SCAN baris, jadi
        // hanya MAX_SCAN hasil teratas gabungan yang pasti terurut benar.
        const offset = (effectivePage - 1) * effectiveLimit;
        const akhir = Math.min(offset + effectiveLimit, this.MAX_SCAN);
        const paginatedResults = offset < akhir ? results.slice(offset, akhir) : [];

        return {
            results: paginatedResults,
            counts,
            pagination: {
                page: effectivePage,
                limit: effectiveLimit,
                total: counts.total,
                hasMore: offset + paginatedResults.length < Math.min(counts.total, this.MAX_SCAN),
            }
        };
    }

    /**
     * Search in file content (OCR extracted text). Content is document data, so
     * only archives the user may read under check('arsip') are matched.
     */
    async searchByContent(
        query: string,
        unitKerjaId?: string,
        securityClassifications?: string[] | null,
        user?: PenggunaVisibilitas,
    ): Promise<GlobalSearchResult[]> {
        const searchTerms = this.extractSearchTerms(query);
        if (searchTerms.length === 0) return [];

        const likePattern = `%${searchTerms.map(escapeLike).join('%')}%`;

        const arsipResults = await db
            .select({
                id: arsip.id,
                nomorSuratOriginal: arsip.nomorSuratOriginal,
                uraianBerkas: arsip.uraianBerkas,
                excerptSource: sql<string | null>`left(${arsip.extractedText}, 300)`,
                createdAt: arsip.createdAt,
                kodeKlasifikasi: arsip.kodeKlasifikasi,
                jenisArsip: arsip.jenisArsip,
            })
            .from(arsip)
            .where(and(
                sql`${arsip.extractedText} ILIKE ${likePattern} ${LIKE_ESCAPE}`,
                unitKerjaId ? eq(arsip.unitKerjaId, unitKerjaId) : undefined,
                user ? undefined : this.arsipClassificationCondition(securityClassifications),
                bacaArsipSql(user, 'arsip'),
            ))
            .limit(50);

        return arsipResults.map(row => ({
            type: 'arsip' as const,
            id: row.id,
            title: row.nomorSuratOriginal || 'Arsip',
            subtitle: row.uraianBerkas || '',
            excerpt: this.highlightExcerpt(row.excerptSource || (row as any).extractedText || '', searchTerms),
            matchedIn: ['content'],
            createdAt: row.createdAt,
            metadata: {
                kodeKlasifikasi: row.kodeKlasifikasi,
                jenisArsip: row.jenisArsip
            }
        }));
    }

    /**
     * Search Surat Masuk
     */
    private async searchSuratMasuk(
        terms: string[],
        unitKerjaId: string | undefined,
        tahun: number | undefined,
        fetchLimit: number,
        securityClassifications?: string[] | null,
        withCounts = true,
    ): Promise<ModuleSearchResult> {
        const conditions: any[] = [
            or(eq(suratMasuk.isDeleted, false), isNull(suratMasuk.isDeleted)),  // Exclude soft-deleted records (NULL-safe)
        ];

        // Build search conditions
        for (const term of terms) {
            conditions.push(
                or(
                    ilike(suratMasuk.nomorSurat, `%${term}%`),
                    ilike(suratMasuk.perihal, `%${term}%`),
                    ilike(suratMasuk.dari, `%${term}%`),
                    ilike(suratMasuk.kepada, `%${term}%`),
                    ilike(suratMasuk.keterangan, `%${term}%`)
                )
            );
        }

        if (unitKerjaId) {
            conditions.push(eq(suratMasuk.unitKerjaId, unitKerjaId));
        }
        const classificationCondition = this.suratMasukClassificationCondition(securityClassifications);
        if (classificationCondition) conditions.push(classificationCondition);
        if (tahun) {
            conditions.push(eq(suratMasuk.tahun, tahun));
        }

        const whereClause = and(...conditions);

        const [countResult, rows] = await Promise.all([
            withCounts
                ? db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(suratMasuk)
                    .where(whereClause)
                : null,
            db
                .select({
                    id: suratMasuk.id,
                    noUrut: suratMasuk.noUrut,
                    tahun: suratMasuk.tahun,
                    nomorSurat: suratMasuk.nomorSurat,
                    perihal: suratMasuk.perihal,
                    dari: suratMasuk.dari,
                    createdAt: suratMasuk.createdAt,
                    tanggalSurat: suratMasuk.tanggalSurat,
                    status: suratMasuk.status,
                    jenisSurat: suratMasuk.jenisSurat,
                })
                .from(suratMasuk)
                .where(whereClause)
                .orderBy(terbaruDulu(suratMasuk.createdAt), desc(suratMasuk.id))
                .limit(fetchLimit),
        ]);

        const items = rows.map(row => {
            const matchedIn: string[] = [];
            const searchText = terms.join(' ').toLowerCase();

            if (row.nomorSurat?.toLowerCase().includes(searchText)) matchedIn.push('nomor');
            if (row.perihal?.toLowerCase().includes(searchText)) matchedIn.push('perihal');
            if (row.dari?.toLowerCase().includes(searchText)) matchedIn.push('dari');

            return {
                type: 'surat_masuk' as const,
                id: row.id,
                title: row.nomorSurat || `SM-${row.noUrut}/${row.tahun}`,
                subtitle: row.dari || '',
                excerpt: row.perihal || '',
                matchedIn: matchedIn.length > 0 ? matchedIn : ['perihal'],
                createdAt: row.createdAt,
                metadata: {
                    tanggalSurat: row.tanggalSurat,
                    status: row.status,
                    jenisSurat: row.jenisSurat
                }
            };
        });

        return { items, total: countResult ? (countResult[0]?.count ?? 0) : items.length };
    }

    /**
     * Search Surat Keluar
     */
    private async searchSuratKeluar(
        terms: string[],
        unitKerjaId: string | undefined,
        tahun: number | undefined,
        fetchLimit: number,
        securityClassifications?: string[] | null,
        withCounts = true,
    ): Promise<ModuleSearchResult> {
        const conditions: any[] = [
            or(eq(suratKeluar.isDeleted, false), isNull(suratKeluar.isDeleted)),  // Exclude soft-deleted records (NULL-safe)
        ];
        if (securityClassifications !== undefined && securityClassifications !== null) {
            conditions.push(securityClassifications.length > 0
                ? inArray(
                    sql<string>`lower(coalesce(${suratKeluar.klasifikasiKeamanan}, 'terbatas'))`,
                    securityClassifications,
                )
                : sql`false`);
        }

        for (const term of terms) {
            conditions.push(
                or(
                    ilike(suratKeluar.nomorSurat, `%${term}%`),
                    ilike(suratKeluar.perihal, `%${term}%`),
                    ilike(suratKeluar.kepada, `%${term}%`)
                )
            );
        }

        if (unitKerjaId) {
            conditions.push(eq(suratKeluar.unitKerjaId, unitKerjaId));
        }
        if (tahun) {
            conditions.push(eq(suratKeluar.tahun, tahun));
        }

        const whereClause = and(...conditions);

        const [countResult, rows] = await Promise.all([
            withCounts
                ? db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(suratKeluar)
                    .where(whereClause)
                : null,
            db
                .select({
                    id: suratKeluar.id,
                    noUrut: suratKeluar.noUrut,
                    tahun: suratKeluar.tahun,
                    nomorSurat: suratKeluar.nomorSurat,
                    perihal: suratKeluar.perihal,
                    kepada: suratKeluar.kepada,
                    createdAt: suratKeluar.createdAt,
                    tanggalSurat: suratKeluar.tanggalSurat,
                    naskahDinas: suratKeluar.naskahDinas,
                })
                .from(suratKeluar)
                .where(whereClause)
                .orderBy(terbaruDulu(suratKeluar.createdAt), desc(suratKeluar.id))
                .limit(fetchLimit),
        ]);

        const items = rows.map(row => ({
            type: 'surat_keluar' as const,
            id: row.id,
            title: row.nomorSurat || `SK-${row.noUrut}/${row.tahun}`,
            subtitle: row.kepada || '',
            excerpt: row.perihal || '',
            matchedIn: ['perihal'],
            createdAt: row.createdAt,
            metadata: {
                tanggalSurat: row.tanggalSurat,
                naskahDinas: row.naskahDinas
            }
        }));

        return { items, total: countResult ? (countResult[0]?.count ?? 0) : items.length };
    }

    /**
     * Search Arsip
     */
    private async searchArsip(
        terms: string[],
        unitKerjaId: string | undefined,
        fetchLimit: number,
        securityClassifications?: string[] | null,
        withCounts = true,
    ): Promise<ModuleSearchResult> {
        const conditions = [];

        for (const term of terms) {
            conditions.push(
                or(
                    ilike(arsip.nomorSuratOriginal, `%${term}%`),
                    ilike(arsip.perihalOriginal, `%${term}%`),
                    ilike(arsip.uraianBerkas, `%${term}%`),
                    ilike(arsip.kodeKlasifikasi, `%${term}%`),
                    ilike(arsip.keterangan, `%${term}%`)
                )
            );
        }

        if (unitKerjaId) {
            conditions.push(eq(arsip.unitKerjaId, unitKerjaId));
        }
        const classificationCondition = this.arsipClassificationCondition(securityClassifications);
        if (classificationCondition) conditions.push(classificationCondition);

        const whereClause = and(...conditions);

        const [countResult, rows] = await Promise.all([
            withCounts
                ? db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(arsip)
                    .where(whereClause)
                : null,
            db
                .select({
                    id: arsip.id,
                    nomorSuratOriginal: arsip.nomorSuratOriginal,
                    kodeKlasifikasi: arsip.kodeKlasifikasi,
                    uraianBerkas: arsip.uraianBerkas,
                    perihalOriginal: arsip.perihalOriginal,
                    createdAt: arsip.createdAt,
                    jenisArsip: arsip.jenisArsip,
                    tingkatPerkembangan: arsip.tingkatPerkembangan,
                })
                .from(arsip)
                .where(whereClause)
                .orderBy(terbaruDulu(arsip.createdAt), desc(arsip.id))
                .limit(fetchLimit),
        ]);

        const items = rows.map(row => ({
            type: 'arsip' as const,
            id: row.id,
            title: row.nomorSuratOriginal || row.kodeKlasifikasi || 'Arsip',
            subtitle: row.kodeKlasifikasi || '',
            excerpt: row.uraianBerkas || row.perihalOriginal || '',
            matchedIn: ['uraian'],
            createdAt: row.createdAt,
            metadata: {
                jenisArsip: row.jenisArsip,
                tingkatPerkembangan: row.tingkatPerkembangan,
            }
        }));

        return { items, total: countResult ? (countResult[0]?.count ?? 0) : items.length };
    }

    /**
     * Search Dosir
     */
    private async searchDosir(
        terms: string[],
        unitKerjaId: string | undefined,
        fetchLimit: number,
        withCounts = true,
    ): Promise<ModuleSearchResult> {
        const conditions = [];

        for (const term of terms) {
            conditions.push(
                or(
                    ilike(dosir.judul, `%${term}%`),
                    ilike(dosir.kode, `%${term}%`),
                    ilike(dosir.deskripsi, `%${term}%`)
                )
            );
        }

        if (unitKerjaId) {
            conditions.push(eq(dosir.unitKerjaId, unitKerjaId));
        }

        const whereClause = and(...conditions);

        const [countResult, rows] = await Promise.all([
            withCounts
                ? db
                    .select({ count: sql<number>`count(*)::int` })
                    .from(dosir)
                    .where(whereClause)
                : null,
            db
                .select({
                    id: dosir.id,
                    judul: dosir.judul,
                    kode: dosir.kode,
                    deskripsi: dosir.deskripsi,
                    createdAt: dosir.createdAt,
                    kategori: dosir.kategori,
                    status: dosir.status,
                })
                .from(dosir)
                .where(whereClause)
                .orderBy(terbaruDulu(dosir.createdAt), desc(dosir.id))
                .limit(fetchLimit),
        ]);

        const items = rows.map(row => ({
            type: 'dosir' as const,
            id: row.id,
            title: row.judul,
            subtitle: row.kode || '',
            excerpt: row.deskripsi || '',
            matchedIn: ['judul'],
            createdAt: row.createdAt,
            metadata: {
                kategori: row.kategori,
                status: row.status
            }
        }));

        return { items, total: countResult ? (countResult[0]?.count ?? 0) : items.length };
    }

    /**
     * Words of the query: letters and digits only, so no term carries a LIKE
     * wildcard (% or _) or escape, at least two characters, no repeats, and
     * at most MAX_TERMS because each word adds predicates to every module query.
     */
    private extractSearchTerms(query: string): string[] {
        const terms = query
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .split(/\s+/)
            .filter(term => term.length > 1);
        return [...new Set(terms)].slice(0, this.MAX_TERMS);
    }

    /**
     * Highlight matching text in excerpt
     */
    private highlightExcerpt(text: string, terms: string[]): string {
        if (!text) return '';

        let excerpt = text.substring(0, 200);

        terms.forEach(term => {
            const regex = new RegExp(`(${term})`, 'gi');
            excerpt = excerpt.replace(regex, '**$1**');
        });

        return excerpt + (text.length > 200 ? '...' : '');
    }

    /**
     * Empty response helper
     */
    private emptyResponse(): GlobalSearchResponse {
        return {
            results: [],
            counts: { surat_masuk: 0, surat_keluar: 0, arsip: 0, dosir: 0, total: 0 },
            pagination: { page: 1, limit: 20, total: 0, hasMore: false }
        };
    }
}

export const globalSearchService = new GlobalSearchService();
