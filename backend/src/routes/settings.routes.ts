import { Router, Request, Response, NextFunction } from 'express';
import { settingsService } from '../services/settings.service';
import { authMiddleware, AuthRequest } from '../middlewares/auth.middleware';
import { createLogger } from '../utils/logger';
import { canAccessUnit, type Role } from '../config/permissions.js';
import { z } from 'zod';
import { resolveEffectiveUnitKerjaId } from '../utils/resolve-unit-kerja.js';
import { AppError, ValidationError } from '../utils/errors.js';
import { hasPostgresErrorCode } from '../utils/postgres-errors.js';
import { stripDriveConfig } from '../utils/unit-kerja-publik.js';
import { badanGalatValidasi } from '../utils/galat-validasi.js';
import { PESAN_FOTO_PROFIL_DITOLAK, urlFotoProfilDiizinkan } from '../utils/foto-profil.js';

const log = createLogger('SettingsRoutes');

const router = Router();

const ADMIN_ROLES = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'];
const profileUpdateSchema = z.object({
    name: z.string({ error: 'Nama harus berupa teks.' })
        .trim()
        .min(1, 'Nama wajib diisi.')
        .max(255, 'Nama maksimal 255 karakter.')
        .optional(),
    // Kosong atau null menghapus foto; selain itu hanya foto akun Google.
    image: z.string({ error: 'URL foto profil harus berupa teks.' })
        .trim()
        .refine((value) => value === '' || urlFotoProfilDiizinkan(value), PESAN_FOTO_PROFIL_DITOLAK)
        .nullable()
        .optional(),
}, { error: 'Data profil tidak valid.' });
const unitKerjaNameSchema = z.string({ error: 'Nama unit kerja harus berupa teks.' })
    .trim()
    .min(1, 'Nama unit kerja wajib diisi.')
    .max(255, 'Nama unit kerja maksimal 255 karakter.');
const unitKerjaDescriptionSchema = z.string({ error: 'Keterangan unit kerja harus berupa teks.' })
    .max(5000, 'Keterangan unit kerja maksimal 5000 karakter.')
    .nullable()
    .optional();
const unitKerjaCreateSchema = z.object({
    id: z.string({ error: 'Kode unit kerja harus berupa teks.' }).trim()
        .min(2, 'Kode unit kerja minimal 2 karakter.')
        .max(50, 'Kode unit kerja maksimal 50 karakter.')
        .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'Kode unit kerja hanya boleh memuat huruf, angka, garis bawah, atau tanda hubung.'),
    name: unitKerjaNameSchema,
    description: unitKerjaDescriptionSchema,
    parentId: z.string({ error: 'Unit induk harus berupa kode unit kerja.' }).trim()
        .min(2, 'Unit induk tidak valid.')
        .max(50, 'Unit induk tidak valid.')
        .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'Unit induk tidak valid.')
        .nullable()
        .optional(),
    unitType: z.string({ error: 'Jenis unit kerja harus berupa teks.' }).trim()
        .max(30, 'Jenis unit kerja maksimal 30 karakter.').nullable().optional(),
});
const preferenceUpdateSchema = z.object({
    theme: z.enum(['light', 'dark', 'system']).optional(),
    language: z.enum(['id', 'en']).optional(),
    notificationsEnabled: z.boolean().optional(),
    emailNotifications: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
    message: 'Sedikitnya satu preferensi harus diberikan',
});

import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';

// Galat terklasifikasi dari layanan (mis. ValidationError) diteruskan ke
// penangan galat global beserta status dan pesannya; hanya galat tak terduga
// yang dijawab 500/503 terpusat.
function handleRouteError(
    error: unknown,
    res: Response,
    next: NextFunction,
    logMessage: string,
    publicMessage: string,
): void {
    if (error instanceof AppError) {
        next(error);
        return;
    }
    log.error({ err: error }, logMessage);
    if (publicErrorStatus(error) === 503) {
        res.status(503).json(publicErrorResponse(error, res.locals?.requestId));
        return;
    }
    res.status(500).json({ error: publicMessage });
}

function resolveTemplateUnit(req: Request, res: Response, requestedUnit: unknown): string | null {
    const user = (req as AuthRequest).user;
    const requested = typeof requestedUnit === 'string' ? requestedUnit.trim() : '';
    const role = (user?.role || 'user') as Role;
    const unitKerjaId = resolveEffectiveUnitKerjaId(
        role,
        user?.unitKerjaId,
        requested,
    );

    if (!unitKerjaId) {
        res.status(400).json({ error: 'unitKerjaId is required', message: 'Pilih unit kerja terlebih dahulu.' });
        return null;
    }

    if (!canAccessUnit(
        role,
        user?.unitKerjaId || null,
        unitKerjaId,
    )) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke unit kerja tersebut' });
        return null;
    }

    return unitKerjaId;
}

