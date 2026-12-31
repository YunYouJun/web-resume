<script lang="ts" setup>
import type { ComponentPublicInstance } from 'vue'
import { useCloudStore } from '~/stores/cloud'

const app = useAppStore()
const cloud = useCloudStore()
const editor = useEditorStore()
const user = useUserStore()
const { locale, t } = useI18n()

const confirmClear = ref(false)
const newResumeName = ref('')
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
const renameInput = ref<HTMLInputElement | null>(null)
const isRenaming = ref(false)

useHead(computed(() => ({
  title: `${t('page_title.user')} · Web Resume`,
})))

watch(() => cloud.documents, (docs) => {
  if (renamingId.value && !docs.some(doc => doc._id === renamingId.value)) {
    renamingId.value = null
    renameDraft.value = ''
  }
})

function setRenameInput(el: Element | ComponentPublicInstance | null) {
  renameInput.value = el instanceof HTMLInputElement ? el : null
}

async function startRename(documentId: string, currentName: string) {
  renamingId.value = documentId
  renameDraft.value = currentName
  await nextTick()
  renameInput.value?.focus()
  renameInput.value?.select()
}

function cancelRename() {
  renamingId.value = null
  renameDraft.value = ''
}

async function submitRename(documentId: string, currentName: string) {
  const nextName = renameDraft.value.trim()
  if (!nextName || nextName === currentName || isRenaming.value || cloud.status === 'saving')
    return
  isRenaming.value = true
  try {
    await cloud.renameDocument(documentId, nextName).catch(() => undefined)
    if (cloud.status !== 'error' && renamingId.value === documentId && renameDraft.value.trim() === nextName)
      cancelRename()
  }
  finally {
    isRenaming.value = false
  }
}

function detachActive() {
  cloud.detachActiveDocument()
  app.showToast({ title: t('cloud.toast_detached') })
}

function formatBytes(value = 0) {
  if (value < 1024)
    return `${value} B`
  if (value < 1024 * 1024)
    return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

function formatDate(value?: number | null) {
  if (!value)
    return '—'
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value)
}

async function saveAsNew() {
  if (!newResumeName.value.trim())
    return
  const created = await cloud.createDocument(newResumeName.value).catch(() => undefined)
  if (created)
    newResumeName.value = ''
}

async function runCloudAction(action: () => Promise<unknown>) {
  await action().catch(() => undefined)
}
</script>

