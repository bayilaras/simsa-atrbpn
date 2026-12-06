import process from 'node:process'
import { deploymentEnv, routes } from '@vercel/config/v1'

const PRODUCTION_BACKEND_ORIGIN = 'https://simsa-backend.vercel.app'
const PROTECTION_BYPASS_ENV = 'BACKEND_VERCEL_PROTECTION_BYPASS'
const DEPLOYMENT_BUILD = Object.freeze({
  framework: 'vite',
  installCommand: 'npm ci --include=dev',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  // Production is staged explicitly with `vercel --prod --skip-domain`,
  // verified, and then promoted. A merge to main must never bypass that gate.
  git: Object.freeze({
    deploymentEnabled: Object.freeze({ main: false }),
  }),
})
const PRODUCTION_BACKEND_HOSTS = new Set([
  'simsa-backend.vercel.app',
  'simsa-backend-bayilaras-projects.vercel.app',
])
const PRODUCTION_GIT_BRANCHES = new Set(['main', 'master', 'production'])
const KNOWN_DEPLOYMENT_ENVIRONMENTS = new Set(['production', 'preview', 'development'])
// Keep API/file responses under backend policy: its PDF responses must remain
// embeddable by this SPA. This pattern covers direct index.html and deep links.
// Probe proxies match only /health and /ready exactly. Their unmatched subpaths
// fall through to HTML and must receive the same policy as every other SPA path.
const FRONTEND_PATH = '/((?!api(?:/|$)|health$|ready$).*)'
const FRONTEND_ROUTE = '^' + FRONTEND_PATH + '$'
// Vite writes content-hashed file names under /assets, so a file at a given
// URL never changes. index.html, sw.js, registerSW.js and manifest.json keep
// Vercel's default revalidation, so a release is picked up on the next load.
const IMMUTABLE_ASSET_PATH = '/assets/(.*)'
const IMMUTABLE_ASSET_ROUTE = '^/assets/(.*)$'
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'
const SW_CACHE_CONTROL = 'no-cache, no-store, must-revalidate'
const REVALIDATE_CACHE_CONTROL = 'public, max-age=0, must-revalidate'
const REVALIDATE_SHELL_PATH = '/(index\\.html|registerSW\\.js|simsa-build\\.json|manifest\\.json)'
const REVALIDATE_SHELL_ROUTE = '^/(?:index\\.html|registerSW\\.js|simsa-build\\.json|manifest\\.json)$'
const STATIC_ASSET_EXCLUSION = 'api(?:/|$)|index\\.html$|assets(?:/|$)|icons(?:/|$)|logo-simsa(?:-96)?\\.png$|manifest\\.json$|simsa-build\\.json$|favicon\\.ico$|robots\\.txt$|registerSW\\.js$|sw\\.js$|workbox-[^/]+\\.js$'
const PREVIEW_SCRIPT_HASH = "'sha256-UJuKwoqlC+F7kA0boK+uzhdPCF/csE9eCe8rJ3SZQhs='"

function frontendSecurityHeaders(unavailable = false) {
  // Google sign-in is a top-level redirect through the backend, so no Google
  // origin needs script, connect, or frame access here.
  const csp = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    unavailable ? `script-src 'self' ${PREVIEW_SCRIPT_HASH}` : "script-src 'self'",
    // Radix positioning, chart sizing, and the maintenance shell use inline styles.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    // The only remote images are Google account photos (src/lib/foto-profil.js).
    "img-src 'self' data: blob: https://*.googleusercontent.com",
    unavailable ? "connect-src 'self'"
      // Blob's client SDK uses both the exact endpoint and paths beneath it.
      // CSP without the trailing slash matches only the exact path.
      : "connect-src 'self' https://vercel.com/api/blob https://vercel.com/api/blob/ https://*.blob.vercel-storage.com",
    // The PDF viewer embeds same-origin blob: documents.
    unavailable ? "frame-src 'none'" : "frame-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' blob:",
  ].join('; ')
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Unchanged on purpose: the PDF viewer and print views open same-origin
    // about:blank/blob: windows from the SPA.
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  }
}
const PROTECTED_SPA_FALLBACK = Object.freeze({
  // Low-level routes run before filesystem lookup. Exclude the rewrite
  // destination and every static path emitted/copied by Vite/PWA so assets are
  // served normally (or return 404 when missing) and /index.html cannot loop.
  src: `^/(?!${STATIC_ASSET_EXCLUSION})(.*)$`,
  dest: '/index.html',
})

