import type { CloudSession } from '~/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  beginWebResumeLogin,
  cloudAccountProfile,
  completeWebResumeAuthCallback,
  getWebResumeCloudConfig,
  isSupportedWebResumeOrigin,
  readApiMessage,
  readCloudSession,
  restoreCloudAccountProfile,
  WEB_RESUME_OIDC_SCOPES,
  WEB_RESUME_OIDC_STORAGE_KEY,
} from './cloud-account'

const authMocks = vi.hoisted(() => ({
  consumeAuthCallback: vi.fn(),
  createHostLogin: vi.fn(),
  startAuthLogin: vi.fn(),
}))

vi.mock('@yunlefun/auth/client', () => ({
  consumeAuthCallback: authMocks.consumeAuthCallback,
  startAuthLogin: authMocks.startAuthLogin,
}))

vi.mock('@yunlefun/auth/host', () => ({
  createHostLogin: authMocks.createHostLogin,
}))

const sampleSession: CloudSession = {
  id: 'session-1',
  user: {
    accountStatus: 'active',
    name: 'Yun',
    phoneVerified: true,
    uid: 'user-1',
  },
}

const sampleConfig = {
  apiBase: '/api',
  authClientId: 'web-resume-web',
  authOrigin: 'https://auth.yunle.fun',
  authRedirectUri: 'https://resume.yunle.fun/auth/callback',
  authResource: 'https://api.yunle.fun',
  enabled: false,
  loginEnabled: true,
}

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('cloud account response parsing', () => {
  it('enables main-domain login separately from cloud sync and keeps mirrors local', () => {
    vi.stubEnv('VITE_YLF_LOGIN_ENABLED', 'true')
    vi.stubEnv('VITE_YLF_CLOUD_ENABLED', 'false')
    vi.stubGlobal('window', { location: { origin: 'https://resume.yunle.fun' } })
    expect(getWebResumeCloudConfig()).toMatchObject({
      apiBase: '/api',
      authClientId: 'web-resume-web',
      authOrigin: 'https://auth.yunle.fun',
      authRedirectUri: 'https://resume.yunle.fun/auth/callback',
      authResource: 'https://api.yunle.fun',
      enabled: false,
      loginEnabled: true,
    })
    vi.stubGlobal('window', { location: { origin: 'https://resume.elpsy.cn' } })
    expect(getWebResumeCloudConfig()).toMatchObject({ loginEnabled: false, enabled: false })
  })

  it('enables login only on the registered production and development origins', () => {
    expect(isSupportedWebResumeOrigin('https://resume.yunle.fun')).toBe(true)
    expect(isSupportedWebResumeOrigin('https://resume.yunle.localhost:3455')).toBe(true)
    expect(isSupportedWebResumeOrigin('https://resume.yunle.localhost:3000')).toBe(false)
    expect(isSupportedWebResumeOrigin('https://resume.example.com')).toBe(false)
    expect(isSupportedWebResumeOrigin('http://resume.yunle.fun')).toBe(false)
  })

  it('accepts only the public session shape', () => {
    expect(readCloudSession({
      session: {
        id: 'session-1',
        user: {
          accountStatus: 'active',
          name: 'Yun',
          phoneVerified: true,
          uid: 'user-1',
        },
      },
    })).toEqual(sampleSession)
    expect(readCloudSession({ session: { id: 'session-1', user: { uid: 'user-1' } } })).toBeUndefined()
    expect(readCloudSession({
      session: {
        id: 'session-1',
        user: { accountStatus: 'suspended', phoneVerified: true, uid: 'user-1' },
      },
    })).toBeUndefined()
  })

  it('returns only documented API error fields', () => {
    expect(readApiMessage({ statusMessage: 'safe' })).toBe('safe')
    expect(readApiMessage({ internal: 'secret' })).toBeUndefined()
  })
})