// Apply auth middleware to ALL settings routes
router.use(authMiddleware as any);

// ==================== PROFILE SETTINGS ====================

router.get('/profile', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = (req as any).user?.id;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const profile = await settingsService.getProfile(userId);

        if (!profile) {
            res.status(404).json({ error: 'Profile not found', message: 'Profil tidak ditemukan.' });
            return;
        }

        res.json(profile);
    } catch (error) {
        handleRouteError(error, res, next, 'Error getting profile:', 'Profil gagal dimuat. Silakan coba lagi.');
    }
});

router.put('/profile', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = (req as any).user?.id;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const parsed = profileUpdateSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.issues[0].message });
            return;
        }
        const { name, image } = parsed.data;

        // Validate that at least one field is provided (image === '' or null clears avatar)
        if (name === undefined && image === undefined) {
            res.status(400).json({ error: 'Isi nama atau URL foto profil.' });
            return;
        }

        const user = (req as AuthRequest).user;
        const updated = await settingsService.updateProfile(userId, { name, image }, {
            userId: user?.id, userEmail: user?.email, ipAddress: req.ip,
        });

        if (!updated) {
            res.status(404).json({ error: 'Profile not found', message: 'Profil tidak ditemukan.' });
            return;
        }

        res.json(updated);
    } catch (error) {
        handleRouteError(error, res, next, 'Error updating profile:', 'Profil gagal disimpan. Silakan coba lagi.');
    }
});

// ==================== UNIT KERJA SETTINGS ====================

router.get('/unit-kerja', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const units = await settingsService.getAllUnitKerja();
        const user = (req as AuthRequest).user;
        const editableOnly = req.query.editable === 'true';
        const visibleUnits = editableOnly
            ? units.filter(unit => canAccessUnit(
                (user?.role || 'user') as Role,
                user?.unitKerjaId || null,
                unit.id,
            ))
            : units;
        res.json(visibleUnits.map(stripDriveConfig));
    } catch (error) {
        handleRouteError(error, res, next, 'Error getting unit kerja:', 'Data unit kerja gagal dimuat. Silakan coba lagi.');
    }
});

router.get('/unit-kerja/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id } = req.params;
        const unit = await settingsService.getUnitKerjaSettings(id as string);

        if (!unit) {
            res.status(404).json({ error: 'Unit kerja not found', message: 'Unit kerja tidak ditemukan.' });
            return;
        }

        res.json(stripDriveConfig(unit));
    } catch (error) {
        handleRouteError(error, res, next, 'Error getting unit kerja:', 'Data unit kerja gagal dimuat. Silakan coba lagi.');
    }
});

router.put('/unit-kerja/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userRole = (req as any).user?.role;

        // Organisation master data is global system administration.
        if (userRole !== 'super_admin') {
            res.status(403).json({ error: 'Forbidden: Super admin access required', message: 'Hanya Super Admin yang dapat mengubah data unit kerja.' });
            return;
        }

        const { id } = req.params;
        const user = (req as AuthRequest).user;
        if (!canAccessUnit(
            (user?.role || 'user') as Role,
            user?.unitKerjaId || null,
            id as string,
        )) {
            res.status(403).json({ error: 'Anda tidak memiliki akses ke unit kerja tersebut' });
            return;
        }
        const { name, description, canReceiveDistribution, isUnitPengawas } = req.body ?? {};
        if (
            name === undefined
            && description === undefined
            && canReceiveDistribution === undefined
            && isUnitPengawas === undefined
        ) {
            res.status(400).json({ error: 'Sedikitnya satu data unit kerja harus diberikan.' });
            return;
        }
        if (isUnitPengawas !== undefined && typeof isUnitPengawas !== 'boolean') {
            res.status(400).json({ error: 'Penanda unit pengawas harus berupa pilihan ya atau tidak.' });
            return;
        }
        if (canReceiveDistribution !== undefined && typeof canReceiveDistribution !== 'boolean') {
            res.status(400).json({ error: 'Penanda penerima disposisi harus berupa pilihan ya atau tidak.' });
            return;
        }
        const parsedDescription = unitKerjaDescriptionSchema.safeParse(description);
        if (!parsedDescription.success) {
            res.status(400).json({ error: parsedDescription.error.issues[0].message });
            return;
        }
        let unitName: string | undefined;
        if (name !== undefined) {
            const parsedName = unitKerjaNameSchema.safeParse(name);
            if (!parsedName.success) {
                res.status(400).json({ error: parsedName.error.issues[0].message });
                return;
            }
            unitName = parsedName.data;
        }

        const updated = await settingsService.updateUnitKerja(id as string, {
            name: unitName,
            description,
            canReceiveDistribution,
            isUnitPengawas,
        }, {
            userId: user?.id, userEmail: user?.email, ipAddress: req.ip,
        });

        if (!updated) {
            res.status(404).json({ error: 'Unit kerja not found', message: 'Unit kerja tidak ditemukan.' });
            return;
        }

        res.json(stripDriveConfig(updated));
    } catch (error) {
        handleRouteError(error, res, next, 'Error updating unit kerja:', 'Unit kerja gagal disimpan. Silakan coba lagi.');
    }
});

