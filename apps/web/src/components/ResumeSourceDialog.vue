<script lang="ts" setup>
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useResumeCommands } from '~/commands'
import { useCloudStore } from '~/stores/cloud'

const app = useAppStore()
const cloud = useCloudStore()
const { execute } = useResumeCommands()
const input = ref<{ load: () => Promise<boolean> }>()
const { t } = useI18n()

async function load() {
  if (await input.value?.load())
    app.resumeSourceOpen = false
}

async function openCloudResume(documentId: string) {
  try {
    await cloud.openDocument(documentId)
    app.resumeSourceOpen = false
  }
  catch {
    // The cloud store exposes the error in the dialog and account page.
  }
}
</script>

<template>
  <DialogRoot v-model:open="app.resumeSourceOpen">
    <DialogPortal>
      <DialogOverlay class="app-dialog-overlay" />
      <DialogContent class="app-dialog-content">
        <header class="app-dialog-header">
          <DialogTitle class="app-dialog-title">
            {{ t('resume_source.title') }}
          </DialogTitle>
          <DialogDescription class="app-dialog-description">
            {{ t('resume_source.description') }}
          </DialogDescription>
        </header>
        <form class="resume-source-dialog__form" @submit.prevent="load">
          <AddressBarInput ref="input" @loaded="app.resumeSourceOpen = false" />
          <button
            type="submit"
            class="command-button command-button--primary"
            :disabled="app.isResumeLoading"
            :aria-busy="app.isResumeLoading"
          >
            <span :class="app.isResumeLoading ? 'i-ri-loader-4-line animate-spin' : 'i-ri-download-cloud-2-line'" aria-hidden="true" />
            {{ app.isResumeLoading ? t('resume_source.loading') : t('command.load_resume') }}
          </button>
        </form>
        <p v-if="app.resumeLoadError" class="resume-source-dialog__error" role="alert">
          {{ t('resume_source.error', { message: app.resumeLoadError }) }}
        </p>
        <p v-if="cloud.errorMessage" class="resume-source-dialog__error" role="alert">
          {{ cloud.errorMessage }}
        </p>
        <section class="resume-source-dialog__local">
          <div>
            <strong>{{ t('resume_source.import_local') }}</strong>
            <span>{{ t('resume_source.import_local_hint') }}</span>
          </div>
          <button type="button" class="command-button command-button--quiet" @click="execute('resume.import-file')">
            <span i-ri-file-upload-line aria-hidden="true" />
            <span>{{ t('command.import_file') }}</span>
          </button>
        </section>
        <section v-if="cloud.isAuthenticated && cloud.documents.length" class="resume-source-dialog__cloud">
          <header>
            <strong>{{ t('cloud.resumes') }}</strong>
            <span>{{ t('resume_source.cloud_description') }}</span>
          </header>
          <button v-for="document in cloud.documents.slice(0, 6)" :key="document._id" type="button" @click="openCloudResume(document._id)">
            <span i-ri-cloud-line aria-hidden="true" />
            <span>{{ document.name }}</span>
            <small>{{ document.validationStatus === 'valid' ? t('cloud.valid') : t('cloud.invalid_draft') }}</small>
          </button>
        </section>
        <DialogClose class="command-button app-dialog-close" :aria-label="t('button.close')">
          <span i-ri-close-line aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style lang="scss" scoped>
.resume-source-dialog__form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  margin-top: 22px;
}

.resume-source-dialog__error {
  margin: 12px 0 0;
  border-radius: 9px;
  padding: 9px 11px;
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
}

.resume-source-dialog__local {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  margin-top: 16px;
  border: 1px dashed var(--wr-c-divider);
  border-radius: 12px;
  padding: 12px 14px;
  background: var(--wr-c-bg-soft);

  div {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
  }

  strong {
    font-size: 13px;
  }

  span {
    color: var(--wr-c-text-muted);
    font-size: 12px;
  }
}

.resume-source-dialog__cloud {
  margin-top: 18px;
  border-top: 1px solid rgb(127 127 127 / 16%);
  padding-top: 14px;

  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 7px;
  }

  header span,
  button small {
    color: var(--wr-c-text-muted);
    font-size: 11px;
  }

  button {
    display: grid;
    width: 100%;
    min-height: 40px;
    grid-template-columns: 22px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    border: 0;
    border-radius: 9px;
    padding: 6px 8px;
    color: inherit;
    background: transparent;
    text-align: left;
    cursor: pointer;

    &:hover {
      background: var(--wr-c-hover);
    }
  }
}

@media (max-width: 520px) {
  .resume-source-dialog__form {
    grid-template-columns: 1fr;
  }
}
</style>