<template>
  <div class="profile-page">
    <header class="profile-page__header">
      <p>{{ t('cloud.kicker') }}</p>
      <h1>{{ t('cloud.page_title') }}</h1>
      <span>{{ t('cloud.page_description') }}</span>
    </header>

    <div class="profile-page__grid">
      <section v-if="cloud.config.loginEnabled" class="profile-card profile-card--cloud">
        <template v-if="!cloud.isAuthenticated">
          <div class="cloud-empty">
            <span class="cloud-empty__icon" i-ri-cloud-line aria-hidden="true" />
            <p>{{ t('cloud.account') }}</p>
            <h2>{{ t('cloud.login_title') }}</h2>
            <span>{{ t('cloud.login_description') }}</span>
            <button type="button" class="command-button command-button--primary" :disabled="cloud.status === 'loading'" :aria-busy="cloud.status === 'loading'" @click="cloud.login">
              <span v-if="cloud.status === 'loading'" i-ri-loader-4-line animate-spin aria-hidden="true" />
              <span v-else i-ri-login-box-line aria-hidden="true" />
              {{ cloud.status === 'loading' ? t('cloud.connecting') : t('cloud.login') }}
            </button>
            <p v-if="cloud.errorMessage" class="cloud-error" role="alert">
              {{ cloud.errorMessage }}
            </p>
          </div>
        </template>

        <template v-else>
          <div class="profile-card__heading cloud-identity">
            <div>
              <p>{{ t('cloud.account') }}</p>
              <h2>{{ cloud.session?.user.name || cloud.session?.user.handle || t('cloud.account') }}</h2>
              <span>{{ cloud.session?.user.handle ? `@${cloud.session.user.handle}` : t('cloud.connected') }}</span>
            </div>
            <button type="button" class="command-button" @click="runCloudAction(cloud.logout)">
              {{ t('cloud.logout') }}
            </button>
          </div>

          <p v-if="!cloud.config.enabled" class="profile-card__description">
            {{ t('cloud.sync_unavailable') }}
          </p>
          <template v-else>
            <div v-if="cloud.quota" class="cloud-quota">
              <div>
                <span>{{ t('cloud.storage') }}</span>
                <strong>{{ formatBytes(cloud.quota.usedBytes) }} / {{ formatBytes(cloud.quota.quotaBytes) }}</strong>
              </div>
              <progress :value="cloud.quota.usedBytes" :max="cloud.quota.quotaBytes" />
            </div>

            <form class="cloud-new" @submit.prevent="saveAsNew">
              <label for="cloud-resume-name">{{ t('cloud.first_save') }}</label>
              <div>
                <input id="cloud-resume-name" v-model="newResumeName" class="wr-field-control" :placeholder="t('cloud.name_placeholder')" maxlength="140">
                <button type="submit" class="command-button command-button--primary" :disabled="!newResumeName.trim() || cloud.status === 'saving'" :aria-busy="cloud.status === 'saving'">
                  <span i-ri-save-3-line aria-hidden="true" />
                  {{ t('cloud.save_new') }}
                </button>
              </div>
              <small>{{ t('cloud.autosave_help') }}</small>
            </form>

            <div v-if="cloud.conflictCreated" class="cloud-conflict" role="status">
              <span i-ri-error-warning-line aria-hidden="true" />
              <p>{{ t('cloud.conflict_banner', { name: cloud.conflictDocumentName || cloud.activeBinding?.name || '' }) }}</p>
              <button type="button" class="command-button command-button--quiet" @click="cloud.dismissConflict()">
                {{ t('cloud.dismiss') }}
              </button>
            </div>

            <div v-if="cloud.activeBinding" class="cloud-active-bar">
              <div class="cloud-active-bar__meta">
                <span>{{ t('cloud.active_summary') }}</span>
                <strong>{{ cloud.activeBinding.name }} · v{{ cloud.activeBinding.version }}</strong>
                <small>
                  <template v-if="cloud.status === 'saving'">{{ t('cloud.saving') }}</template>
                  <template v-else-if="cloud.hasUnsavedChanges">{{ t('cloud.unsaved_changes') }}</template>
                  <template v-else>{{ t('cloud.synced') }}</template>
                </small>
              </div>
              <div class="cloud-active-bar__actions">
                <button
                  v-if="cloud.hasUnsavedChanges || cloud.status === 'error'"
                  type="button"
                  class="command-button command-button--primary"
                  :disabled="cloud.status === 'saving' || !editor.resumeText"
                  @click="runCloudAction(() => cloud.saveCurrentResume())"
                >
                  <span :class="cloud.status === 'saving' ? 'i-ri-loader-4-line animate-spin' : 'i-ri-upload-cloud-2-line'" aria-hidden="true" />
                  <span>{{ t('cloud.editor_save_now') }}</span>
                </button>
                <RouterLink to="/editor" class="command-button command-button--quiet">
                  <span>{{ t('cloud.open_editor') }}</span>
                </RouterLink>
                <button type="button" class="command-button" @click="detachActive">
                  <span i-ri-link-unlink-m aria-hidden="true" />
                  <span>{{ t('cloud.detach') }}</span>
                </button>
              </div>
            </div>

            <div class="cloud-list-heading">
              <h3>{{ t('cloud.resumes') }}</h3>
              <div class="cloud-list-heading__actions">
                <a
                  href="https://drive.yunle.fun"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="command-button command-button--quiet"
                >
                  <span i-ri-external-link-line aria-hidden="true" />
                  <span>{{ t('cloud.open_drive') }}</span>
                </a>
                <button type="button" class="command-button" @click="runCloudAction(cloud.loadDocuments)">
                  {{ t('cloud.refresh') }}
                </button>
              </div>
            </div>
            <div v-if="cloud.documents.length" class="cloud-list">
              <article v-for="document in cloud.documents" :key="document._id" :class="{ 'cloud-document--active': cloud.activeBinding?.documentId === document._id }" class="cloud-document">
                <form
                  v-if="renamingId === document._id"
                  class="cloud-document__rename"
                  @submit.prevent="submitRename(document._id, document.name)"
                >
                  <input
                    :ref="setRenameInput"
                    v-model="renameDraft"
                    class="wr-field-control"
                    :aria-label="t('cloud.rename_label')"
                    maxlength="140"
                    @keydown.esc.prevent="cancelRename"
                  >
                  <button
                    type="submit"
                    class="command-button command-button--primary"
                    :aria-label="t('cloud.rename_confirm')"
                    :disabled="!renameDraft.trim() || renameDraft.trim() === document.name || isRenaming || cloud.status === 'saving'"
                  >
                    <span i-ri-check-line aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="command-button"
                    :aria-label="t('cloud.cancel')"
                    @click="cancelRename"
                  >
                    <span i-ri-close-line aria-hidden="true" />
                  </button>
                </form>
                <template v-else>
                  <button type="button" class="cloud-document__main" @click="runCloudAction(() => cloud.openDocument(document._id))">
                    <span i-ri-file-text-line aria-hidden="true" />
                    <span>
                      <span class="cloud-document__title">
                        <strong>{{ document.name }}</strong>
                        <em v-if="cloud.activeBinding?.documentId === document._id" class="cloud-document__badge">{{ t('cloud.active_badge') }}</em>
                      </span>
                      <small>{{ formatDate(document.updatedAt) }} · {{ document.validationStatus === 'valid' ? t('cloud.valid') : t('cloud.invalid_draft') }}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    class="command-button command-button--quiet cloud-document__action"
                    :aria-label="t('cloud.rename_document', { name: document.name })"
                    @click="startRename(document._id, document.name)"
                  >
                    <span i-ri-edit-line aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="command-button command-button--danger cloud-document__action"
                    :aria-label="t('cloud.move_to_trash', { name: document.name })"
                    @click="runCloudAction(() => cloud.trashDocument(document._id))"
                  >
                    <span i-ri-delete-bin-line aria-hidden="true" />
                  </button>
                </template>
              </article>
            </div>
            <p v-else class="cloud-list-empty">
              {{ t('cloud.no_resumes') }}
            </p>

            <details v-if="cloud.trashedDocuments.length" class="cloud-trash">
              <summary>{{ t('cloud.trash', { count: cloud.trashedDocuments.length }) }}</summary>
              <article v-for="document in cloud.trashedDocuments" :key="document._id" class="cloud-document">
                <span class="cloud-document__main">
                  <span i-ri-delete-bin-line aria-hidden="true" />
                  <span>
                    <strong>{{ document.name }}</strong>
                    <small>{{ t('cloud.purge_after', { date: formatDate(document.purgeAfter) }) }}</small>
                  </span>
                </span>
                <button type="button" class="command-button" @click="runCloudAction(() => cloud.restoreDocument(document._id))">
                  {{ t('cloud.restore') }}
                </button>
              </article>
            </details>

            <p v-if="cloud.status === 'saving'" class="cloud-status" role="status">
              <span i-ri-loader-4-line animate-spin aria-hidden="true" /> {{ t('cloud.saving') }}
            </p>
            <p v-else-if="cloud.lastSavedAt" class="cloud-status">
              <span i-ri-checkbox-circle-line aria-hidden="true" /> {{ t('cloud.saved_at', { date: formatDate(cloud.lastSavedAt) }) }}
            </p>
            <p v-if="cloud.errorMessage" class="cloud-error" role="alert">
              {{ cloud.errorMessage }}
            </p>
          </template>
          <p v-if="!cloud.config.enabled && cloud.errorMessage" class="cloud-error" role="alert">
            {{ cloud.errorMessage }}
          </p>
        </template>
      </section>
      <section class="profile-card profile-card--local">
        <div class="profile-card__heading">
          <div>
            <p>{{ t('cloud.local_badge') }}</p>
            <h2>{{ t('cloud.local_profile') }}</h2>
          </div>
          <button
            type="button"
            class="command-button command-button--quiet"
            :aria-pressed="user.settings.overrideInfo"
            @click="user.settings.overrideInfo = !user.settings.overrideInfo"
          >
            <span v-if="user.settings.overrideInfo" i-ri-eye-line aria-hidden="true" />
            <span v-else i-ri-eye-off-line aria-hidden="true" />
            {{ user.settings.overrideInfo ? t('cloud.override_on') : t('cloud.override_off') }}
          </button>
        </div>
        <p class="profile-card__description">
          {{ t('cloud.local_description') }}
        </p>

        <div class="profile-fields">
          <label>
            <span>{{ t('cloud.name') }}</span>
            <input v-model="user.userInfo.name" class="wr-field-control" autocomplete="name">
          </label>
          <label>
            <span>{{ t('cloud.phone') }}</span>
            <input v-model="user.userInfo.phone" class="wr-field-control" type="tel" autocomplete="tel">
          </label>
          <label>
            <span>{{ t('cloud.email') }}</span>
            <input v-model="user.userInfo.email" class="wr-field-control" type="email" autocomplete="email">
          </label>
        </div>

        <div class="profile-card__footer">
          <span v-if="!confirmClear">{{ t('cloud.local_only') }}</span>
          <span v-else>{{ t('cloud.clear_confirm') }}</span>
          <button v-if="!confirmClear" type="button" class="command-button command-button--danger" @click="confirmClear = true">
            {{ t('cloud.clear_device') }}
          </button>
          <span v-else class="profile-card__confirm-actions">
            <button type="button" class="command-button" @click="confirmClear = false">{{ t('cloud.cancel') }}</button>
            <button type="button" class="command-button command-button--danger" @click="cloud.clearDeviceData">{{ t('cloud.confirm_clear') }}</button>
          </span>
        </div>
      </section>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.profile-page {
  width: min(1120px, 100%);
  margin: 0 auto;
  padding: 40px 24px 88px;
}

