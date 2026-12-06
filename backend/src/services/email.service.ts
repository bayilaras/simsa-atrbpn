import type { Transporter } from 'nodemailer';
import { createLogger } from '../utils/logger';
import { escapeHtml } from '../utils/escape-html.js';
import {
    buildEmailConfig,
    getEmailConfigurationStatus,
    type EmailConfig,
} from '../config/email.js';
import { registerShutdownHook } from '../utils/shutdown-hooks.js';

const log = createLogger('EmailService');

function assertSafeEmailLink(value: string): string {
    let parsed: URL;
    try {
        parsed = new URL(value);
    } catch {
        throw new Error('Email action link must be an absolute URL');
    }
    if (
        !['http:', 'https:'].includes(parsed.protocol)
        || parsed.username
        || parsed.password
    ) {
        throw new Error('Email action link must use HTTP(S) without embedded credentials');
    }
    return parsed.toString();
}

export interface EmailOptions {
    to: string;
    subject: string;
    text: string;
    html?: string;
}

export type EmailDeliveryResult =
    | { sent: true; status: 'sent'; messageId?: string }
    | { sent: false; status: 'not_configured' | 'failed'; error: string };

export class EmailService {
    private transporter: Promise<Transporter> | null = null;
    private shutdownRegistered = false;

    constructor(private readonly config: EmailConfig = buildEmailConfig()) {
        if (!config.ready) {
            log.info({
                status: getEmailConfigurationStatus(config),
            }, 'SMTP unavailable; email delivery is disabled');
        }
    }

    // nodemailer loads on the first send instead of on every cold start.
    private getTransporter(): Promise<Transporter> {
        const { config } = this;
        if (!this.shutdownRegistered) {
            this.shutdownRegistered = true;
            registerShutdownHook(() => this.close());
        }
        const usePool = !Boolean(process.env.VERCEL);
        this.transporter ??= import('nodemailer').then(({ default: nodemailer }) => nodemailer.createTransport({
            ...(usePool ? { pool: true, maxConnections: 3, maxMessages: 100 } : {}),
            host: config.host,
            port: config.port,
            secure: config.secure,
            auth: {
                user: config.user,
                pass: config.password,
            },
            connectionTimeout: config.timeoutMs,
            greetingTimeout: config.timeoutMs,
            socketTimeout: config.timeoutMs,
            dnsTimeout: config.timeoutMs,
            socketCloseTimeout: Math.min(config.timeoutMs, 5_000),
        } as Parameters<typeof nodemailer.createTransport>[0])).catch((error) => {
            this.transporter = null;
            throw error;
        });
        return this.transporter;
    }

    async close(): Promise<void> {
        const pending = this.transporter;
        this.transporter = null;
        if (!pending) return;
        try {
            const transporter = await pending;
            transporter.close();
        } catch {
            // Ignore shutdown errors on uninitialized transport.
        }
    }

    async sendEmail(options: EmailOptions): Promise<EmailDeliveryResult> {
        const safeTo = options.to.replace(/[\r\n\0]+/g, ' ').trim();
        const safeSubject = options.subject.replace(/[\r\n\0]+/g, ' ').trim();
        if (!this.config.ready) {
            log.warn('Email not sent: SMTP is not configured');
            return {
                sent: false,
                status: 'not_configured',
                error: this.config.validationErrors[0] || 'SMTP is not configured',
            };
        }

        const totalTimeoutMs = Math.min(this.config.timeoutMs * 2, 60_000);
        let sendTimer: ReturnType<typeof setTimeout> | undefined;
        try {
            const transporter = await this.getTransporter();
            const info = await Promise.race([
                transporter.sendMail({
                    from: this.config.from,
                    to: safeTo,
                    subject: safeSubject,
                    text: options.text,
                    html: options.html,
                }),
                new Promise<never>((_resolve, reject) => {
                    sendTimer = setTimeout(() => reject(new Error('SMTP send deadline exceeded')), totalTimeoutMs);
                    sendTimer.unref?.();
                }),
            ]);
            return { sent: true, status: 'sent', messageId: info.messageId };
        } catch (error) {
            log.error({ err: error }, 'Failed to send email');
            return {
                sent: false,
                status: 'failed',
                error: 'Pengiriman email gagal.',
            };
        } finally {
            if (sendTimer) clearTimeout(sendTimer);
        }
    }

    async sendApprovalNotification(to: string, suratNomor: string, requesterName: string, link: string) {
        const safeLink = assertSafeEmailLink(link);
        const safeRequesterName = escapeHtml(requesterName);
        const safeSuratNomor = escapeHtml(suratNomor);
        const safeLinkHtml = escapeHtml(safeLink);
        const safeSubjectNomor = suratNomor.replace(/[\r\n]+/g, ' ').trim();
        return this.sendEmail({
            to,
            subject: `[SIMSA] Permohonan Review Surat: ${safeSubjectNomor}`,
            text: `Halo,\n\n${requesterName} telah mengajukan surat dengan nomor ${suratNomor} untuk Anda review.\n\nSilakan klik link berikut untuk melihat detail:\n${safeLink}\n\nTerima kasih.`,
            html: `
                <h3>Permohonan Review Surat</h3>
                <p>Halo,</p>
                <p><strong>${safeRequesterName}</strong> telah mengajukan surat dengan nomor <strong>${safeSuratNomor}</strong> untuk Anda review.</p>
                <p>Silakan klik tombol di bawah ini untuk melihat detail:</p>
                <a href="${safeLinkHtml}" style="background-color: #059669; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Review Surat</a>
                <br><br>
                <p>Terima kasih.</p>
            `
        });
    }
}

export const emailService = new EmailService();
