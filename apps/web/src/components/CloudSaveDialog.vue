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
import { useCloudStore } from '~/stores/cloud'

const app = useAppStore()
const cloud = useCloudStore()
const editor = useEditorStore()
const { t } = useI18n()

const resumeName = ref('')
const nameInput = ref<HTMLInputElement | null>(null)
const hasValidationErrors = computed(() => Boolean(editor.resumeText && !editor.resumeJson))

function suggestedResumeName() {
  // Ensure rawResumeJson reflects current YAML without local profile overrides.
  void editor.resumeJson
  return editor.rawResumeJson?.basics.name?.trim() || app.curResume.title?.trim() || ''
}

watch(() => app.cloudSaveOpen, async (open) => {
  if (!open) {
    resumeName.value = ''
    return
  }
  cloud.clearError()
  resumeName.value = suggestedResumeName()
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
})

async function submit() {
  if (!resumeName.value.trim() || !editor.resumeText || cloud.status === 'saving')
    return
  const created = await cloud.createDocument(resumeName.value).catch(() => undefined)
  if (created) {
    app.cloudSaveOpen = false
    resumeName.value = ''
  }
}
</script>

<template>
  <DialogRoot v-model:open="app.cloudSaveOpen">
    <DialogPortal>
      <DialogOverlay class="app-dialog-overlay" />
      <DialogContent class="app-dialog-content cloud-save-dialog">
        <header class="app-dialog-header">
          <DialogTitle class="app-dialog-title">
            {{ t('cloud.save_dialog_title') }}
          </DialogTitle>
          <DialogDescription class="app-dialog-description">
            {{ t('cloud.save_dialog_description') }}
          </DialogDescription>
        </header>

        <form class="cloud-save-dialog__form" @submit.prevent="submit">
          <label class="cloud-save-dialog__field">
            <span>{{ t('cloud.rename_label') }}</span>
            <input
              ref="nameInput"
              v-model="resumeName"
              class="wr-field-control"
              maxlength="140"
              :placeholder="t('cloud.name_placeholder')"
            >
          </label>
          <p class="cloud-save-dialog__hint">
            {{ t('cloud.autosave_help') }}
          </p>
          <p v-if="hasValidationErrors" class="cloud-save-dialog__note" role="status">
            <span i-ri-error-warning-line aria-hidden="true" />
            <span>{{ t('cloud.save_dialog_invalid_note') }}</span>
          </p>
          <p v-if="cloud.errorMessage" class="cloud-save-dialog__error" role="alert">
            {{ cloud.errorMessage }}
          </p>
          <div class="cloud-save-dialog__actions">
            <button type="button" class="command-button" @click="app.cloudSaveOpen = false">
              {{ t('cloud.cancel') }}
            </button>
            <button
              type="submit"
              class="command-button command-button--primary"
              :disabled="!resumeName.trim() || !editor.resumeText || cloud.status === 'saving'"
              :aria-busy="cloud.status === 'saving'"
            >
              <span :class="cloud.status === 'saving' ? 'i-ri-loader-4-line animate-spin' : 'i-ri-save-3-line'" aria-hidden="true" />
              <span>{{ cloud.status === 'saving' ? t('cloud.saving') : t('cloud.save_new') }}</span>
            </button>
          </div>
        </form>

        <DialogClose class="command-button app-dialog-close" :aria-label="t('button.close')">
          <span i-ri-close-line aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style lang="scss" scoped>
.cloud-save-dialog {
  width: min(460px, calc(100vw - 32px));
}

.cloud-save-dialog__form {
  display: grid;
  gap: 12px;
  margin-top: 20px;
}

.cloud-save-dialog__field {
  display: grid;
  gap: 6px;

  span {
    color: var(--wr-c-text-muted);
    font-size: 12px;
    font-weight: 700;
  }
}

.cloud-save-dialog__hint {
  margin: 0;
  color: var(--wr-c-text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.cloud-save-dialog__note,
.cloud-save-dialog__error {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  border-radius: 9px;
  padding: 9px 11px;
  font-size: 12px;
  line-height: 1.5;
}

.cloud-save-dialog__note {
  color: var(--wr-c-warning);
  background: var(--wr-c-warning-soft);
}

.cloud-save-dialog__error {
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
}

.cloud-save-dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

@media (max-width: 767px) {
  .cloud-save-dialog {
    width: 100%;
  }
}
</style>