function normalizeProxyOrigin(value, deploymentEnvironment) {
  const configuredOrigin = value.trim()
  let parsed

  try {
    parsed = new URL(configuredOrigin)
  } catch {
    throw new Error('API_PROXY_ORIGIN must be a valid absolute origin.')
  }

  const isLocalDevelopment = deploymentEnvironment === 'development'
    && parsed.protocol === 'http:'
    && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)

  if ((parsed.protocol !== 'https:' && !isLocalDevelopment)
    || parsed.username
    || parsed.password
    || parsed.pathname !== '/'
    || parsed.search
    || parsed.hash) {
    throw new Error('API_PROXY_ORIGIN must be an HTTPS origin without credentials, path, query, or fragment.')
  }

  // DNS names with and without a trailing dot resolve to the same host. Store a
  // canonical form so the Preview deny rules cannot be bypassed with an FQDN.
  parsed.hostname = parsed.hostname.replace(/\.+$/, '').toLowerCase()
  return parsed.origin
}

function vercelBranchSlug(gitCommitRef) {
  return gitCommitRef
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function isUnsafeNonProductionBackendTarget(origin, gitCommitRef) {
  const hostname = new URL(origin).hostname
  if (PRODUCTION_BACKEND_HOSTS.has(hostname)) return true

  const isSimsaVercelHost = hostname.startsWith('simsa-backend-')
    && hostname.endsWith('-bayilaras-projects.vercel.app')
  if (!isSimsaVercelHost) return false

  // Direct deployment URLs do not reveal whether they are Preview or
  // Production. For this Vercel project, only accept the branch alias matching
  // the frontend's own Git ref. This also prevents a Preview frontend from
  // selecting the `git-main` alias.
  const branchSlug = vercelBranchSlug(gitCommitRef)
  if (!branchSlug || PRODUCTION_GIT_BRANCHES.has(branchSlug)) return true

  const expectedBranchAlias = `simsa-backend-git-${branchSlug}-bayilaras-projects.vercel.app`
  return hostname !== expectedBranchAlias
}

function isManagedSimsaVercelPreview(origin) {
  const hostname = new URL(origin).hostname
  return hostname.startsWith('simsa-backend-git-')
    && hostname.endsWith('-bayilaras-projects.vercel.app')
}

function isManagedSimsaVercelCandidate(origin) {
  // Only this project's immutable deployment hosts may receive the backend
  // credential. Canonical aliases and unrelated origins never receive it.
  return /^simsa-backend-[a-z0-9]{9,32}-bayilaras-projects\.vercel\.app$/.test(new URL(origin).hostname)
}

function proxyRewrite(source, destination, useProtectionBypass) {
  if (!useProtectionBypass) return routes.rewrite(source, destination)

  // deploymentEnv emits only a routing-layer placeholder. The secret value is
  // resolved by Vercel at request time and is never serialized into the SPA.
  return routes.rewrite(source, destination, {
    requestHeaders: {
      'x-vercel-protection-bypass': deploymentEnv(PROTECTION_BYPASS_ENV),
    },
  })
}

function unprovisionedPreviewConfig() {
  const securityHeaders = frontendSecurityHeaders(true)
  const noStoreHeaders = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
  }

  return {
    ...DEPLOYMENT_BUILD,
    buildCommand: 'node scripts/build-preview-unavailable.mjs',
    routes: [
      { src: FRONTEND_ROUTE, headers: securityHeaders, continue: true },
      {
        src: '^/sw\\.js$',
        headers: {
          ...noStoreHeaders,
          'Content-Type': 'application/javascript; charset=utf-8',
          'Service-Worker-Allowed': '/',
        },
        continue: true,
      },
      {
        src: '^/(?:api(?:/.*)?|health|ready)$',
        dest: '/preview-unavailable.json',
        status: 503,
        headers: {
          ...noStoreHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Retry-After': '300',
        },
      },
      {
        // Exclude both rewrite destinations so Vercel can resolve the static
        // file instead of feeding it through this catch-all again.
        src: '^/(?!preview-unavailable\\.(?:html|json)$|sw\\.js$)(.*)$',
        dest: '/preview-unavailable.html',
        status: 503,
        headers: {
          ...noStoreHeaders,
          'Content-Type': 'text/html; charset=utf-8',
          'Retry-After': '300',
        },
      },
    ],
  }
}

