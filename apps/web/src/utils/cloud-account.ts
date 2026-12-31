import type { CloudSession } from '~/types'
import { consumeAuthCallback, startAuthLogin } from '@yunlefun/auth/client'
import { createHostLogin } from '@yunlefun/auth/host'
import { YLF_AUTH_ORIGIN, YLF_PLATFORM_API_RESOURCE } from '@yunlefun/auth/protocol'

export const WEB_RESUME_OIDC_STORAGE_KEY = 'ylf_web_resume_oidc_tx_v1'
export const WEB_RESUME_OIDC_SCOPES = 'openid profile email'

export interface WebResumeCloudConfig {
  apiBase: string
  authClientId: string
  authOrigin: string
  authRedirectUri: string
  authResource: string
  enabled: boolean
  loginEnabled: boolean
}

export type WebResumeLoginStartResult
  = | { status: 'authenticated', session: CloudSession }
    | { status: 'redirecting' }
    | { status: 'cancelled' }

export type WebResumeAuthCallbackResult
  = | { status: 'authenticated', session: CloudSession, returnTo: string }
    | { status: 'cancelled', returnTo: string }
    | { status: 'ignored' }

export function isSupportedWebResumeOrigin(origin: string): boolean {
  return origin === 'https://resume.yunle.fun'
    || origin === 'https://resume.yunle.localhost:3455'
}

export function resolveWebResumeAuthIssuer(authOrigin: string): string {
  return new URL('/api/auth', authOrigin).href
}

export function getWebResumeCloudConfig(): WebResumeCloudConfig {
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  return {
    apiBase: String(import.meta.env.VITE_YLF_CLOUD_API_BASE || '/api').replace(/\/$/, ''),
    authClientId: import.meta.env.VITE_YLF_AUTH_CLIENT_ID || 'web-resume-web',
    authOrigin: String(import.meta.env.VITE_YLF_AUTH_ORIGIN || YLF_AUTH_ORIGIN).replace(/\/+$/, ''),
    authRedirectUri: `${origin}/auth/callback`,
    authResource: import.meta.env.VITE_YLF_AUTH_RESOURCE || YLF_PLATFORM_API_RESOURCE,
    enabled: import.meta.env.VITE_YLF_CLOUD_ENABLED === 'true' && isSupportedWebResumeOrigin(origin),
    loginEnabled: (import.meta.env.VITE_YLF_LOGIN_ENABLED ?? import.meta.env.VITE_YLF_CLOUD_ENABLED) === 'true' && isSupportedWebResumeOrigin(origin),
  }
}

export async function fetchWebResumeSession(apiBase: string): Promise<CloudSession | undefined> {
  const response = await fetch(`${apiBase}/session`, {
    credentials: 'include',
    headers: { accept: 'application/json' },
  })
  if (response.status === 401)
    return undefined
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(readApiMessage(payload) || 'Unable to restore cloud session')
  return readCloudSession(payload)
}

export async function beginWebResumeLogin(
  config: WebResumeCloudConfig,
  options: {
    returnTo?: string
    verifySession?: () => Promise<CloudSession | undefined>
  } = {},
): Promise<WebResumeLoginStartResult> {
  let hostSession: CloudSession | undefined
  const hostLogin = createHostLogin({
    verifySession: async () => {
      hostSession = await (options.verifySession?.() ?? fetchWebResumeSession(config.apiBase))
      return Boolean(hostSession)
    },
  })
  const hostStatus = await hostLogin.login()
  if (hostStatus === 'ok' && hostSession)
    return { status: 'authenticated', session: hostSession }
  if (hostStatus === 'cancelled')
    return { status: 'cancelled' }
  if (hostStatus === 'phone_verification_required')
    throw new Error('A verified YunLeFun phone number is required')
  if (hostStatus !== 'unsupported')
    throw new Error('YunLeFun host authorization did not complete')

  await startAuthLogin({
    blockedReturnPaths: ['/auth/callback'],
    clientId: config.authClientId,
    issuer: resolveWebResumeAuthIssuer(config.authOrigin),
    redirectUri: config.authRedirectUri,
    resource: config.authResource,
    returnTo: options.returnTo ?? '/user',
    scope: WEB_RESUME_OIDC_SCOPES,
    storageKey: WEB_RESUME_OIDC_STORAGE_KEY,
  })
  return { status: 'redirecting' }
}

