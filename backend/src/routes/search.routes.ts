import { Router } from 'express';
import { globalSearchService } from '../services/global-search.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { lacakLimiter, ocrLimiter } from '../middlewares/rate-limiter.middleware';
import { resolveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { allowedSecurityClassifications } from '../services/record-access.service.js';
import { validateQuery } from '../middlewares/validate.middleware.js';
import { pencarianQuerySchema } from '../validators/daftar-query.schemas.js';

const router = Router();

router.use(authMiddleware);

/**
 * GET /api/search - Global search across all modules
 * Query params:
 * - q: search query (required)
 * - modules: comma-separated list of modules to search (optional)
 * - unitKerjaId: filter by unit kerja (optional)
 * - tahun: filter by year (optional)
 * - limit: results per page (default 20)
 * - page: page number (default 1)
 */
router.get('/', lacakLimiter, validateQuery(pencarianQuerySchema), async (req: AuthRequest, res, next) => {
    try {
        const { q, modules, tahun, limit, page } = req.query;

        if (!q || typeof q !== 'string' || q.trim().length < 2 || q.length > 200) {
            return res.status(400).json({
                success: false,
                error: 'Query parameter "q" must be between 2 and 200 characters',
                message: 'Kata kunci pencarian harus terdiri dari 2 hingga 200 karakter.',
            });
        }

        // Enforce unit-kerja isolation: staff/admin are scoped to their own unit;
        // super_admin/auditor may search across units.
        const unitKerjaId = resolveUnitKerjaId(req) || undefined;

        const result = await globalSearchService.search({
            query: q,
            unitKerjaId: unitKerjaId as string,
            modules: modules ? (modules as string).split(',') as any[] : undefined,
            tahun: tahun ? Number(tahun) : undefined,
            limit: limit ? Number(limit) : undefined,
            page: page ? Number(page) : undefined,
            securityClassifications: allowedSecurityClassifications(req.user),
        });

        res.json({
            success: true,
            data: result
        });
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/search/content - Search in file content (OCR)
 * Query params:
 * - q: search query (required)
 * - unitKerjaId: filter by unit kerja (optional)
 */
router.get('/content', ocrLimiter, async (req: AuthRequest, res, next) => {
    try {
        const { q } = req.query;

        if (!q || typeof q !== 'string' || q.trim().length < 2 || q.length > 200) {
            return res.status(400).json({
                success: false,
                error: 'Query parameter "q" must be between 2 and 200 characters',
                message: 'Kata kunci pencarian harus terdiri dari 2 hingga 200 karakter.',
            });
        }

        const unitKerjaId = resolveUnitKerjaId(req) || undefined;

        const results = await globalSearchService.searchByContent(
            q,
            unitKerjaId as string,
            allowedSecurityClassifications(req.user),
            req.user,
        );

        res.json({
            success: true,
            data: results
        });
    } catch (error) {
        next(error);
    }
});

/**
 * GET /api/search/suggestions - Get search suggestions
 * Query params:
 * - q: partial query (required)
 */
router.get('/suggestions', lacakLimiter, async (req: AuthRequest, res, next) => {
    try {
        const { q } = req.query;

        if (!q || typeof q !== 'string' || q.length < 2 || q.length > 200) {
            return res.json({ success: true, data: [] });
        }

        const unitKerjaId = resolveUnitKerjaId(req) || undefined;

        // Quick search with limited results for suggestions
        const result = await globalSearchService.search({
            query: q,
            unitKerjaId: unitKerjaId as string,
            limit: 5,
            securityClassifications: allowedSecurityClassifications(req.user),
            // Suggestions show only the first rows; skip the per-module counts.
            withCounts: false,
        });

        const suggestions = result.results.map(r => ({
            type: r.type,
            id: r.id,
            title: r.title,
            subtitle: r.subtitle
        }));

        res.json({
            success: true,
            data: suggestions
        });
    } catch (error) {
        next(error);
    }
});

export default router;