router.post('/unit-kerja', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userRole = (req as any).user?.role;

        if (userRole !== 'super_admin') {
            res.status(403).json({ error: 'Forbidden: Super admin access required', message: 'Hanya Super Admin yang dapat mengubah data unit kerja.' });
            return;
        }

        if (!req.body?.id || !req.body?.name) {
            res.status(400).json({ error: 'ID and name are required', message: 'Kode dan nama unit kerja wajib diisi.' });
            return;
        }
        const parsed = unitKerjaCreateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json(badanGalatValidasi(parsed.error.issues));
            return;
        }
        const { id, name, description, parentId, unitType } = parsed.data;

        const user = (req as AuthRequest).user;
        const created = await settingsService.createUnitKerja({
            id,
            name,
            description: description ?? undefined,
            parentId: parentId ?? undefined,
            unitType: unitType ?? undefined,
        }, {
            userId: user?.id, userEmail: user?.email, ipAddress: req.ip,
        });

        res.status(201).json(stripDriveConfig(created));
    } catch (error) {
        if (hasPostgresErrorCode(error, '23505')) {
            res.status(409).json({ error: 'Unit kerja already exists', message: 'Kode unit kerja sudah dipakai.' });
            return;
        }
        if (hasPostgresErrorCode(error, '23503')) {
            res.status(400).json({ error: 'Invalid parent unit', message: 'Unit induk tidak ditemukan.' });
            return;
        }
        handleRouteError(error, res, next, 'Error creating unit kerja:', 'Unit kerja gagal dibuat. Silakan coba lagi.');
    }
});

// ==================== SURAT TEMPLATES ====================

router.get('/surat-templates', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const unitKerjaId = resolveTemplateUnit(req, res, req.query.unitKerjaId);
        if (!unitKerjaId) return;
        const templates = await settingsService.getSuratTemplates(unitKerjaId);
        res.json(templates);
    } catch (error) {
        handleRouteError(error, res, next, 'Error getting surat templates:', 'Format nomor surat gagal dimuat. Silakan coba lagi.');
    }
});

router.put('/surat-templates', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userRole = (req as any).user?.role;

        if (!ADMIN_ROLES.includes(userRole)) {
            res.status(403).json({ error: 'Forbidden: Admin access required', message: 'Hanya admin yang dapat mengubah format nomor surat.' });
            return;
        }

        const unitKerjaId = resolveTemplateUnit(req, res, req.body.unitKerjaId);
        if (!unitKerjaId) return;
        const { masukFormat, keluarFormat } = req.body ?? {};
        if (masukFormat === undefined && keluarFormat === undefined) {
            throw new ValidationError('Sedikitnya satu format nomor surat harus diberikan.');
        }
        for (const [value, field] of [[masukFormat, 'Format Nomor Surat Masuk'], [keluarFormat, 'Format Nomor Surat Keluar']] as const) {
            if (value !== undefined && typeof value !== 'string') {
                throw new ValidationError(`${field} harus berupa teks.`);
            }
        }

        const updated = await settingsService.updateSuratTemplates(unitKerjaId, {
            masukFormat,
            keluarFormat,
        }, {
            userId: (req as AuthRequest).user?.id,
            userEmail: (req as AuthRequest).user?.email,
            ipAddress: req.ip,
        });

        res.json(updated);
    } catch (error) {
        if (hasPostgresErrorCode(error, '23503')) {
            res.status(404).json({ error: 'Unit kerja not found', message: 'Unit kerja tidak ditemukan.' });
            return;
        }
        handleRouteError(error, res, next, 'Error updating surat templates:', 'Format nomor surat gagal disimpan. Silakan coba lagi.');
    }
});

// ==================== USER PREFERENCES ====================

router.get('/preferences', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = (req as AuthRequest).user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        res.json(await settingsService.getUserPreferences(userId));
    } catch (error) {
        handleRouteError(error, res, next, 'Error getting user preferences:', 'Preferensi gagal dimuat. Silakan coba lagi.');
    }
});

router.put('/preferences', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = (req as AuthRequest).user?.id;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const parsed = preferenceUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json(badanGalatValidasi(parsed.error.issues));
            return;
        }

        const user = (req as AuthRequest).user;
        res.json(await settingsService.updateUserPreferences(userId, parsed.data, {
            userId: user?.id, userEmail: user?.email, ipAddress: req.ip,
        }));
    } catch (error) {
        handleRouteError(error, res, next, 'Error updating user preferences:', 'Preferensi gagal disimpan. Silakan coba lagi.');
    }
});

export const settingsRoutes = router;
