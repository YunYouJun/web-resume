import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { overrideResume } from '~/utils/resume'
import { useAppStore } from './app'
import { useCloudStore } from './cloud'
import { locateYamlPath, useEditorStore } from './editor'
import { useUserStore } from './user'

const authMocks = vi.hoisted(() => ({
  beginWebResumeLogin: vi.fn(),
  completeWebResumeAuthCallback: vi.fn(),
  fetchWebResumeSession: vi.fn(async () => ({
    id: 'sess-1',
    user: { accountStatus: 'active', name: 'Tester', phoneVerified: true, uid: 'u1' },
  })),
  readApiMessage: vi.fn(() => undefined as string | undefined),
}))

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}))

vi.mock('~/utils/cloud-account', () => ({
  beginWebResumeLogin: authMocks.beginWebResumeLogin,
  cloudAccountProfile: (session: any) => session ? { uid: session.user.uid } : null,
  completeWebResumeAuthCallback: authMocks.completeWebResumeAuthCallback,
  fetchWebResumeSession: authMocks.fetchWebResumeSession,
  getWebResumeCloudConfig: () => ({
    apiBase: '/api',
    authClientId: 'web-resume-web',
    authOrigin: 'https://auth.yunle.fun',
    authRedirectUri: 'https://resume.yunle.fun/auth/callback',
    authResource: 'https://api.yunle.fun',
    enabled: true,
    loginEnabled: true,
  }),
  readApiMessage: authMocks.readApiMessage,
  restoreCloudAccountProfile: (session: any) => session,
}))

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, reject, resolve }
}

describe('overrideResume immutability', () => {
  it('does not mutate the raw resume object when applying local profile overrides', () => {
    const raw = {
      basics: { label: 'Engineer', name: 'Original Name' },
      contact: {
        blog: { href: 'https://example.com', icon: 'ri:earth-line', label: 'Blog' },
        email: { href: 'mailto:raw@example.com', icon: 'ri:mail-line', label: 'raw@example.com' },
        phone: { href: 'tel:13800000000', icon: 'ri:phone-line', label: '13800000000' },
      },
    }
    const overridden = overrideResume(raw, {
      email: 'local@example.com',
      name: 'Local Override',
      phone: '13999999999',
    })
    expect(overridden.basics.name).toBe('Local Override')
    expect(overridden.contact.email.label).toBe('local@example.com')
    expect(overridden.contact.phone.label).toBe('13999999999')
    expect(raw.basics.name).toBe('Original Name')
    expect(raw.contact.email.label).toBe('raw@example.com')
    expect(raw.contact.phone.label).toBe('13800000000')
  })
})

describe('locateYamlPath array indices', () => {
  it('locates the exact indexed item including keys immediately after a dash', () => {
    const source = [
      'work:',
      '  - name: First Co',
      '    startDate: 2020-01',
      '  - startDate: invalid-date',
      '    name: Second Co',
    ].join('\n')

    expect(locateYamlPath(source, '/work/1/startDate must match pattern')).toEqual({
      column: 5,
      line: 4,
    })
    expect(locateYamlPath(source, '/work/0/startDate must match pattern')).toEqual({
      column: 5,
      line: 3,
    })
  })
})

