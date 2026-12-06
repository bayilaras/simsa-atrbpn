import { loadAppProfile } from './app-profile.js';

/** Google sign-in through Better Auth. */
export function buildGoogleOAuthConfig(source: NodeJS.ProcessEnv = process.env) {
    const raw = source.GOOGLE_OAUTH_ENABLED?.trim().toLowerCase();
    const enabled = raw !== 'false';
    const validationErrors: string[] = [];
    const pendingRaw = source.GOOGLE_PENDING_SIGNUP_ENABLED?.trim().toLowerCase();
    if (pendingRaw && pendingRaw !== 'true' && pendingRaw !== 'false') {
        validationErrors.push('GOOGLE_PENDING_SIGNUP_ENABLED must be true or false');
    }
    if (raw && raw !== 'true' && raw !== 'false') {
        validationErrors.push('GOOGLE_OAUTH_ENABLED must be true or false');
    }
    if (!enabled && loadAppProfile(source) !== 'internal') {
        validationErrors.push('GOOGLE_OAUTH_ENABLED=false requires the internal profile');
    }

    const clientId = source.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = source.GOOGLE_CLIENT_SECRET?.trim() || '';
    const hasClientId = Boolean(clientId);
    const hasClientSecret = Boolean(clientSecret);
    if (hasClientId !== hasClientSecret) {
        validationErrors.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured together or both omitted');
    } else if (enabled && !hasClientId
        && (source.NODE_ENV === 'production' || source.VERCEL)) {
        validationErrors.push('Missing Google OAuth credentials in production: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET');
    } else if (enabled && hasClientId && (
        /^your-google-client-id\b/i.test(clientId)
        || /^your-google-client-secret\b/i.test(clientSecret)
    )) {
        validationErrors.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must not use example placeholder values');
    }
    return {
        enabled,
        configured: enabled && hasClientId && hasClientSecret && validationErrors.length === 0,
        pendingSignupEnabled: pendingRaw === 'true' && enabled && validationErrors.length === 0,
        validationErrors,
    };
}

export function assertValidGoogleOAuthEnvironment(source: NodeJS.ProcessEnv = process.env): void {
    const config = buildGoogleOAuthConfig(source);
    if (config.validationErrors.length) throw new Error(config.validationErrors.join('; '));
}
