import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { overrideResume } from '~/utils/resume'
import { useAppStore } from './app'
import { useCloudStore } from './cloud'
import { locateYamlPath, useEditorStore } from './editor'
import { useUserStore } from './user'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

vi.mock('~/utils/cloud-account', () => ({
  beginWebResumeLogin: vi.fn(),
  cloudAccountProfile: (session: any) => session ? { uid: session.user.uid } : null,
  completeWebResumeAuthCallback: vi.fn(),
  fetchWebResumeSession: vi.fn(async () => ({
    id: 'sess-1',
    user: { accountStatus: 'active', name: 'Tester', phoneVerified: true, uid: 'u1' },
  })),
  getWebResumeCloudConfig: () => ({
    apiBase: '/api',
    authClientId: 'web-resume-web',
    authOrigin: 'https://auth.yunle.fun',
    authRedirectUri: 'https://resume.yunle.fun/auth/callback',
    authResource: 'https://api.yunle.fun',
    enabled: true,
    loginEnabled: true,
  }),
  readApiMessage: () => undefined,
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
    vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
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
})
