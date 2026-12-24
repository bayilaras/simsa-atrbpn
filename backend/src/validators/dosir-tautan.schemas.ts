import { z } from 'zod';
import { uuidSchema } from './schemas/common.schemas.js';

const catatanTautanSchema = z.string().max(2000).optional();

/** POST /api/dosir/:id/rangkaian */
export const tautRangkaianDosirSchema = z.object({
    rangkaianId: uuidSchema,
    notes: catatanTautanSchema,
}).strict();

/** POST /api/dosir/:id/arsip */
export const tautArsipDosirSchema = z.object({
    arsipId: uuidSchema,
    notes: catatanTautanSchema,
}).strict();

export type TautRangkaianDosir = z.infer<typeof tautRangkaianDosirSchema>;
export type TautArsipDosir = z.infer<typeof tautArsipDosirSchema>;