describe('web Resume OIDC login flow', () => {
  it('redirects with PKCE parameters when native host login is unsupported', async () => {
    authMocks.createHostLogin.mockReturnValue({
      login: vi.fn(async () => 'unsupported'),
    })
    authMocks.startAuthLogin.mockResolvedValue({ state: 'st', url: 'https://auth.yunle.fun/authorize' })

    const result = await beginWebResumeLogin(sampleConfig, { returnTo: '/editor' })
    expect(result).toEqual({ status: 'redirecting' })
    expect(authMocks.startAuthLogin).toHaveBeenCalledWith({
      blockedReturnPaths: ['/auth/callback'],
      clientId: 'web-resume-web',
      issuer: 'https://auth.yunle.fun/api/auth',
      redirectUri: 'https://resume.yunle.fun/auth/callback',
      resource: 'https://api.yunle.fun',
      returnTo: '/editor',
      scope: WEB_RESUME_OIDC_SCOPES,
      storageKey: WEB_RESUME_OIDC_STORAGE_KEY,
    })
  })

  it('returns verified host session and does not fall back on non-unsupported host outcomes', async () => {
    authMocks.createHostLogin.mockImplementationOnce((opts: { verifySession: () => Promise<boolean> }) => ({
      login: async () => await opts.verifySession() ? 'ok' : 'failed',
    }))
    await expect(beginWebResumeLogin(sampleConfig, {
      verifySession: async () => sampleSession,
    })).resolves.toEqual({ session: sampleSession, status: 'authenticated' })
    expect(authMocks.startAuthLogin).not.toHaveBeenCalled()

    authMocks.createHostLogin.mockReturnValueOnce({ login: vi.fn(async () => 'cancelled') })
    await expect(beginWebResumeLogin(sampleConfig)).resolves.toEqual({ status: 'cancelled' })
    expect(authMocks.startAuthLogin).not.toHaveBeenCalled()

    authMocks.createHostLogin.mockReturnValueOnce({ login: vi.fn(async () => 'phone_verification_required') })
    await expect(beginWebResumeLogin(sampleConfig)).rejects.toThrow('verified YunLeFun phone number')
    expect(authMocks.startAuthLogin).not.toHaveBeenCalled()

    authMocks.createHostLogin.mockReturnValueOnce({ login: vi.fn(async () => 'failed') })
    await expect(beginWebResumeLogin(sampleConfig)).rejects.toThrow('host authorization did not complete')
    expect(authMocks.startAuthLogin).not.toHaveBeenCalled()
  })

  it('exchanges PKCE authorization code with Drive BFF and handles cancellation or errors', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true, session: sampleSession }))
    vi.stubGlobal('fetch', fetchMock)

    authMocks.consumeAuthCallback.mockReturnValueOnce({
      clientId: 'web-resume-web',
      code: 'auth-code-123',
      codeVerifier: 'verifier-456',
      issuer: 'https://auth.yunle.fun/api/auth',
      ok: true,
      redirectUri: 'https://resume.yunle.fun/auth/callback',
      resource: 'https://api.yunle.fun',
      returnTo: '/editor',
      scope: WEB_RESUME_OIDC_SCOPES,
    })

    const result = await completeWebResumeAuthCallback(sampleConfig, '?code=auth-code-123&state=abc')
    expect(result).toEqual({
      returnTo: '/editor',
      session: sampleSession,
      status: 'authenticated',
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/session/login', {
      body: JSON.stringify({
        code: 'auth-code-123',
        codeVerifier: 'verifier-456',
        redirectUri: 'https://resume.yunle.fun/auth/callback',
      }),
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    })

    authMocks.consumeAuthCallback.mockReturnValueOnce({
      error: 'access_denied',
      ok: false,
      returnTo: '/settings',
    })
    await expect(completeWebResumeAuthCallback(sampleConfig, '?error=access_denied&state=abc'))
      .resolves
      .toEqual({ returnTo: '/settings', status: 'cancelled' })

    authMocks.consumeAuthCallback.mockReturnValueOnce({
      clientId: 'other-client',
      code: 'auth-code-123',
      codeVerifier: 'verifier-456',
      issuer: 'https://auth.yunle.fun/api/auth',
      ok: true,
      redirectUri: 'https://resume.yunle.fun/auth/callback',
      resource: 'https://api.yunle.fun',
      scope: WEB_RESUME_OIDC_SCOPES,
    })
    await expect(completeWebResumeAuthCallback(sampleConfig, '?code=auth-code-123&state=abc'))
      .rejects
      .toThrow('configuration changed')

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ statusMessage: 'Phone required' }, { status: 403 })))
    authMocks.consumeAuthCallback.mockReturnValueOnce({
      clientId: 'web-resume-web',
      code: 'auth-code-123',
      codeVerifier: 'verifier-456',
      issuer: 'https://auth.yunle.fun/api/auth',
      ok: true,
      redirectUri: 'https://resume.yunle.fun/auth/callback',
      resource: 'https://api.yunle.fun',
      scope: WEB_RESUME_OIDC_SCOPES,
    })
    await expect(completeWebResumeAuthCallback(sampleConfig, '?code=auth-code-123&state=abc'))
      .rejects
      .toThrow('Phone required')
  })
})

describe('account display profile restoration', () => {
  const session = { id: 'server-session', user: { uid: 'user-1', accountStatus: 'active' as const, phoneVerified: true } }
  const cached = { uid: 'user-1', name: 'Yun', handle: 'yun', id: 'untrusted', phoneVerified: false }

  it('restores display fields only after the server confirms the same account', () => {
    expect(restoreCloudAccountProfile(session, cached)).toEqual({
      ...session,
      user: { ...session.user, name: 'Yun', handle: 'yun' },
    })
    expect(restoreCloudAccountProfile(undefined, cached)).toBeUndefined()
    expect(restoreCloudAccountProfile(session, { ...cached, uid: 'someone-else' })).toEqual(session)
  })

  it('keeps fresh profile fields and discards invalid cached fields', () => {
    const fresh = { ...session, user: { ...session.user, name: 'Updated' } }
    expect(restoreCloudAccountProfile(fresh, { ...cached, handle: 123 })).toEqual(fresh)
  })

  it('persists presentation fields only and clears them without a session', () => {
    expect(cloudAccountProfile(restoreCloudAccountProfile(session, cached))).toEqual({ uid: 'user-1', name: 'Yun', handle: 'yun' })
    expect(cloudAccountProfile(undefined)).toBeNull()
  })
})
