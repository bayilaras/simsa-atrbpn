import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
    detectFileType,
    fileValidationMiddleware,
    validateFileContent,
} from '../middlewares/file-validation.middleware';

const MAGIC = {
    pdf: Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]),
    jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
    doc: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]),
    zip: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
    exe: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
    html: Buffer.from('<!doctype html><script>alert(1)</script>'),
};

describe('file-validation.middleware (magic-byte anti-spoofing)', () => {
    describe('detectFileType', () => {
        it('mengenali tanda tangan magic-byte untuk PDF, JPEG, PNG, DOC, dan ZIP/OOXML', () => {
            expect(detectFileType(MAGIC.pdf)?.mimeType).toBe('application/pdf');
            expect(detectFileType(MAGIC.jpeg)?.mimeType).toBe('image/jpeg');
            expect(detectFileType(MAGIC.png)?.mimeType).toBe('image/png');
            expect(detectFileType(MAGIC.doc)?.mimeType).toBe('application/msword');
            expect(detectFileType(MAGIC.zip)?.extension).toBe('docx');
        });

        it('mengembalikan null untuk berkas kosong, terpotong, HTML, dan executable MZ', () => {
            expect(detectFileType(Buffer.alloc(0))).toBeNull();
            expect(detectFileType(Buffer.from([0x25, 0x50]))).toBeNull();
            expect(detectFileType(MAGIC.html)).toBeNull();
            expect(detectFileType(MAGIC.exe)).toBeNull();
        });
    });

    describe('validateFileContent', () => {
        it('menerima PDF, JPEG, PNG, DOC, DOCX, dan XLSX yang magic-byte-nya cocok', () => {
            expect(validateFileContent(MAGIC.pdf, 'application/pdf', 'surat.pdf'))
                .toEqual({ isValid: true, detectedType: 'application/pdf' });
            expect(validateFileContent(MAGIC.jpeg, 'image/jpeg', 'scan.jpg'))
                .toEqual({ isValid: true, detectedType: 'image/jpeg' });
            expect(validateFileContent(MAGIC.png, 'image/png', 'cap.png'))
                .toEqual({ isValid: true, detectedType: 'image/png' });
            expect(validateFileContent(MAGIC.doc, 'application/msword', 'lama.doc'))
                .toEqual({ isValid: true, detectedType: 'application/msword' });
            expect(
                validateFileContent(
                    MAGIC.zip,
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    'impor.xlsx',
                ),
            ).toEqual({
                isValid: true,
                detectedType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
        });

        it('menolak spoofing: HTML/EXE/JPEG yang menyamar sebagai PDF dan PDF yang menyamar sebagai XLSX', () => {
            const htmlAsPdf = validateFileContent(MAGIC.html, 'application/pdf', 'palsu.pdf');
            expect(htmlAsPdf.isValid).toBe(false);
            expect(htmlAsPdf.detectedType).toBe('unknown');

            const exeAsPdf = validateFileContent(MAGIC.exe, 'application/pdf', 'payload.pdf');
            expect(exeAsPdf.isValid).toBe(false);
            expect(exeAsPdf.detectedType).toBe('unknown');

            const jpegAsPdf = validateFileContent(MAGIC.jpeg, 'application/pdf', 'foto.pdf');
            expect(jpegAsPdf.isValid).toBe(false);
            expect(jpegAsPdf.detectedType).toBe('image/jpeg');
            expect(jpegAsPdf.error).toContain('tidak sesuai');

            const pdfAsXlsx = validateFileContent(
                MAGIC.pdf,
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'bukan.xlsx',
            );
            expect(pdfAsXlsx.isValid).toBe(false);
            expect(pdfAsXlsx.detectedType).toBe('application/pdf');
            expect(pdfAsXlsx.error).toContain('Office');
        });
    });

    describe('fileValidationMiddleware (Express)', () => {
        function createApp(file?: Partial<Express.Multer.File>) {
            const app = express();
            app.post('/upload', (req, _res, next) => {
                if (file) req.file = file as Express.Multer.File;
                next();
            }, fileValidationMiddleware, (req, res) => {
                res.status(200).json({ ok: true, validation: (req as any).fileValidation ?? null });
            });
            return app;
        }

        it('meloloskan permintaan tanpa req.file', async () => {
            const res = await request(createApp()).post('/upload').expect(200);
            expect(res.body).toEqual({ ok: true, validation: null });
        });

        it('meloloskan PDF sah dan menempelkan req.fileValidation', async () => {
            const app = createApp({
                buffer: MAGIC.pdf,
                mimetype: 'application/pdf',
                originalname: 'sah.pdf',
            });
            const res = await request(app).post('/upload').expect(200);
            expect(res.body).toEqual({
                ok: true,
                validation: { isValid: true, detectedType: 'application/pdf' },
            });
        });

        it('menolak berkas spoofed dengan 400 INVALID_FILE tanpa memanggil handler berikutnya', async () => {
            const app = createApp({
                buffer: MAGIC.html,
                mimetype: 'application/pdf',
                originalname: 'xss.pdf',
            });
            const res = await request(app).post('/upload').expect(400);
            expect(res.body).toMatchObject({
                error: 'Invalid file',
                code: 'INVALID_FILE',
                message: expect.stringContaining('tidak dapat dikenali'),
            });
        });
    });
});