describe('cloud store concurrency', () => {
  beforeEach(() => {
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('nextTick', nextTick)
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('shallowRef', shallowRef)
    vi.stubGlobal('useStorage', (_key: string, initialValue: unknown) => ref(initialValue))
    vi.stubGlobal('useI18n', () => ({
      t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key,
    }))
    authMocks.beginWebResumeLogin.mockReset()
    authMocks.completeWebResumeAuthCallback.mockReset()
    authMocks.fetchWebResumeSession.mockReset()
    authMocks.fetchWebResumeSession.mockResolvedValue({
      id: 'sess-1',
      user: { accountStatus: 'active', name: 'Tester', phoneVerified: true, uid: 'u1' },
    })
    authMocks.readApiMessage.mockReset()
    authMocks.readApiMessage.mockReturnValue(undefined)
    vi.stubGlobal('useAppStore', useAppStore)
    vi.stubGlobal('useEditorStore', useEditorStore)
    vi.stubGlobal('useUserStore', useUserStore)
    vi.stubGlobal('crypto', {
      subtle: {
        digest: async () => new Uint8Array([1, 2, 3]).buffer,
      },
    })
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('queues saves for document B after switching while document A is uploading', async () => {
    const saveBegun: string[] = []
    const delayedUpload = createDeferred<Response>()
    let uploadCall = 0

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents') {
        return Response.json({
          documents: [
            { _id: 'doc_A', name: 'A', updatedAt: 1, validationStatus: 'valid', version: 1 },
            { _id: 'doc_B', name: 'B', updatedAt: 1, validationStatus: 'valid', version: 1 },
          ],
          quota: { quotaBytes: 1000, usedBytes: 0 },
        })
      }
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A')
        return Response.json({ document: { _id: 'doc_A', name: 'A', updatedAt: 1, validationStatus: 'valid', version: 1 }, text: 'A text' })
      if (url === '/api/documents/doc_B')
        return Response.json({ document: { _id: 'doc_B', name: 'B', updatedAt: 1, validationStatus: 'valid', version: 1 }, text: 'B text' })
      if (url === '/api/documents/save') {
        const body = JSON.parse(String(init?.body))
        saveBegun.push(body.name)
        return Response.json({
          conflictCreated: false,
          document: { _id: body.documentId, name: body.name, updatedAt: 2, validationStatus: 'valid', version: 2 },
          reservationId: `res_${saveBegun.length}`,
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-')) {
        uploadCall += 1
        if (uploadCall === 1)
          return delayedUpload.promise
        return new Response(null, { status: 200 })
      }
      if (url.includes('/complete')) {
        const last = saveBegun.at(-1)
        return Response.json({ _id: `doc_${last}`, name: last, updatedAt: 2, validationStatus: 'valid', version: 2 })
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')
    editor.setResumeText('A modified')
    const saveA = cloud.saveCurrentResume()
    await Promise.resolve()
    await Promise.resolve()

    await cloud.openDocument('doc_B')
    editor.setResumeText('B modified')
    const saveB = cloud.saveCurrentResume()
    delayedUpload.resolve(new Response(null, { status: 200 }))
    await saveA
    await saveB

    expect(saveBegun).toEqual(['A', 'B'])
    expect(cloud.activeBinding?.name).toBe('B')
  })

  it('ignores stale cloud open responses after detaching for a local import', async () => {
    const delayedOpen = createDeferred<Response>()

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents') {
        return Response.json({
          documents: [
            { _id: 'doc_A', name: 'A', updatedAt: 1, validationStatus: 'valid', version: 1 },
            { _id: 'doc_B', name: 'B', updatedAt: 1, validationStatus: 'valid', version: 1 },
          ],
          quota: { quotaBytes: 1000, usedBytes: 0 },
        })
      }
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_C')
        return delayedOpen.promise
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    const app = useAppStore()
    await cloud.bootstrap()

    const openC = cloud.openDocument('doc_C')
    cloud.detachActiveDocument()
    editor.setResumeText('local imported resume')
    app.curResume = { title: 'local.yml', url: '' }

    delayedOpen.resolve(Response.json({
      document: { _id: 'doc_C', name: 'C', updatedAt: 1, validationStatus: 'valid', version: 1 },
      text: 'C text',
    }))
    await openC

    expect(editor.resumeText).toBe('local imported resume')
    expect(cloud.activeBinding).toBeNull()
    expect(app.curResume.title).toBe('local.yml')
  })

  it('tracks unsaved changes, updates baseline on save, and handles conflict state', async () => {
    let conflict = false
    const activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents')
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A') {
        return Response.json({
          document: activeDocs[0],
          text: 'initial yaml',
        })
      }
      if (url === '/api/documents/save') {
        const body = JSON.parse(String(init?.body))
        const docName = conflict ? 'Alpha (conflict).resume.yml' : body.name
        const docId = conflict ? 'doc_conflict' : 'doc_A'
        return Response.json({
          conflictCreated: conflict,
          document: { _id: docId, name: docName, updatedAt: 2, validationStatus: 'valid', version: conflict ? 1 : 2 },
          reservationId: conflict ? 'res_conflict' : 'res_normal',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: 200 })
      if (url.endsWith('/res_normal/complete')) {
        activeDocs[0] = { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 2 }
        return Response.json(activeDocs[0])
      }
      if (url.endsWith('/res_conflict/complete')) {
        const conflictDoc = { _id: 'doc_conflict', name: 'Alpha (conflict).resume.yml', updatedAt: 3, validationStatus: 'valid', version: 1 }
        activeDocs.push(conflictDoc)
        return Response.json(conflictDoc)
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    const app = useAppStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')

    expect(app.toast).toEqual({ description: 'cloud.toast_loaded', title: 'Alpha.resume.yml' })
    expect(cloud.hasUnsavedChanges).toBe(false)

    editor.setResumeText('updated yaml')
    expect(cloud.hasUnsavedChanges).toBe(true)

    await cloud.saveCurrentResume()
    expect(cloud.hasUnsavedChanges).toBe(false)
    expect(editor.loadedResumeText).toBe('updated yaml')
    expect(cloud.conflictCreated).toBe(false)
    expect(app.toast).toEqual({ description: 'Alpha.resume.yml', title: 'cloud.toast_saved' })

    conflict = true
    editor.setResumeText('conflicting yaml')
    expect(cloud.hasUnsavedChanges).toBe(true)
    await cloud.saveCurrentResume()

    expect(cloud.conflictCreated).toBe(true)
    expect(cloud.conflictDocumentName).toBe('Alpha (conflict).resume.yml')
    expect(cloud.activeBinding).toEqual({
      documentId: 'doc_conflict',
      name: 'Alpha (conflict).resume.yml',
      version: 1,
    })
    expect(app.curResume.title).toBe('Alpha (conflict).resume.yml')
    expect(app.toast).toEqual({
      description: 'Alpha (conflict).resume.yml',
      title: 'cloud.toast_conflict_saved',
    })

    cloud.dismissConflict()
    expect(cloud.conflictCreated).toBe(false)
    expect(cloud.conflictDocumentName).toBe('')

    conflict = true
    editor.setResumeText('another conflict')
    await cloud.saveCurrentResume()
    expect(cloud.conflictCreated).toBe(true)

    await cloud.openDocument('doc_A')
    expect(cloud.conflictCreated).toBe(false)
    expect(cloud.conflictDocumentName).toBe('')
  })

  it('localizes validation errors, keeps binding on invalid createDocument, and handles rename/trash/restore/logout', async () => {
    let activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    let trashedDocs: typeof activeDocs = []

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/session' && init?.method === 'DELETE')
        return new Response(null, { status: 204 })
      if (url === '/api/documents')
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: trashedDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A' && !init?.method)
        return Response.json({ document: activeDocs[0], text: 'resume text' })
      if (url === '/api/documents/doc_A' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        activeDocs = [{ ...activeDocs[0], name: body.name, version: 2 }]
        return Response.json(activeDocs[0])
      }
      if (url === '/api/documents/doc_A' && init?.method === 'DELETE') {
        trashedDocs = [...activeDocs]
        activeDocs = []
        return new Response(null, { status: 204 })
      }
      if (url === '/api/documents/doc_A/restore' && init?.method === 'POST') {
        activeDocs = [...trashedDocs]
        trashedDocs = []
        return Response.json(activeDocs[0])
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    const app = useAppStore()

    await expect(cloud.createDocument('Draft')).rejects.toThrow('cloud.error_sign_in_required')
    expect(cloud.errorMessage).toBe('cloud.error_sign_in_required')

    await cloud.bootstrap()
    await cloud.openDocument('doc_A')

    await expect(cloud.createDocument('   ')).rejects.toThrow('cloud.error_name_required')
    expect(cloud.activeBinding?.documentId).toBe('doc_A')

    editor.setResumeText('')
    await expect(cloud.createDocument('New Name')).rejects.toThrow('cloud.error_empty_content')
    expect(cloud.activeBinding?.documentId).toBe('doc_A')

    editor.setResumeText('x'.repeat(2 * 1024 * 1024 + 1))
    await expect(cloud.saveCurrentResume()).rejects.toThrow('cloud.error_too_large')
    expect(cloud.errorMessage).toBe('cloud.error_too_large')

    await expect(cloud.renameDocument('doc_A', '   ')).rejects.toThrow('cloud.error_name_required')
    await cloud.renameDocument('doc_A', '  Renamed.resume.yml  ')
    expect(cloud.activeBinding).toEqual({ documentId: 'doc_A', name: 'Renamed.resume.yml', version: 2 })
    expect(app.curResume.title).toBe('Renamed.resume.yml')
    expect(app.toast).toEqual({ description: 'Renamed.resume.yml', title: 'cloud.toast_renamed' })

    cloud.conflictCreated = true
    cloud.conflictDocumentName = 'Conflict.resume.yml'
    await cloud.trashDocument('doc_A')
    expect(cloud.activeBinding).toBeNull()
    expect(cloud.conflictCreated).toBe(false)
    expect(cloud.conflictDocumentName).toBe('')
    expect(cloud.hasUnsavedChanges).toBe(false)
    expect(app.toast).toEqual({ description: 'Renamed.resume.yml', title: 'cloud.toast_trashed' })

    await cloud.restoreDocument('doc_A')
    expect(cloud.documents).toHaveLength(1)
    expect(app.toast).toEqual({ description: 'Renamed.resume.yml', title: 'cloud.toast_restored' })

    await cloud.logout()
    expect(cloud.isAuthenticated).toBe(false)
    expect(app.toast).toEqual({ title: 'cloud.toast_logged_out' })
  })

  it('localizes known client errors and preserves server statusMessage', async () => {
    authMocks.beginWebResumeLogin.mockRejectedValueOnce(new Error('A verified YunLeFun phone number is required'))
    authMocks.completeWebResumeAuthCallback.mockRejectedValueOnce(new Error('YunLeFun login configuration changed; please sign in again'))
    authMocks.readApiMessage.mockReturnValue('Server custom error')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/save') {
        return Response.json({
          conflictCreated: false,
          document: { _id: 'doc_A', name: 'A', updatedAt: 1, validationStatus: 'valid', version: 1 },
          reservationId: 'res_1',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: 503 })
      if (url === '/api/documents/doc_missing')
        return Response.json({ statusMessage: 'Server custom error' }, { status: 404 })
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()

    await cloud.bootstrap()
    editor.setResumeText('name: Tester')
    await expect(cloud.createDocument('A')).rejects.toThrow('Cloud upload failed (503)')
    expect(cloud.errorMessage).toBe('cloud.error_upload_failed:{"status":"503"}')

    await expect(cloud.openDocument('doc_missing')).rejects.toThrow('Server custom error')
    expect(cloud.errorMessage).toBe('Server custom error')

    await cloud.login('/editor')
    expect(cloud.errorMessage).toBe('cloud.error_phone_required')

    const callbackResult = await cloud.completeLoginCallback('?code=x')
    expect(callbackResult.ok).toBe(false)
    expect(cloud.errorMessage).toBe('cloud.error_login_config_changed')
  })

  it('guards optimistic concurrency on rename when remote version skipped ahead', async () => {
    let serverVersion = 2
    let activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents')
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A' && !init?.method)
        return Response.json({ document: activeDocs[0], text: 'v1 text' })
      if (url === '/api/documents/doc_A' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        activeDocs = [{ ...activeDocs[0], name: body.name, version: serverVersion }]
        return Response.json(activeDocs[0])
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')

    await cloud.renameDocument('doc_A', 'Alpha2.resume.yml')
    expect(cloud.activeBinding).toEqual({ documentId: 'doc_A', name: 'Alpha2.resume.yml', version: 2 })

    serverVersion = 4
    await cloud.renameDocument('doc_A', 'Alpha3.resume.yml')
    expect(cloud.activeBinding).toEqual({ documentId: 'doc_A', name: 'Alpha3.resume.yml', version: 2 })
  })

  it('preserves existing binding on failed Save As and distinguishes refresh failure after commit', async () => {
    let failUpload = true
    let failListRefresh = false
    const activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents') {
        if (failListRefresh)
          return Response.json({ statusMessage: 'Refresh failed' }, { status: 503 })
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      }
      if (url === '/api/documents?state=trashed') {
        if (failListRefresh)
          return Response.json({ statusMessage: 'Refresh failed' }, { status: 503 })
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      }
      if (url === '/api/documents/doc_A')
        return Response.json({ document: activeDocs[0], text: 'alpha text' })
      if (url === '/api/documents/save') {
        const body = JSON.parse(String(init?.body))
        return Response.json({
          conflictCreated: false,
          document: { _id: 'doc_new', name: body.name, updatedAt: 2, validationStatus: 'valid', version: 1 },
          reservationId: 'res_new',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: failUpload ? 500 : 200 })
      if (url.endsWith('/res_new/complete')) {
        return Response.json({
          _id: 'doc_new',
          name: 'Beta.resume.yml',
          updatedAt: 2,
          validationStatus: 'valid',
          version: 1,
        })
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')
    cloud.conflictCreated = true
    cloud.conflictDocumentName = 'Conflict.resume.yml'

    editor.setResumeText('x'.repeat(2 * 1024 * 1024 + 1))
    await expect(cloud.createDocument('TooBig.resume.yml')).rejects.toThrow('cloud.error_too_large')
    expect(cloud.activeBinding?.documentId).toBe('doc_A')
    expect(cloud.conflictCreated).toBe(true)

    editor.setResumeText('beta text')
    await expect(cloud.createDocument('Beta.resume.yml')).rejects.toThrow('Cloud upload failed (500)')
    expect(cloud.activeBinding?.documentId).toBe('doc_A')
    expect(cloud.conflictCreated).toBe(true)

    failUpload = false
    failListRefresh = true
    const created = await cloud.createDocument('Beta.resume.yml')
    expect(created?._id).toBe('doc_new')
    expect(cloud.documents.some(doc => doc._id === 'doc_new')).toBe(true)
    expect(cloud.status).toBe('error')
    expect(cloud.errorMessage).toBe('cloud.error_request_failed:{"status":503}')
  })

  it('does not cancel opening B when trashing A, cancels pending open of A, and resets feedback on switch', async () => {
    const delayedB = createDeferred<Response>()
    const delayedA = createDeferred<Response>()
    let activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
      { _id: 'doc_B', name: 'Beta.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    let trashedDocs: typeof activeDocs = []

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents')
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: trashedDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A' && !init?.method) {
        return delayedA.promise
      }
      if (url === '/api/documents/doc_A' && init?.method === 'DELETE') {
        trashedDocs = activeDocs.filter(doc => doc._id === 'doc_A')
        activeDocs = activeDocs.filter(doc => doc._id !== 'doc_A')
        return new Response(null, { status: 204 })
      }
      if (url === '/api/documents/doc_B' && !init?.method)
        return delayedB.promise
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    cloud.activeBinding = { documentId: 'doc_A', name: 'Alpha.resume.yml', version: 1 }
    cloud.lastSavedAt = 12345
    cloud.status = 'error'

    const openB = cloud.openDocument('doc_B')
    await cloud.trashDocument('doc_A')
    delayedB.resolve(Response.json({
      document: { _id: 'doc_B', name: 'Beta.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
      text: 'beta text',
    }))
    await openB

    expect(cloud.activeBinding?.documentId).toBe('doc_B')
    expect(editor.resumeText).toBe('beta text')
    expect(cloud.lastSavedAt).toBeUndefined()
    expect(cloud.status).toBe('ready')

    activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
      { _id: 'doc_B', name: 'Beta.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    cloud.activeBinding = { documentId: 'doc_A', name: 'Alpha.resume.yml', version: 1 }
    const openA = cloud.openDocument('doc_A')
    await cloud.trashDocument('doc_A')
    delayedA.resolve(Response.json({
      document: { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
      text: 'trashed alpha text',
    }))
    await openA

    expect(cloud.activeBinding).toBeNull()
    expect(editor.resumeText).toBe('beta text')
  })

  it('retains conflict notice and toast across immediate follow-up autosave on the conflict copy', async () => {
    let saveCount = 0
    const activeDocs = [
      { _id: 'doc_A', name: 'Alpha.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents')
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A')
        return Response.json({ document: activeDocs[0], text: 'alpha' })
      if (url === '/api/documents/save') {
        saveCount += 1
        const isFirst = saveCount === 1
        const body = JSON.parse(String(init?.body))
        return Response.json({
          conflictCreated: isFirst,
          document: {
            _id: 'doc_conflict',
            name: isFirst ? 'Alpha (conflict).resume.yml' : body.name,
            updatedAt: saveCount + 1,
            validationStatus: 'valid',
            version: saveCount,
          },
          reservationId: `res_${saveCount}`,
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: 200 })
      if (url.endsWith('/complete')) {
        const doc = {
          _id: 'doc_conflict',
          name: 'Alpha (conflict).resume.yml',
          updatedAt: saveCount + 1,
          validationStatus: 'valid' as const,
          version: saveCount,
        }
        if (!activeDocs.some(d => d._id === doc._id))
          activeDocs.push(doc)
        return Response.json(doc)
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    const app = useAppStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')

    editor.setResumeText('first conflict edit')
    await cloud.saveCurrentResume()
    expect(cloud.conflictCreated).toBe(true)
    expect(app.toast.title).toBe('cloud.toast_conflict_saved')

    editor.setResumeText('second follow-up edit')
    await cloud.saveCurrentResume()
    expect(cloud.conflictCreated).toBe(true)
    expect(cloud.conflictDocumentName).toBe('Alpha (conflict).resume.yml')
    expect(app.toast.title).toBe('cloud.toast_conflict_saved')
  })

  it('keeps editor.rawResumeJson free of local profile overrides', () => {
    const editor = useEditorStore()
    const user = useUserStore()
    user.settings.overrideInfo = true
    user.userInfo.name = 'Local Secret Name'
    editor.setResumeText('basics:\n  name: YAML Owner\n  label: Engineer\n')
    expect(editor.resumeJson?.basics.name).toBe('Local Secret Name')
    expect(editor.rawResumeJson?.basics.name).toBe('YAML Owner')
  })

  it('cancels queued createDocument if detached before an in-flight upload finishes', async () => {
    const delayedUpload = createDeferred<Response>()
    let saveCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents') {
        return Response.json({
          documents: [{ _id: 'doc_A', name: 'A.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 }],
          quota: { quotaBytes: 1000, usedBytes: 0 },
        })
      }
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A')
        return Response.json({ document: { _id: 'doc_A', name: 'A.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 }, text: 'A text' })
      if (url === '/api/documents/save') {
        saveCalls += 1
        return Response.json({
          conflictCreated: false,
          document: { _id: 'doc_A', name: 'A.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 2 },
          reservationId: 'res_A',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return delayedUpload.promise
      if (url.endsWith('/complete'))
        return Response.json({ _id: 'doc_A', name: 'A.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 2 })
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')
    editor.setResumeText('A edited')

    const saveA = cloud.saveCurrentResume()
    await Promise.resolve()
    await Promise.resolve()

    const queuedCreate = cloud.createDocument('B.resume.yml')
    cloud.detachActiveDocument()
    editor.setResumeText('local secret draft')

    delayedUpload.resolve(new Response(null, { status: 200 }))
    await saveA
    const created = await queuedCreate

    expect(created).toBeUndefined()
    expect(saveCalls).toBe(1)
    expect(cloud.activeBinding).toBeNull()
  })

  it('preserves queued save for document B when earlier upload for document A fails', async () => {
    const delayedUploadA = createDeferred<Response>()
    const saveBegun: string[] = []
    let uploadCall = 0
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents') {
        return Response.json({
          documents: [
            { _id: 'doc_A', name: 'A', updatedAt: 1, validationStatus: 'valid', version: 1 },
            { _id: 'doc_B', name: 'B', updatedAt: 1, validationStatus: 'valid', version: 1 },
          ],
          quota: { quotaBytes: 1000, usedBytes: 0 },
        })
      }
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A')
        return Response.json({ document: { _id: 'doc_A', name: 'A', updatedAt: 1, validationStatus: 'valid', version: 1 }, text: 'A text' })
      if (url === '/api/documents/doc_B')
        return Response.json({ document: { _id: 'doc_B', name: 'B', updatedAt: 1, validationStatus: 'valid', version: 1 }, text: 'B text' })
      if (url === '/api/documents/save') {
        const body = JSON.parse(String(init?.body))
        saveBegun.push(body.name)
        return Response.json({
          conflictCreated: false,
          document: { _id: body.documentId, name: body.name, updatedAt: 2, validationStatus: 'valid', version: 2 },
          reservationId: `res_${saveBegun.length}`,
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-')) {
        uploadCall += 1
        if (uploadCall === 1)
          return delayedUploadA.promise
        return new Response(null, { status: 200 })
      }
      if (url.endsWith('/complete'))
        return Response.json({ _id: 'doc_B', name: 'B', updatedAt: 2, validationStatus: 'valid', version: 2 })
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')
    editor.setResumeText('A edited')
    const saveA = cloud.saveCurrentResume()
    await Promise.resolve()
    await Promise.resolve()

    await cloud.openDocument('doc_B')
    editor.setResumeText('B edited')
    const saveB = cloud.saveCurrentResume()
    delayedUploadA.resolve(new Response(null, { status: 503 }))
    await Promise.allSettled([saveA, saveB])

    expect(saveBegun).toEqual(['A', 'B'])
    expect(cloud.activeBinding?.documentId).toBe('doc_B')
    expect(cloud.syncError).toBe('')
    expect(cloud.status).toBe('ready')
    expect(cloud.hasUnsavedChanges).toBe(false)
  })

  it('ignores upload completion resolving after logout', async () => {
    const delayedComplete = createDeferred<Response>()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/session' && init?.method === 'DELETE')
        return new Response(null, { status: 204 })
      if (url === '/api/documents') {
        return Response.json({
          documents: [{ _id: 'doc_A', name: 'A.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 }],
          quota: { quotaBytes: 1000, usedBytes: 0 },
        })
      }
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/save') {
        return Response.json({
          conflictCreated: false,
          document: { _id: 'doc_new', name: 'Private.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 1 },
          reservationId: 'res_new',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: 200 })
      if (url.endsWith('/complete'))
        return delayedComplete.promise
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    editor.setResumeText('private text')

    const createPromise = cloud.createDocument('Private.resume.yml')
    await vi.waitFor(() => {
      expect(cloud.status).toBe('saving')
    })
    await cloud.logout()
    delayedComplete.resolve(Response.json({
      _id: 'doc_new',
      name: 'Private.resume.yml',
      updatedAt: 2,
      validationStatus: 'valid',
      version: 1,
    }))
    await createPromise

    expect(cloud.documents).toEqual([])
    expect(cloud.activeBinding).toBeNull()
    expect(cloud.status).toBe('anonymous')
  })

  it('serializes active-document rename before a concurrent save submits', async () => {
    const delayedPatch = createDeferred<Response>()
    let savedPayload: Record<string, unknown> | undefined
    let activeDocs = [
      { _id: 'doc_A', name: 'Old.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents')
        return Response.json({ documents: activeDocs, quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents?state=trashed')
        return Response.json({ documents: [], quota: { quotaBytes: 1000, usedBytes: 0 } })
      if (url === '/api/documents/doc_A' && !init?.method)
        return Response.json({ document: activeDocs[0], text: 'v1 text' })
      if (url === '/api/documents/doc_A' && init?.method === 'PATCH')
        return delayedPatch.promise
      if (url === '/api/documents/save') {
        savedPayload = JSON.parse(String(init?.body))
        return Response.json({
          conflictCreated: false,
          document: { _id: 'doc_A', name: savedPayload?.name, updatedAt: 3, validationStatus: 'valid', version: 3 },
          reservationId: 'res_after_rename',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: 200 })
      if (url.endsWith('/complete')) {
        activeDocs = [{ _id: 'doc_A', name: 'Renamed.resume.yml', updatedAt: 3, validationStatus: 'valid', version: 3 }]
        return Response.json(activeDocs[0])
      }
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')

    const renamePromise = cloud.renameDocument('doc_A', 'Renamed.resume.yml')
    await Promise.resolve()
    editor.setResumeText('v2 edited text')
    const savePromise = cloud.saveCurrentResume()

    activeDocs = [{ _id: 'doc_A', name: 'Renamed.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 2 }]
    delayedPatch.resolve(Response.json(activeDocs[0]))
    await Promise.all([renamePromise, savePromise])

    expect(savedPayload).toMatchObject({
      documentId: 'doc_A',
      expectedVersion: 2,
      name: 'Renamed.resume.yml',
    })
    expect(cloud.activeBinding).toEqual({
      documentId: 'doc_A',
      name: 'Renamed.resume.yml',
      version: 3,
    })
  })

  it('tracks syncError separately from document-list refresh failures and clears on recovery', async () => {
    let failRefresh = true
    let failUpload = false
    const activeDocs = [
      { _id: 'doc_A', name: 'A.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
      { _id: 'doc_B', name: 'B.resume.yml', updatedAt: 1, validationStatus: 'valid', version: 1 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/session/csrf')
        return Response.json({ csrfToken: 'csrf-1' })
      if (url === '/api/documents' || url === '/api/documents?state=trashed') {
        if (failRefresh)
          return new Response(null, { status: 503 })
        return Response.json({
          documents: url.includes('trashed') ? [] : activeDocs,
          quota: { quotaBytes: 1000, usedBytes: 0 },
        })
      }
      if (url === '/api/documents/doc_A')
        return Response.json({ document: activeDocs[0], text: 'A' })
      if (url === '/api/documents/doc_B')
        return Response.json({ document: activeDocs[1], text: 'B' })
      if (url === '/api/documents/save') {
        return Response.json({
          conflictCreated: false,
          document: { _id: 'doc_A', name: 'A.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 2 },
          reservationId: 'res_sync',
          upload: {
            headers: { 'content-type': 'application/yaml' },
            method: 'PUT',
            url: 'https://yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com/obj?q-signature=sig&x-cos-security-token=tok',
          },
        })
      }
      if (url.startsWith('https://yunlefun-private-'))
        return new Response(null, { status: failUpload ? 500 : 200 })
      if (url.endsWith('/complete'))
        return Response.json({ _id: 'doc_A', name: 'A.resume.yml', updatedAt: 2, validationStatus: 'valid', version: 2 })
      return new Response(null, { status: 404 })
    }))

    const cloud = useCloudStore()
    const editor = useEditorStore()
    failRefresh = false
    await cloud.bootstrap()
    await cloud.openDocument('doc_A')

    failRefresh = true
    editor.setResumeText('A committed')
    await cloud.saveCurrentResume()
    expect(cloud.syncError).toBe('')
    expect(cloud.status).toBe('error')

    failRefresh = false
    await cloud.loadDocuments()
    expect(cloud.status).toBe('ready')
    expect(cloud.errorMessage).toBe('')

    failUpload = true
    editor.setResumeText('A failed')
    await expect(cloud.saveCurrentResume()).rejects.toThrow('Cloud upload failed (500)')
    expect(cloud.syncError).toBe('cloud.error_upload_failed:{"status":"500"}')

    await cloud.openDocument('doc_B')
    expect(cloud.syncError).toBe('')
    expect(cloud.status).toBe('ready')
  })
})