.profile-page__header {
  margin-bottom: 24px;

  p {
    margin: 0 0 6px;
    color: var(--wr-c-link);
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  h1 {
    margin: 0;
    font-size: clamp(32px, 5vw, 48px);
    letter-spacing: -0.04em;
  }

  > span {
    display: block;
    max-width: 680px;
    margin-top: 10px;
    color: var(--wr-c-text-muted);
    line-height: 1.6;
  }
}

.profile-page__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  align-items: start;
  gap: 18px;
}

.profile-card {
  border: 1px solid rgb(127 127 127 / 20%);
  border-radius: var(--wr-radius-surface);
  padding: 22px;
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-surface);
}

.profile-card:only-child {
  width: min(640px, 100%);
  grid-column: 1 / -1;
}

.profile-card__heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;

  p {
    margin: 0 0 4px;
    color: var(--wr-c-text-muted);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  h2 {
    margin: 0;
    font-size: 22px;
  }

  span {
    color: var(--wr-c-text-muted);
    font-size: 12px;
  }
}

.profile-card__description {
  margin: 12px 0 22px;
  color: var(--wr-c-text-muted);
  font-size: 13px;
  line-height: 1.6;
}

.profile-fields {
  display: grid;
  gap: 15px;

  label > span {
    display: block;
    margin-bottom: 6px;
    color: var(--wr-c-text-muted);
    font-size: 12px;
    font-weight: 700;
  }
}

