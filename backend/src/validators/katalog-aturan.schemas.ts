import { z } from 'zod';

/**
 * Klasifikasi and JRA catalog requests. Handlers keep their own "required"
 * checks and messages; these schemas only reject values of the wrong type or
 * longer than the column, so they answer 400 instead of failing in the insert.
 * Unknown keys pass through: the JRA structured fields are checked by
 * normalizeStructuredJraFields.
 */

const teks = (max: number) => z.string().max(max).nullable().optional();
const nomorHalaman = z.number().int().min(0).max(100_000).nullable().optional();
const tingkat = z.number().int().min(0).max(100).nullable().optional();
const alasanPerubahan = z.string().max(2000).optional();

export const katalogQuerySchema = z.object({
    ruleSetId: z.string().uuid().optional(),
    tipe: z.string().max(20).optional(),
    search: z.string().max(200).optional(),
}).passthrough();

export const klasifikasiBodySchema = z.object({
    ruleSetId: z.string().uuid().optional(),
    kode: z.string().max(50).optional(),
    sourceCode: teks(50),
    sourceRecordKey: teks(150),
    organizationalScope: z.enum(['kementerian', 'kanwil', 'kantah']).nullable().optional(),
    jenis: z.string().max(10_000).optional(),
    keterangan: teks(10_000),
    kategori: teks(100),
    parentKode: teks(50),
    tipe: z.string().max(20).optional(),
    level: tingkat,
    isActive: z.boolean().optional(),
    isSelectable: z.boolean().optional(),
    sourcePage: nomorHalaman,
    changeReason: alasanPerubahan,
}).passthrough();

export const jraBodySchema = z.object({
    ruleSetId: z.string().uuid().optional(),
    kode: z.string().max(50).optional(),
    uraian: z.string().max(10_000).optional(),
    retensiAktif: teks(150),
    retensiInaktif: teks(150),
    keterangan: teks(10_000),
    kategori: teks(100),
    parentKode: teks(50),
    tipe: z.string().max(20).optional(),
    level: tingkat,
    isActive: z.boolean().optional(),
    isSelectable: z.boolean().optional(),
    sourcePage: nomorHalaman,
    activeMonths: z.union([z.number(), z.string().max(12)]).nullable().optional(),
    inactiveMonths: z.union([z.number(), z.string().max(12)]).nullable().optional(),
    calculationMode: z.string().max(30).optional(),
    dispositionCode: z.string().max(30).optional(),
    triggerGuidance: teks(10_000),
    changeReason: alasanPerubahan,
}).passthrough();
