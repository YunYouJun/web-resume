import type {
  CloudResumeBinding,
  CloudResumeDocument,
  CloudSession,
  CloudStorageQuota,
  CloudSyncStatus,
} from '~/types'
import { StorageSerializers, useStorage, watchDebounced } from '@vueuse/core'
import { acceptHMRUpdate, defineStore, skipHydrate } from 'pinia'
import { namespace } from '~/utils'
import {
  beginWebResumeLogin,
  cloudAccountProfile,
  completeWebResumeAuthCallback,
  fetchWebResumeSession,
  getWebResumeCloudConfig,
  readApiMessage,
  restoreCloudAccountProfile,
} from '~/utils/cloud-account'

interface DocumentsResponse {
  documents: CloudResumeDocument[]
  quota: CloudStorageQuota
}

interface BeginSaveResponse {
  conflictCreated: boolean
  document: CloudResumeDocument
  reservationId: string
  upload: {
    headers?: Record<string, string>
    method: 'PUT'
    url: string
  }
}

const WEB_RESUME_UPLOAD_HOST = 'yunlefun-private-1325586649.cos.ap-shanghai.myqcloud.com'

export const useCloudStore = defineStore('cloud', () => {
  const { t } = useI18n()
  const app = useAppStore()
  const editor = useEditorStore()
  const config = getWebResumeCloudConfig()

  const session = ref<CloudSession>()
  const accountProfile = useStorage<ReturnType<typeof cloudAccountProfile>>(`${namespace}:account-profile`, null, undefined, { serializer: StorageSerializers.object })
  let sessionGeneration = 0

  function setSession(nextSession: CloudSession | undefined) {
    const prevId = session.value?.id
    const prevUid = session.value?.user.uid
    session.value = restoreCloudAccountProfile(nextSession, accountProfile.value)
    accountProfile.value = cloudAccountProfile(session.value)
    if (session.value?.id !== prevId || session.value?.user.uid !== prevUid)
      sessionGeneration += 1
  }
  const documents = ref<CloudResumeDocument[]>([])
  const trashedDocuments = ref<CloudResumeDocument[]>([])
  const quota = ref<CloudStorageQuota>()
  const status = ref<CloudSyncStatus>(config.loginEnabled ? 'loading' : 'disabled')
  const errorMessage = ref('')
  const syncError = ref('')
  const lastSavedAt = ref<number>()
  const conflictCreated = ref(false)
  const conflictDocumentName = ref('')
  const activeBinding = skipHydrate(useStorage<CloudResumeBinding | null>(`${namespace}:cloud-resume`, null))

  let csrfToken = ''
  let initialized = false
  let savePromise: Promise<CloudResumeDocument | undefined> | undefined
  let activeRenamePromise: Promise<void> | undefined
  let saveAgain = false
  const lastSyncedText = ref(activeBinding.value ? editor.loadedResumeText : '')
  let bindingGeneration = 0
  let openRequestGeneration = 0
  let pendingOpenDocumentId: string | null = null
  let lastConflictAt = 0

  function clearError() {
    errorMessage.value = ''
    syncError.value = ''
  }

  function dismissConflict() {
    conflictCreated.value = false
    conflictDocumentName.value = ''
    lastConflictAt = 0
  }

  function formatCloudError(error: unknown): string {
    const message = errorText(error)
    if (message === 'Cloud upload capability is invalid' || message === 'Cloud upload requested an unsupported header')
      return t('cloud.error_upload_invalid')
    const uploadMatch = message.match(/^Cloud upload failed \((\d+)\)$/)
    if (uploadMatch)
      return t('cloud.error_upload_failed', { status: uploadMatch[1] })
    if (message === 'A verified YunLeFun phone number is required')
      return t('cloud.error_phone_required')
    if (message === 'YunLeFun host authorization did not complete')
      return t('cloud.error_host_auth_failed')
    if (message === 'Unable to restore cloud session')
      return t('cloud.error_session_restore_failed')
    if (message === 'Web Resume session exchange failed' || message === 'Web Resume session exchange returned invalid data')
      return t('cloud.error_session_exchange_failed')
    if (message === 'YunLeFun login configuration changed; please sign in again')
      return t('cloud.error_login_config_changed')
    return message
  }

  function clearActiveBinding(options: { cancelPendingOpen?: boolean } = {}) {
    bindingGeneration += 1
    if (options.cancelPendingOpen) {
      openRequestGeneration += 1
      pendingOpenDocumentId = null
    }
    activeBinding.value = null
    saveAgain = false
    lastSyncedText.value = ''
    conflictCreated.value = false
    conflictDocumentName.value = ''
    lastConflictAt = 0
    lastSavedAt.value = undefined
    syncError.value = ''
  }

  function detachActiveDocument() {
    clearActiveBinding({ cancelPendingOpen: true })
  }

  function getBindingSnapshot(): CloudResumeBinding | null {
    return activeBinding.value ? { ...activeBinding.value } : null
  }

  function restoreBinding(binding: CloudResumeBinding | null, syncedText?: string) {
    bindingGeneration += 1
    openRequestGeneration += 1
    pendingOpenDocumentId = null
    saveAgain = false
    conflictCreated.value = false
    conflictDocumentName.value = ''
    lastConflictAt = 0
    lastSavedAt.value = undefined
    syncError.value = ''
    if (binding && session.value) {
      activeBinding.value = { ...binding }
      lastSyncedText.value = syncedText ?? ''
    }
    else {
      activeBinding.value = null
      lastSyncedText.value = ''
    }
  }

  const isAuthenticated = computed(() => Boolean(session.value))
  const activeDocument = computed(() => documents.value.find(document => document._id === activeBinding.value?.documentId))
  const hasUnsavedChanges = computed(() => Boolean(config.enabled && session.value && activeBinding.value && editor.resumeText !== lastSyncedText.value))

  watchDebounced(
    () => editor.resumeText,
    () => {
      if (!config.enabled || !session.value || !activeBinding.value || editor.resumeText === lastSyncedText.value)
        return
      void saveCurrentResume().catch(() => undefined)
    },
    { debounce: 2000, maxWait: 8000 },
  )

  async function bootstrap() {
    if (!config.loginEnabled || initialized)
      return
    if (typeof window !== 'undefined' && window.location.pathname === '/auth/callback')
      return
    initialized = true
    status.value = 'loading'
    errorMessage.value = ''
    try {
      setSession(await fetchWebResumeSession(config.apiBase))
      if (!session.value) {
        status.value = 'anonymous'
        return
      }
      await refreshCsrf()
      if (config.enabled)
        await loadDocuments()
      status.value = 'ready'
    }
    catch (error) {
      status.value = 'error'
      errorMessage.value = formatCloudError(error)
    }
  }

  async function login(returnTo?: unknown) {
    if (!config.loginEnabled)
      return
    const targetReturnTo = typeof returnTo === 'string' && returnTo.startsWith('/')
      ? returnTo
      : (typeof window !== 'undefined' && window.location.pathname !== '/auth/callback'
          ? `${window.location.pathname}${window.location.search}`
          : '/user')
    status.value = 'loading'
    errorMessage.value = ''
    try {
      const result = await beginWebResumeLogin(config, {
        returnTo: targetReturnTo,
        verifySession: () => fetchWebResumeSession(config.apiBase),
      })
      if (result.status === 'redirecting')
        return
      if (result.status === 'cancelled') {
        status.value = session.value ? 'ready' : 'anonymous'
        return
      }
      setSession(result.session)
      initialized = true
      await refreshCsrf()
      if (config.enabled)
        await loadDocuments()
      status.value = 'ready'
    }
    catch (error) {
      status.value = 'error'
      errorMessage.value = formatCloudError(error)
    }
  }

  async function completeLoginCallback(search?: string): Promise<{ cancelled?: boolean, ok: boolean, returnTo: string }> {
    if (!config.loginEnabled)
      return { ok: false, returnTo: '/user' }
    status.value = 'loading'
    errorMessage.value = ''
    try {
      const result = await completeWebResumeAuthCallback(config, search)
      if (result.status === 'ignored') {
        setSession(await fetchWebResumeSession(config.apiBase))
        initialized = true
        if (!session.value) {
          status.value = 'anonymous'
          return { ok: false, returnTo: '/user' }
        }
        await refreshCsrf()
        if (config.enabled)
          await loadDocuments()
        status.value = 'ready'
        return { ok: true, returnTo: '/user' }
      }
      if (result.status === 'cancelled') {
        initialized = true
        status.value = session.value ? 'ready' : 'anonymous'
        return { cancelled: true, ok: false, returnTo: result.returnTo }
      }
      setSession(result.session)
      initialized = true
      await refreshCsrf()
      if (config.enabled)
        await loadDocuments()
      status.value = 'ready'
      return { ok: true, returnTo: result.returnTo }
    }
    catch (error) {
      initialized = true
      status.value = 'error'
      errorMessage.value = formatCloudError(error)
      return { ok: false, returnTo: '/user' }
    }
  }

  async function logout() {
    if (!session.value)
      return
    errorMessage.value = ''
    try {
      await cloudRequest('/session', { method: 'DELETE' }, true)
      setSession(undefined)
      detachActiveDocument()
      if (app.restoreSnapshot)
        app.restoreSnapshot.cloudBinding = null
      documents.value = []
      trashedDocuments.value = []
      quota.value = undefined
      csrfToken = ''
      status.value = 'anonymous'
      app.showToast({ title: t('cloud.toast_logged_out') })
    }
    catch (error) {
      status.value = 'error'
      errorMessage.value = formatCloudError(error)
      throw error
    }
  }

  async function loadDocuments() {
    if (!session.value)
      return
    const startSessionGen = sessionGeneration
    errorMessage.value = ''
    try {
      const [active, trash] = await Promise.all([
        cloudRequest<DocumentsResponse>('/documents'),
        cloudRequest<DocumentsResponse>('/documents?state=trashed'),
      ])
      if (startSessionGen !== sessionGeneration || !session.value)
        return
      documents.value = active.documents
      trashedDocuments.value = trash.documents
      quota.value = active.quota
      if (activeBinding.value && !documents.value.some(document => document._id === activeBinding.value?.documentId))
        clearActiveBinding({ cancelPendingOpen: pendingOpenDocumentId === activeBinding.value.documentId })
      if (status.value === 'error')
        status.value = 'ready'
    }
    catch (error) {
      if (startSessionGen === sessionGeneration && session.value) {
        status.value = 'error'
        errorMessage.value = formatCloudError(error)
      }
      throw error
    }
  }

  async function openDocument(documentId: string) {
    errorMessage.value = ''
    const openGen = ++openRequestGeneration
    const startSessionGen = sessionGeneration
    pendingOpenDocumentId = documentId
    try {
      const payload = await cloudRequest<{ document: CloudResumeDocument, text: string }>(`/documents/${encodeURIComponent(documentId)}`)
      if (openGen !== openRequestGeneration || startSessionGen !== sessionGeneration || !session.value)
        return
      bindingGeneration += 1
      saveAgain = false
      conflictCreated.value = false
      conflictDocumentName.value = ''
      lastConflictAt = 0
      lastSavedAt.value = undefined
      syncError.value = ''
      status.value = 'ready'
      app.restoreSnapshot = undefined
      editor.cancelPendingLoads()
      activeBinding.value = {
        documentId: payload.document._id,
        name: payload.document.name,
        version: payload.document.version,
      }
      lastSyncedText.value = payload.text
      editor.setResumeText(payload.text)
      editor.setResumeBaseline(payload.text)
      editor.codeEditor?.setValue(payload.text)
      app.curResume = { id: payload.document._id, title: payload.document.name, url: '' }
      app.showToast({ title: payload.document.name, description: t('cloud.toast_loaded') })
    }
    catch (error) {
      if (openGen !== openRequestGeneration || startSessionGen !== sessionGeneration || !session.value)
        return
      status.value = 'error'
      errorMessage.value = formatCloudError(error)
      throw error
    }
    finally {
      if (openGen === openRequestGeneration)
        pendingOpenDocumentId = null
    }
  }

  async function createDocument(name: string): Promise<CloudResumeDocument | undefined> {
    if (!session.value) {
      const message = t('cloud.error_sign_in_required')
      status.value = 'error'
      errorMessage.value = message
      throw new Error(message)
    }
    if (!editor.resumeText) {
      const message = t('cloud.error_empty_content')
      status.value = 'error'
      errorMessage.value = message
      throw new Error(message)
    }
    const trimmed = name.trim()
    if (!trimmed) {
      const message = t('cloud.error_name_required')
      status.value = 'error'
      errorMessage.value = message
      throw new Error(message)
    }
    const generation = bindingGeneration
    const startSessionGen = sessionGeneration
    if (savePromise)
      await savePromise.catch(() => undefined)
    if (activeRenamePromise)
      await activeRenamePromise.catch(() => undefined)
    if (generation !== bindingGeneration || startSessionGen !== sessionGeneration || !session.value)
      return undefined
    return await saveCurrentResume(trimmed, { createNew: true })
  }

  async function saveCurrentResume(
    firstSaveName?: string,
    options: { createNew?: boolean } = {},
  ): Promise<CloudResumeDocument | undefined> {
    if (!session.value)
      return undefined
    if (!options.createNew && !firstSaveName && !activeBinding.value)
      return undefined
    if (savePromise) {
      saveAgain = true
      return savePromise
    }
    const initialGeneration = bindingGeneration
    const startSessionGen = sessionGeneration
    let runGeneration = initialGeneration
    let savedOk = false
    const current = (async () => {
      if (activeRenamePromise)
        await activeRenamePromise.catch(() => undefined)
      if (startSessionGen !== sessionGeneration || !session.value)
        return undefined
      if (!options.createNew && !firstSaveName) {
        if (initialGeneration !== bindingGeneration || !activeBinding.value || editor.resumeText === lastSyncedText.value)
          return undefined
      }
      runGeneration = bindingGeneration
      const completed = await performSave({
        createNew: options.createNew,
        firstSaveName,
        generation: runGeneration,
        sessionGen: startSessionGen,
      })
      savedOk = true
      return completed
    })()
      .finally(async () => {
        savePromise = undefined
        const shouldSaveAgain = saveAgain
        saveAgain = false
        // Preserve queued saves for a newer document even if the previous document's upload failed.
        if ((savedOk || runGeneration !== bindingGeneration) && shouldSaveAgain && session.value && activeBinding.value && editor.resumeText !== lastSyncedText.value)
          await saveCurrentResume().catch(() => undefined)
      })
    savePromise = current
    return current
  }

  async function performSave(options: {
    createNew?: boolean
    firstSaveName?: string
    generation?: number
    sessionGen?: number
  } = {}): Promise<CloudResumeDocument> {
    const createNew = Boolean(options.createNew)
    const generation = options.generation ?? bindingGeneration
    const startSessionGen = options.sessionGen ?? sessionGeneration
    const currentText = editor.resumeText
    if (!currentText) {
      const message = t('cloud.error_empty_content')
      status.value = 'error'
      errorMessage.value = message
      syncError.value = message
      throw new Error(message)
    }
    const binding = createNew ? null : activeBinding.value
    const name = options.firstSaveName?.trim() || binding?.name
    if (!name) {
      const message = t('cloud.error_name_required')
      status.value = 'error'
      errorMessage.value = message
      syncError.value = message
      throw new Error(message)
    }
    status.value = 'saving'
    errorMessage.value = ''
    syncError.value = ''
    try {
      const bytes = new TextEncoder().encode(currentText)
      if (bytes.byteLength > 2 * 1024 * 1024)
        throw new Error(t('cloud.error_too_large'))
      const checksum = await sha256Hex(bytes)
      const begin = await cloudRequest<BeginSaveResponse>('/documents/save', {
        body: JSON.stringify({
          contentSha256: checksum,
          ...(binding ? { documentId: binding.documentId, expectedVersion: binding.version } : {}),
          name,
          sizeBytes: bytes.byteLength,
          templateId: app.resumeTemplateId,
          validationStatus: editor.resumeJson ? 'valid' : 'draft-invalid',
        }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      }, true)
      await uploadYaml(begin.upload, bytes)
      const completed = await cloudRequest<CloudResumeDocument>(`/uploads/${encodeURIComponent(begin.reservationId)}/complete`, {
        method: 'POST',
      }, true)
      if (startSessionGen !== sessionGeneration || !session.value)
        return completed
      syncError.value = ''
      let shouldToast = true
      if (generation === bindingGeneration) {
        const previousDocumentId = activeBinding.value?.documentId
        activeBinding.value = {
          documentId: completed._id,
          name: completed.name,
          version: completed.version,
        }
        if (begin.conflictCreated) {
          conflictCreated.value = true
          conflictDocumentName.value = completed.name
          lastConflictAt = Date.now()
        }
        else if (createNew || (previousDocumentId && previousDocumentId !== completed._id)) {
          conflictCreated.value = false
          conflictDocumentName.value = ''
          lastConflictAt = 0
        }
        else if (conflictCreated.value && previousDocumentId === completed._id && Date.now() - lastConflictAt < 6000) {
          shouldToast = false
        }
        lastSyncedText.value = currentText
        editor.setResumeBaseline(currentText)
        app.curResume = { id: completed._id, title: completed.name, url: '' }
        lastSavedAt.value = Date.now()
      }
      documents.value = [completed, ...documents.value.filter(doc => doc._id !== completed._id)]
      if (begin.conflictCreated) {
        app.showToast({
          title: t('cloud.toast_conflict_saved'),
          description: completed.name,
        })
      }
      else if (shouldToast) {
        app.showToast({
          title: t('cloud.toast_saved'),
          description: completed.name,
        })
      }
      try {
        await loadDocuments()
        if (startSessionGen === sessionGeneration && session.value)
          status.value = 'ready'
      }
      catch (refreshError) {
        if (startSessionGen === sessionGeneration && session.value) {
          status.value = 'error'
          errorMessage.value = formatCloudError(refreshError)
        }
      }
      return completed
    }
    catch (error) {
      if (startSessionGen === sessionGeneration && session.value && generation === bindingGeneration) {
        const formatted = formatCloudError(error)
        status.value = 'error'
        errorMessage.value = formatted
        syncError.value = formatted
      }
      throw error
    }
  }

  async function renameDocument(documentId: string, name: string) {
    await mutateDocument(async () => {
      const trimmed = name.trim()
      if (!trimmed)
        throw new Error(t('cloud.error_name_required'))
      let pendingSave = savePromise
      while (activeBinding.value?.documentId === documentId && pendingSave) {
        await pendingSave.catch(() => undefined)
        pendingSave = savePromise
      }
      const startSessionGen = sessionGeneration
      const isActive = activeBinding.value?.documentId === documentId
      let updated!: CloudResumeDocument
      const renameTask = (async () => {
        updated = await cloudRequest<CloudResumeDocument>(`/documents/${encodeURIComponent(documentId)}`, {
          body: JSON.stringify({ name: trimmed }),
          headers: { 'content-type': 'application/json' },
          method: 'PATCH',
        }, true)
        if (startSessionGen !== sessionGeneration || !session.value)
          return
        if (activeBinding.value?.documentId === documentId) {
          const expectedNextVersion = activeBinding.value.version + 1
          activeBinding.value = {
            documentId,
            name: updated.name,
            version: updated.version === expectedNextVersion ? updated.version : activeBinding.value.version,
          }
        }
        if (app.curResume.id === documentId)
          app.curResume = { ...app.curResume, title: updated.name }
      })()
      if (isActive) {
        activeRenamePromise = renameTask.finally(() => {
          if (activeRenamePromise === renameTask)
            activeRenamePromise = undefined
        })
      }
      await renameTask
      if (startSessionGen !== sessionGeneration || !session.value)
        return
      await loadDocuments()
      app.showToast({ title: t('cloud.toast_renamed'), description: updated.name })
    })
  }

  async function trashDocument(documentId: string) {
    await mutateDocument(async () => {
      const targetName = documents.value.find(doc => doc._id === documentId)?.name
      await cloudRequest(`/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' }, true)
      if (activeBinding.value?.documentId === documentId)
        clearActiveBinding({ cancelPendingOpen: pendingOpenDocumentId === documentId })
      await loadDocuments()
      app.showToast({
        title: t('cloud.toast_trashed'),
        ...(targetName ? { description: targetName } : {}),
      })
    })
  }

  async function restoreDocument(documentId: string) {
    await mutateDocument(async () => {
      const targetName = trashedDocuments.value.find(doc => doc._id === documentId)?.name
      await cloudRequest(`/documents/${encodeURIComponent(documentId)}/restore`, { method: 'POST' }, true)
      await loadDocuments()
      app.showToast({
        title: t('cloud.toast_restored'),
        ...(targetName ? { description: targetName } : {}),
      })
    })
  }

  async function mutateDocument(action: () => Promise<void>) {
    const startSessionGen = sessionGeneration
    errorMessage.value = ''
    try {
      await action()
      if (startSessionGen === sessionGeneration && session.value)
        status.value = 'ready'
    }
    catch (error) {
      if (startSessionGen === sessionGeneration && session.value) {
        status.value = 'error'
        errorMessage.value = formatCloudError(error)
      }
      throw error
    }
  }

  function clearDeviceData() {
    if (typeof window === 'undefined')
      return
    for (let index = window.localStorage.length - 1; index >= 0; index--) {
      const key = window.localStorage.key(index)
      if (key?.startsWith(namespace))
        window.localStorage.removeItem(key)
    }
    window.location.reload()
  }

  async function refreshCsrf() {
    const payload = await cloudRequest<{ csrfToken: string }>('/session/csrf')
    if (!payload.csrfToken)
      throw new Error(t('cloud.error_csrf_unavailable'))
    csrfToken = payload.csrfToken
  }

  async function cloudRequest<T = unknown>(path: string, init: RequestInit = {}, mutation = false, retried = false): Promise<T> {
    const headers = new Headers(init.headers)
    headers.set('accept', 'application/json')
    if (mutation && csrfToken)
      headers.set('x-csrf-token', csrfToken)
    const response = await fetch(`${config.apiBase}${path}`, {
      ...init,
      credentials: 'include',
      headers,
    })
    if (mutation && response.status === 403 && !retried) {
      await refreshCsrf()
      return cloudRequest<T>(path, init, mutation, true)
    }
    if (response.status === 401) {
      setSession(undefined)
      status.value = 'anonymous'
    }
    const payload: unknown = response.status === 204 ? null : await response.json().catch(() => null)
    if (!response.ok)
      throw new Error(readApiMessage(payload) || t('cloud.error_request_failed', { status: response.status }))
    return payload as T
  }

  return {
    activeBinding,
    activeDocument,
    bootstrap,
    clearDeviceData,
    clearError,
    completeLoginCallback,
    config,
    conflictCreated,
    conflictDocumentName,
    createDocument,
    detachActiveDocument,
    dismissConflict,
    documents,
    errorMessage,
    getBindingSnapshot,
    hasUnsavedChanges,
    isAuthenticated,
    lastSavedAt,
    loadDocuments,
    login,
    logout,
    openDocument,
    quota,
    renameDocument,
    restoreBinding,
    restoreDocument,
    saveCurrentResume,
    session,
    status,
    syncError,
    trashDocument,
    trashedDocuments,
  }
})

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function uploadYaml(upload: BeginSaveResponse['upload'], bytes: Uint8Array): Promise<void> {
  const url = new URL(upload.url)
  if (
    url.protocol !== 'https:'
    || url.hostname !== WEB_RESUME_UPLOAD_HOST
    || !url.searchParams.has('q-signature')
    || !url.searchParams.has('x-cos-security-token')
    || upload.method !== 'PUT'
  ) {
    throw new Error('Cloud upload capability is invalid')
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(upload.headers || {})) {
    if (name.toLowerCase() !== 'content-type')
      throw new Error('Cloud upload requested an unsupported header')
    headers.set(name, value)
  }
  headers.set('content-type', 'application/yaml')
  const response = await fetch(url, {
    body: new Blob([Uint8Array.from(bytes).buffer], { type: 'application/yaml' }),
    credentials: 'omit',
    headers,
    method: 'PUT',
  })
  if (!response.ok)
    throw new Error(`Cloud upload failed (${response.status})`)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

if (import.meta.hot)
  import.meta.hot.accept(acceptHMRUpdate(useCloudStore, import.meta.hot))
