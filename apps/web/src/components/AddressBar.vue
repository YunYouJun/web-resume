<script lang="ts" setup>
import { ToolbarButton, ToolbarRoot, ToolbarSeparator } from 'reka-ui'
import { useResumeCommands } from '~/commands'

const input = ref<{ load: () => Promise<boolean> }>()
const app = useAppStore()
const editor = useEditorStore()
const { execute } = useResumeCommands()
const { t } = useI18n()

async function loadDraft() {
  await input.value?.load()
}
</script>

<template>
  <form class="address-bar" @submit.prevent="loadDraft">
    <AddressBarInput ref="input" />
    <ToolbarRoot
      class="address-bar__actions"
      :aria-label="t('toolbar.primary_actions')"
    >
      <ToolbarButton
        type="submit"
        class="command-button command-button--quiet"
        :disabled="app.isResumeLoading"
        :aria-label="app.isResumeLoading ? t('resume_source.loading') : t('command.load_resume')"
      >
        <div :class="app.isResumeLoading ? 'i-ri-loader-4-line animate-spin' : 'i-ri-download-cloud-2-line'" aria-hidden="true" />
        <span>{{ app.isResumeLoading ? t('resume_source.loading') : t('command.load_resume') }}</span>
      </ToolbarButton>
      <ToolbarSeparator class="command-separator" />
      <ToolbarButton
        class="command-button command-button--quiet"
        type="button"
        :disabled="!app.curResume.url"
        :aria-label="t('command.preview_resume')"
        @click="execute('resume.preview')"
      >
        <div i-ri-slideshow-4-line aria-hidden="true" />
        <span>{{ t('command.preview_resume') }}</span>
      </ToolbarButton>
      <ToolbarButton
        class="command-button command-button--primary"
        type="button"
        :disabled="!editor.resumeJson"
        :aria-label="t('command.export_pdf')"
        @click="execute('resume.print')"
      >
        <div i-ri-printer-line aria-hidden="true" />
        <span>{{ t('command.export_pdf') }}</span>
      </ToolbarButton>
    </ToolbarRoot>
    <p v-if="app.resumeLoadError" class="address-bar__error" role="alert">
      {{ t('resume_source.error', { message: app.resumeLoadError }) }}
    </p>
  </form>
</template>

<style lang="scss" scoped>
.address-bar {
  position: relative;
  display: grid;
  flex: 1;
  grid-template-columns: minmax(220px, 1fr) auto;
  gap: var(--wr-toolbar-group-gap);
  min-width: 0;
}

.address-bar__actions {
  display: flex;
  align-items: center;
  gap: var(--wr-toolbar-control-gap);
}

.address-bar__error {
  position: absolute;
  top: calc(100% + 7px);
  left: 0;
  max-width: min(560px, 90vw);
  border: 1px solid color-mix(in srgb, var(--wr-c-danger), transparent 72%);
  border-radius: 8px;
  padding: 7px 10px;
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
  box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
}

@media (max-width: 1100px) {
  .command-button--quiet span {
    display: none;
  }
}
</style>
