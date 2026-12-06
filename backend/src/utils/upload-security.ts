import type multer from 'multer';

// Reject NUL, C0/C1 controls, and Unicode BiDi/RTL override formatting chars.
export const UNSAFE_FILENAME_CONTROL_AND_BIDI = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function hasUnsafeFileNameChars(value: string): boolean {
    if (!value) return true;
    return value.includes('..')
        || value.includes('/')
        || value.includes('\\')
        || /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(value);
}

/**
 * Sanitize an uploaded filename for storage keys and database metadata:
 * - NFKC normalize
 * - Strip directory segments, path separators, NUL, C0/C1 controls, and BiDi overrides
 * - Collapse `..` sequences and trim leading dots/whitespace
 * - Bound length (default 200 chars, well within varchar(255)) while preserving extension
 */
export function sanitizeUploadFileName(
    raw: string | null | undefined,
    fallbackName = 'dokumen.pdf',
    maxLength = 200,
): string {
    const baseSegment = (raw || '')
        .normalize('NFKC')
        .split(/[/\\]/)
        .pop() || '';
    const cleaned = baseSegment
        .replace(UNSAFE_FILENAME_CONTROL_AND_BIDI, '')
        .replace(/["<>:|?*]/g, '_')
        .replace(/\.{2,}/g, '.')
        .replace(/^[.\s]+/, '')
        .trim();

    const candidate = cleaned || fallbackName;
    if (candidate.length <= maxLength) return candidate;

    const lastDot = candidate.lastIndexOf('.');
    if (lastDot > 0 && lastDot > candidate.length - 12) {
        const ext = candidate.slice(lastDot);
        const stemBudget = Math.max(1, maxLength - ext.length);
        return `${candidate.slice(0, stemBudget).replace(/[.\s]+$/, '') || 'dokumen'}${ext}`;
    }
    return candidate.slice(0, maxLength);
}

export type BoundedMulterLimits = NonNullable<multer.Options['limits']> & {
    fieldArrayIndexLimit?: number;
};

/**
 * Build bounded multer limits that guard against sparse-array field index DoS
 * (`fieldArrayIndexLimit` in multer >= 2.5), unbounded text fields, and header floods.
 */
export function boundedMulterLimits(overrides: BoundedMulterLimits): multer.Options['limits'] {
    const files = overrides.files ?? 1;
    const fields = overrides.fields ?? 32;
    const parts = overrides.parts ?? (files + fields);
    return {
        fieldSize: 32 * 1024,
        headerPairs: 64,
        fieldArrayIndexLimit: 50,
        ...overrides,
        files,
        fields,
        parts,
    } as multer.Options['limits'];
}