export function createVercelConfig({
  deploymentEnvironment = process.env.VERCEL_ENV?.trim() ?? '',
  proxyOrigin = process.env.API_PROXY_ORIGIN?.trim() ?? '',
  gitCommitRef = process.env.VERCEL_GIT_COMMIT_REF?.trim() ?? '',
  protectionBypassConfigured = Boolean(process.env[PROTECTION_BYPASS_ENV]?.trim()),
  metadataMode = process.env.SIMSA_VERCEL_METADATA_ENABLED ?? '',
  verifyCandidateSource = process.env.SIMSA_VERIFY_CANDIDATE_SOURCE ?? '',
} = {}) {
  if (!['', '1'].includes(verifyCandidateSource)) {
    throw new Error('SIMSA_VERIFY_CANDIDATE_SOURCE must be empty or 1.')
  }
  if (!['', 'false', 'true'].includes(metadataMode)) {
    throw new Error('SIMSA_VERCEL_METADATA_ENABLED must be true or false.')
  }
  const ordinaryBuild = metadataMode === 'true' ? {
    ...DEPLOYMENT_BUILD,
    buildCommand: 'node scripts/build-vercel-metadata.mjs',
    outputDirectory: 'dist-vercel-metadata',
  } : DEPLOYMENT_BUILD
  const deploymentBuild = verifyCandidateSource === '1' ? {
    ...ordinaryBuild,
    buildCommand: 'node ../scripts/verify-candidate-source.mjs frontend && ' + ordinaryBuild.buildCommand,
  } : ordinaryBuild
  if (!KNOWN_DEPLOYMENT_ENVIRONMENTS.has(deploymentEnvironment)) {
    return unprovisionedPreviewConfig()
  }

  if (deploymentEnvironment !== 'production' && !proxyOrigin) {
    return unprovisionedPreviewConfig()
  }

  const apiOrigin = proxyOrigin
    ? normalizeProxyOrigin(proxyOrigin, deploymentEnvironment)
    : PRODUCTION_BACKEND_ORIGIN

  if (deploymentEnvironment !== 'production' && isUnsafeNonProductionBackendTarget(apiOrigin, gitCommitRef)) {
    throw new Error('Non-Production deployment cannot proxy to the production SIMSA backend.')
  }

  const useProtectionBypass = (deploymentEnvironment === 'preview'
    && isManagedSimsaVercelPreview(apiOrigin))
    || (deploymentEnvironment === 'production' && isManagedSimsaVercelCandidate(apiOrigin))

  if (useProtectionBypass && !protectionBypassConfigured) {
    throw new Error(`Deployment targeting a protected Vercel backend requires ${PROTECTION_BYPASS_ENV}.`)
  }

  const proxyRules = [
    proxyRewrite('/api/:path((?!internal-malware-scan(?:\\.js)?(?:/|$)).*)', `${apiOrigin}/api/:path`, useProtectionBypass),
    proxyRewrite('/health', `${apiOrigin}/health`, useProtectionBypass),
    proxyRewrite('/ready', `${apiOrigin}/ready`, useProtectionBypass),
  ]
  const spaFallback = routes.rewrite(`/((?!${STATIC_ASSET_EXCLUSION}).*)`, '/index.html')
  const securityHeaders = frontendSecurityHeaders()

  if (useProtectionBypass) {
    // Header transforms require the low-level routes format. The fallback's
    // negative lookahead leaves Vite/PWA asset paths to normal filesystem
    // serving instead of rewriting them to index.html.
    return {
      ...deploymentBuild,
      routes: [
        ...proxyRules,
        { src: '^/api/internal-malware-scan(?:\\.js)?(?:/.*)?$', status: 404 },
        { src: FRONTEND_ROUTE, headers: securityHeaders, continue: true },
        { src: IMMUTABLE_ASSET_ROUTE, headers: { 'Cache-Control': IMMUTABLE_CACHE_CONTROL }, continue: true },
        { src: '^/sw\\.js$', headers: { 'Cache-Control': SW_CACHE_CONTROL }, continue: true },
        { src: REVALIDATE_SHELL_ROUTE, headers: { 'Cache-Control': REVALIDATE_CACHE_CONTROL }, continue: true },
        PROTECTED_SPA_FALLBACK,
      ],
    }
  }

  return {
    ...deploymentBuild,
    headers: [
      routes.header(FRONTEND_PATH, Object.entries(securityHeaders).map(([key, value]) => ({ key, value }))),
      routes.header(IMMUTABLE_ASSET_PATH, [{ key: 'Cache-Control', value: IMMUTABLE_CACHE_CONTROL }]),
      routes.header('/sw.js', [{ key: 'Cache-Control', value: SW_CACHE_CONTROL }]),
      routes.header(REVALIDATE_SHELL_PATH, [{ key: 'Cache-Control', value: REVALIDATE_CACHE_CONTROL }]),
    ],
    rewrites: [...proxyRules, spaFallback],
  }
}

export const config = createVercelConfig()