.profile-card__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 22px;
  border-top: 1px solid rgb(127 127 127 / 14%);
  padding-top: 14px;
  color: var(--wr-c-text-muted);
  font-size: 12px;
}

.profile-card__confirm-actions {
  display: inline-flex;
  flex: 0 0 auto;
}

.cloud-empty {
  display: flex;
  min-height: 390px;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  text-align: center;

  p {
    margin: 12px 0 5px;
    color: var(--wr-c-link);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  h2 {
    margin: 0;
    font-size: 24px;
  }

  > span:not(.cloud-empty__icon) {
    max-width: 420px;
    margin: 10px 0 22px;
    color: var(--wr-c-text-muted);
    font-size: 13px;
    line-height: 1.6;
  }
}

.cloud-empty__icon {
  display: inline-flex;
  width: 54px;
  height: 54px;
  align-items: center;
  justify-content: center;
  border-radius: var(--wr-radius-surface);
  color: var(--wr-c-link);
  background: color-mix(in srgb, var(--wr-c-link), transparent 91%);
  font-size: 30px;
}

.cloud-quota {
  margin: 20px 0;
  border-radius: 12px;
  padding: 12px 14px;
  background: var(--wr-c-bg-soft);

  div {
    display: flex;
    justify-content: space-between;
    margin-bottom: 8px;
    font-size: 12px;
  }

  progress {
    width: 100%;
    height: 7px;
    accent-color: var(--wr-c-link);
  }
}

.cloud-new {
  border: 1px solid rgb(127 127 127 / 16%);
  border-radius: var(--wr-radius-surface);
  padding: 14px;

  > label {
    display: block;
    margin-bottom: 7px;
    font-size: 12px;
    font-weight: 700;
  }

  > div {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
  }

  small {
    display: block;
    margin-top: 8px;
    color: var(--wr-c-text-muted);
    line-height: 1.5;
  }
}

.cloud-conflict {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  border: 1px solid color-mix(in srgb, var(--wr-c-warning), transparent 55%);
  border-radius: 12px;
  padding: 10px 12px;
  color: var(--wr-c-warning);
  background: var(--wr-c-warning-soft);

  > span {
    font-size: 18px;
  }

  p {
    margin: 0;
    color: var(--wr-c-text);
    font-size: 12px;
    line-height: 1.5;
  }
}

.cloud-active-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  margin-top: 14px;
  border: 1px solid color-mix(in srgb, var(--wr-c-link), transparent 65%);
  border-radius: 12px;
  padding: 12px 14px;
  background: color-mix(in srgb, var(--wr-c-link), transparent 94%);
}