export async function completeWebResumeAuthCallback(
  config: WebResumeCloudConfig,
  search?: string,
): Promise<WebResumeAuthCallbackResult> {
  const expectedIssuer = resolveWebResumeAuthIssuer(config.authOrigin)
  const consumed = consumeAuthCallback({
    expectedIssuer,
    search,
    storageKey: WEB_RESUME_OIDC_STORAGE_KEY,
  })
  if (!consumed)
    return { status: 'ignored' }
  if (!consumed.ok) {
    if (consumed.error === 'access_denied')
      return { status: 'cancelled', returnTo: consumed.returnTo || '/user' }
    throw new Error(consumed.errorDescription || `YunLeFun login failed: ${consumed.error}`)
  }
  if (
    consumed.clientId !== config.authClientId
    || consumed.redirectUri !== config.authRedirectUri
    || consumed.resource !== config.authResource
    || consumed.issuer !== expectedIssuer
  ) {
    throw new Error('YunLeFun login configuration changed; please sign in again')
  }

  const response = await fetch(`${config.apiBase}/session/login`, {
    body: JSON.stringify({
      code: consumed.code,
      codeVerifier: consumed.codeVerifier,
      redirectUri: config.authRedirectUri,
    }),
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(readApiMessage(payload) || 'Web Resume session exchange failed')
  const session = readCloudSession(payload)
  if (!session)
    throw new Error('Web Resume session exchange returned invalid data')
  return {
    returnTo: consumed.returnTo || '/user',
    session,
    status: 'authenticated',
  }
}

export function readApiMessage(value: unknown): string | undefined {
  if (!isRecord(value))
    return undefined
  return typeof value.statusMessage === 'string'
    ? value.statusMessage
    : typeof value.message === 'string' ? value.message : undefined
}

export function readCloudSession(value: unknown): CloudSession | undefined {
  if (!isRecord(value) || !isRecord(value.session))
    return undefined
  const session = value.session
  if (!isRecord(session.user))
    return undefined
  const user = session.user
  if (typeof session.id !== 'string' || typeof user.uid !== 'string')
    return undefined
  if (user.accountStatus !== 'active' || user.phoneVerified !== true)
    return undefined
  return {
    id: session.id,
    user: {
      accountStatus: user.accountStatus,
      phoneVerified: user.phoneVerified,
      uid: user.uid,
      ...(typeof user.avatarUrl === 'string' ? { avatarUrl: user.avatarUrl } : {}),
      ...(typeof user.handle === 'string' ? { handle: user.handle } : {}),
      ...(typeof user.name === 'string' ? { name: user.name } : {}),
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export type CloudAccountProfile = Pick<CloudSession['user'], 'uid' | 'name' | 'handle' | 'avatarUrl'>

/** Presentation cache only: a server-confirmed session is required before restoring it. */
export function restoreCloudAccountProfile(session: CloudSession | undefined, cached: unknown): CloudSession | undefined {
  if (!session || !isRecord(cached) || cached.uid !== session.user.uid)
    return session
  const user = { ...session.user }
  for (const field of ['name', 'handle', 'avatarUrl'] as const) {
    if (user[field] === undefined && typeof cached[field] === 'string')
      user[field] = cached[field]
  }
  return { ...session, user }
}

/** Never persist session identifiers, credentials, or authorization flags. */
export function cloudAccountProfile(session: CloudSession | undefined): CloudAccountProfile | null {
  if (!session)
    return null
  const { uid, name, handle, avatarUrl } = session.user
  return { uid, name, handle, avatarUrl }
}
