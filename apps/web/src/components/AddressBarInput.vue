<script lang="ts" setup>
import type { ResumeItem } from '~/types'
import {
  ComboboxAnchor,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxPortal,
  ComboboxRoot,
  ComboboxTrigger,
  ComboboxViewport,
} from 'reka-ui'
import { resumeExamples } from '~/utils'

const emit = defineEmits<{
  loaded: []
}>()

const app = useAppStore()
const editor = useEditorStore()
const { t } = useI18n()

const open = ref(false)
const draftUrl = ref(app.curResume.url)

watch(() => app.curResume.url, (url) => {
  draftUrl.value = url
})

const filteredResume = computed<ResumeItem[]>(() => {
  const query = draftUrl.value.trim().toLowerCase().replace(/\s+/g, '')
  if (!query)
    return app.usedResumes.filter(resume => resume.url)

  return app.usedResumes.filter((resume) => {
    const title = resume.title?.toLowerCase().replace(/\s+/g, '') || ''
    const url = resume.url.toLowerCase().replace(/\s+/g, '')
    return title.includes(query) || url.includes(query)
  })
})

async function load(resume: ResumeItem = { url: draftUrl.value }) {
  const loaded = await editor.goToResume(resume)
  if (loaded) {
    draftUrl.value = app.curResume.url
    open.value = false
    emit('loaded')
  }
  return loaded
}

function isExampleUrl(url: string) {
  return resumeExamples.some(example => example.url === url)
}

async function selectRecent(resume: ResumeItem) {
  draftUrl.value = resume.url
  open.value = false
  if (resume.url !== app.curResume.url)
    await load(resume)
}

function onInputEnter(event: KeyboardEvent) {
  event.preventDefault()
  void load()
}

defineExpose({ load })
</script>

<template>
  <ComboboxRoot
    v-model:open="open"
    v-model:search-term="draftUrl"
    :model-value="app.curResume.url"
    :ignore-filter="true"
    :open-on-click="false"
    class="resume-source-input"
  >
    <label class="sr-only">
      {{ t('resume_source.label') }}
    </label>
    <ComboboxAnchor class="resume-source-input__field">
      <ComboboxInput
        v-model="draftUrl"
        class="wr-field-control resume-source-input__control"
        :placeholder="t('home.address_placeholder')"
        :aria-label="t('resume_source.label')"
        autocomplete="url"
        @keydown.enter="onInputEnter"
      />
      <ComboboxTrigger
        class="command-button resume-source-input__history"
        :aria-label="t('command.group.recent')"
      >
        <div i-ri-history-line aria-hidden="true" />
      </ComboboxTrigger>
    </ComboboxAnchor>

    <ComboboxPortal>
      <ComboboxContent
        class="resume-source-input__options"
        position="popper"
        :side-offset="6"
        align="start"
        :aria-label="t('resume_source.recent_title')"
      >
        <div class="resume-source-input__header" role="presentation">
          <strong>{{ t('resume_source.recent_title') }}</strong>
          <span>{{ t('resume_source.recent_description') }}</span>
        </div>

        <ComboboxViewport class="resume-source-input__viewport">
          <ComboboxEmpty class="resume-source-input__empty">
            {{ t('not-found') }}
          </ComboboxEmpty>

          <ComboboxItem
            v-for="resume in filteredResume"
            :key="resume.url"
            :value="resume.url"
            :text-value="`${resume.title || ''} ${resume.url}`"
            class="resume-source-input__option"
            :class="{ 'is-selected': resume.url === app.curResume.url }"
            @select.prevent="selectRecent(resume)"
          >
            <span class="resume-source-input__option-text">
              <strong>{{ resume.title || t('resume_source.untitled') }}</strong>
              <span :title="resume.url">{{ resume.url }}</span>
            </span>
            <ComboboxItemIndicator class="resume-source-input__selected">
              <span i-ri-check-line aria-hidden="true" />
            </ComboboxItemIndicator>
            <button
              v-if="!isExampleUrl(resume.url)"
              type="button"
              class="command-button resume-source-input__remove"
              :aria-label="`${t('command.remove_recent')}: ${resume.title || resume.url}`"
              @pointerdown.stop
              @click.stop.prevent="app.removeResume(resume)"
            >
              <div i-ri-close-line aria-hidden="true" />
            </button>
          </ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>

<style lang="scss" scoped>
.resume-source-input {
  position: relative;
  width: 100%;
}

.resume-source-input__field {
  position: relative;
}

.resume-source-input__control {
  padding-right: calc(var(--wr-control-size) + 12px);
}

.resume-source-input__history,
.resume-source-input__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--wr-control-size);
  min-height: var(--wr-control-size);
  border-radius: 9px;
}

.resume-source-input__history {
  position: absolute;
  top: 50%;
  right: 4px;
  transform: translateY(-50%);
}

:global(.resume-source-input__options) {
  z-index: calc(var(--overlay-z-index) + 10);
  width: min(520px, max(var(--reka-combobox-trigger-width), 280px));
  max-height: min(320px, 50vh);
  overflow: hidden;
  border: 1px solid var(--wr-c-divider);
  border-radius: 12px;
  padding: 5px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-overlay);
}

:global(.resume-source-input__viewport) {
  max-height: min(260px, 42vh);
  overflow-y: auto;
}

:global(.resume-source-input__header) {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 8px;
  margin: 0 2px 4px;
  border-bottom: 1px solid var(--wr-c-divider);
  padding: 5px 8px 7px;

  strong {
    flex: 0 0 auto;
    font-size: 12px;
    font-weight: 700;
  }

  span {
    overflow: hidden;
    color: var(--wr-c-text-muted);
    font-size: 11px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

:global(.resume-source-input__empty) {
  padding: 10px;
  color: var(--wr-c-text-muted);
  font-size: 12px;
}

:global(.resume-source-input__option) {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  border-radius: 8px;
  padding: 4px 6px 4px 10px;
  outline: none;
  cursor: pointer;

  &[data-highlighted] {
    background: var(--wr-c-hover);
  }

  &.is-selected,
  &[data-state='checked'] {
    color: var(--wr-c-link);
    background: var(--wr-c-selected);
    box-shadow: inset 3px 0 0 var(--wr-c-link);
  }

  &[data-highlighted].is-selected,
  &[data-highlighted][data-state='checked'] {
    background: color-mix(in srgb, var(--wr-c-link), transparent 84%);
  }
}

:global(.resume-source-input__option-text) {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;

  strong,
  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  strong {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.25;
  }

  span {
    font-size: 11px;
    line-height: 1.25;
    opacity: 0.72;
  }
}

:global(.resume-source-input__selected) {
  display: inline-flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  flex: 0 0 20px;
}
</style>