.cloud-active-bar__meta {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;

  span {
    color: var(--wr-c-link);
    font-size: 11px;
    font-weight: 700;
  }

  strong {
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    color: var(--wr-c-text-muted);
    font-size: 11px;
  }
}

.cloud-active-bar__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.cloud-list-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 20px 0 7px;

  h3 {
    margin: 0;
    font-size: 14px;
  }
}

.cloud-list-heading__actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.cloud-list {
  display: grid;
  gap: 6px;
}

.cloud-document {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  border-radius: 11px;
  padding: 4px;

  &:hover,
  &--active {
    background: rgb(127 127 127 / 9%);
  }
}

.cloud-document__rename {
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 6px;
  padding: 4px;
}

.cloud-document__title {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.cloud-document__badge {
  flex: 0 0 auto;
  border-radius: 999px;
  padding: 1px 7px;
  color: var(--wr-c-link);
  background: color-mix(in srgb, var(--wr-c-link), transparent 86%);
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
}

.cloud-document__main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 10px;
  border: 0;
  padding: 7px;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;

  > span:first-child {
    flex: 0 0 auto;
    color: var(--wr-c-link);
    font-size: 20px;
  }

  > span:last-child {
    display: flex;
    min-width: 0;
    flex-direction: column;
  }

  strong,
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  strong {
    font-size: 13px;
  }

  small {
    margin-top: 2px;
    color: var(--wr-c-text-muted);
    font-size: 11px;
  }
}

.cloud-list-empty,
.cloud-status,
.cloud-error {
  color: var(--wr-c-text-muted);
  font-size: 12px;
}

.cloud-trash {
  margin-top: 15px;
  border-top: 1px solid rgb(127 127 127 / 14%);
  padding-top: 12px;

  summary {
    color: var(--wr-c-text-muted);
    font-size: 12px;
    cursor: pointer;
  }
}

.cloud-error {
  color: var(--wr-c-danger);
}

@media (max-width: 900px) {
  .profile-page__grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 767px) {
  .profile-page {
    padding: 24px max(14px, var(--wr-safe-area-right)) 48px max(14px, var(--wr-safe-area-left));
  }

  .profile-card {
    border-radius: var(--wr-radius-surface);
    padding: 17px;
  }

  .cloud-new > div {
    grid-template-columns: 1fr;
  }

  .cloud-conflict {
    grid-template-columns: auto minmax(0, 1fr);

    button {
      grid-column: 1 / -1;
      justify-self: flex-end;
      min-height: 44px;
    }
  }

  .cloud-active-bar__actions button,
  .cloud-active-bar__actions a,
  .cloud-document__action,
  .cloud-document__rename button {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
