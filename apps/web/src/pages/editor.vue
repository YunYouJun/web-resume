<script lang="ts" setup>
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import { useResumeCommands } from '~/commands'
import { resumeTemplates } from '~/data/resume-catalog'
import { useCloudStore } from '~/stores/cloud'
import { useEditorStore } from '~/stores/editor'
import {
  appearanceOptions,
  defaultResumeAppearance,
  resolveResumeAppearance,
  resumePalettes,
} from '~/utils/resume-appearance'
import { triggerHostHaptic } from '~/utils/ylf-host'

type EditorViewMode = 'split' | 'preview' | 'code'

const editorStore = useEditorStore()
const app = useAppStore()
const cloud = useCloudStore()
const route = useRoute()
const router = useRouter()
const { execute } = useResumeCommands()
const { locale, t } = useI18n()

const cloudIndicator = computed(() => {
  if (cloud.status === 'saving')
    return { icon: 'i-ri-loader-4-line animate-spin', label: t('cloud.editor_saving'), tone: 'saving' }
  if (cloud.syncError)
    return { icon: 'i-ri-cloud-off-line', label: t('cloud.editor_sync_error'), tone: 'error' }
  if (cloud.conflictCreated)
    return { icon: 'i-ri-error-warning-line', label: t('cloud.editor_conflict'), tone: 'warning' }
  if (cloud.hasUnsavedChanges)
    return { icon: 'i-ri-upload-cloud-2-line', label: t('cloud.editor_unsaved'), tone: 'warning' }
  return { icon: 'i-ri-checkbox-circle-line', label: t('cloud.editor_synced'), tone: 'ok' }
})

function formatCloudTime(value?: number) {
  if (!value)
    return ''
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(value)
}

function notifyCloudError() {
  if (cloud.errorMessage) {
    app.showToast({
      description: cloud.errorMessage,
      title: t('cloud.toast_action_failed'),
    })
  }
}

async function loginFromEditor() {
  await cloud.login('/editor')
  if (cloud.status === 'error')
    notifyCloudError()
}

function syncCloudNow() {
  void cloud.saveCurrentResume().catch(() => {
    notifyCloudError()
  })
}

function detachCloud() {
  cloud.detachActiveDocument()
  app.showToast({ title: t('cloud.toast_detached') })
}

function handleReorder(order: Parameters<typeof editorStore.reorderSections>[0]) {
  editorStore.reorderSections(order)
  void triggerHostHaptic('light')
}

const isFullscreen = toRef(app, 'isFullscreen')
const viewMode = ref<EditorViewMode>('split')

function setViewMode(mode: EditorViewMode) {
  if (viewMode.value === mode)
    return
  viewMode.value = mode
  void triggerHostHaptic('light')
}
const splitContainer = ref<HTMLElement | null>(null)
const isResizing = ref(false)
const fileDragDepth = ref(0)

const isDraggingFile = computed(() => fileDragDepth.value > 0)
const clampedSplitRatio = computed(() => Math.min(0.75, Math.max(0.25, Number(app.editorSplitRatio) || 0.5)))
const splitStyle = computed(() => ({
  '--editor-split-percent': `${(clampedSplitRatio.value * 100).toFixed(2)}%`,
}))
const hasErrors = computed(() => Boolean(editorStore.resumeText && !editorStore.resumeJson))
const errorCount = computed(() => Math.max(1, editorStore.resumeValidationErrors.length))
const detailOptions = ['font', 'density', 'photo'] as const

onBeforeMount(async () => {
  // 若本地不存在，则设置默认值（从 AI 助手跳转应用时跳过）
  if (!editorStore.resumeText && !app.skipInitialEditorReset)
    await editorStore.reset()
})

// cache isFullscreen
let isFullscreenCache = false
watch(() => app.isPrinting, (val) => {
  if (val) {
    isFullscreenCache = app.isFullscreen
    app.isFullscreen = val
  }
  else {
    app.isFullscreen = isFullscreenCache
  }
})

watch(viewMode, async () => {
  await nextTick()
  editorStore.codeEditor?.layout()
})

function updateAppearance(key: keyof typeof appearanceOptions, value: string) {
  app.resumeAppearance = resolveResumeAppearance({ ...app.resumeAppearance, [key]: value })
}

function resetAppearance() {
  app.resumeAppearance = { ...defaultResumeAppearance }
}

async function jumpToError() {
  if (viewMode.value === 'preview')
    viewMode.value = 'split'
  await nextTick()
  const editor = editorStore.codeEditor
  const pos = editorStore.resumeErrorPosition || { line: 1, column: 1 }
  if (!editor)
    return
  editor.revealLineInCenter(pos.line)
  editor.setPosition({ lineNumber: pos.line, column: pos.column })
  editor.focus()
}

function openAiFix() {
  app.openAiAssistant({ preset: 'fix-yaml', tab: 'prompt' })
}

function startResize(event: PointerEvent) {
  if (!splitContainer.value)
    return
  event.preventDefault()
  isResizing.value = true
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
}

function moveResize(event: PointerEvent) {
  if (!isResizing.value || !splitContainer.value)
    return
  const rect = splitContainer.value.getBoundingClientRect()
  if (rect.width <= 0)
    return
  const next = (event.clientX - rect.left) / rect.width
  app.editorSplitRatio = Math.min(0.75, Math.max(0.25, next))
  editorStore.codeEditor?.layout()
}

function endResize(event: PointerEvent) {
  if (!isResizing.value)
    return
  isResizing.value = false
  const handle = event.currentTarget as HTMLElement
  if (handle.hasPointerCapture(event.pointerId))
    handle.releasePointerCapture(event.pointerId)
  editorStore.codeEditor?.layout()
}

function onSplitterKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    app.editorSplitRatio = Math.max(0.25, clampedSplitRatio.value - 0.04)
    editorStore.codeEditor?.layout()
  }
  else if (event.key === 'ArrowRight') {
    event.preventDefault()
    app.editorSplitRatio = Math.min(0.75, clampedSplitRatio.value + 0.04)
    editorStore.codeEditor?.layout()
  }
}

function resetSplitRatio() {
  app.editorSplitRatio = 0.5
  editorStore.codeEditor?.layout()
}

function isFileDrag(event: DragEvent) {
  return Boolean(event.dataTransfer?.types && Array.from(event.dataTransfer.types).includes('Files'))
}

function onFileDragEnter(event: DragEvent) {
  if (!isFileDrag(event))
    return
  event.preventDefault()
  fileDragDepth.value += 1
}

function onFileDragOver(event: DragEvent) {
  if (!isFileDrag(event))
    return
  event.preventDefault()
  if (event.dataTransfer)
    event.dataTransfer.dropEffect = 'copy'
}

function onFileDragLeave(event: DragEvent) {
  if (!isFileDrag(event))
    return
  fileDragDepth.value = Math.max(0, fileDragDepth.value - 1)
}

async function onFileDrop(event: DragEvent) {
  if (!isFileDrag(event))
    return
  event.preventDefault()
  fileDragDepth.value = 0
  const file = event.dataTransfer?.files?.[0]
  if (!file)
    return
  const ok = await editorStore.importLocalFile(file)
  if (ok) {
    if (route.query.example !== undefined || route.query.url !== undefined) {
      const nextQuery = { ...route.query }
      delete nextQuery.example
      delete nextQuery.url
      await router.replace({ query: nextQuery })
    }
    app.showToast({
      ...(app.restoreSnapshot
        ? {
            actionCommandId: 'resume.undo-restore',
            actionLabel: t('command.undo'),
          }
        : {}),
      title: t('toast.file_imported', { name: file.name }),
    })
  }
  else {
    app.showToast({
      description: editorStore.lastImportError,
      title: t('toast.file_import_failed'),
    })
  }
}
</script>

<template>
  <ResumeMigrationPanel />

  <div
    v-if="!isFullscreen"
    class="editor-page"
    :class="{ 'editor-page--resizing': isResizing }"
    @dragenter="onFileDragEnter"
    @dragover="onFileDragOver"
    @dragleave="onFileDragLeave"
    @drop="onFileDrop"
  >
    <div v-if="!app.isPrinting" class="editor-bar">
      <div class="editor-bar__group" role="group" :aria-label="t('editor.view_split')">
        <button
          type="button"
          class="editor-bar__segment"
          :class="{ 'is-active': viewMode === 'split' }"
          :aria-pressed="viewMode === 'split'"
          @click="setViewMode('split')"
        >
          <span i-ri-layout-column-line aria-hidden="true" />
          <span>{{ t('editor.view_split') }}</span>
        </button>
        <button
          type="button"
          class="editor-bar__segment"
          :class="{ 'is-active': viewMode === 'preview' }"
          :aria-pressed="viewMode === 'preview'"
          @click="setViewMode('preview')"
        >
          <span i-ri-eye-line aria-hidden="true" />
          <span>{{ t('editor.view_preview') }}</span>
        </button>
        <button
          type="button"
          class="editor-bar__segment"
          :class="{ 'is-active': viewMode === 'code' }"
          :aria-pressed="viewMode === 'code'"
          @click="setViewMode('code')"
        >
          <span i-ri-code-s-slash-line aria-hidden="true" />
          <span>{{ t('editor.view_code') }}</span>
        </button>
      </div>

      <div class="editor-bar__actions">
        <button
          v-if="hasErrors"
          type="button"
          class="editor-status editor-status--error"
          @click="jumpToError"
        >
          <span i-ri-error-warning-line aria-hidden="true" />
          <span>{{ t('editor.status_errors', { count: errorCount }) }}</span>
        </button>
        <span v-else-if="editorStore.resumeJson" class="editor-status editor-status--ok">
          <span i-ri-checkbox-circle-line aria-hidden="true" />
          <span>{{ t('editor.status_valid') }}</span>
        </span>

        <PopoverRoot>
          <PopoverTrigger class="editor-bar__btn" :aria-label="t('editor.appearance')">
            <span i-ri-palette-line aria-hidden="true" />
            <span class="editor-bar__label">{{ t('editor.appearance') }}</span>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent class="editor-appearance-popover" :side-offset="8" align="end">
              <div class="editor-appearance-popover__header">
                <strong>{{ t('settings.resume.title') }}</strong>
                <button type="button" class="editor-appearance-popover__reset" @click="resetAppearance">
                  {{ t('editor.reset_appearance') }}
                </button>
              </div>

              <div class="editor-appearance-popover__field">
                <span>{{ t('settings.resume.template') }}</span>
                <div class="editor-appearance-popover__pills">
                  <button
                    v-for="tpl in resumeTemplates"
                    :key="tpl.id"
                    type="button"
                    :class="{ 'is-selected': app.resumeTemplateId === tpl.id }"
                    @click="app.resumeTemplateId = tpl.id"
                  >
                    {{ t(tpl.nameKey) }}
                  </button>
                </div>
              </div>

              <div class="editor-appearance-popover__field">
                <span>{{ t('settings.resume.palette') }}</span>
                <div class="editor-appearance-popover__pills">
                  <button
                    v-for="palette in appearanceOptions.palette"
                    :key="palette"
                    type="button"
                    :class="{ 'is-selected': app.resumeAppearance.palette === palette }"
                    @click="updateAppearance('palette', palette)"
                  >
                    <span class="editor-palette-dot" :style="{ backgroundColor: resumePalettes[palette].heading }" aria-hidden="true" />
                    <span>{{ t(`settings.resume.options.${palette}`) }}</span>
                  </button>
                </div>
              </div>

              <div v-for="key in detailOptions" :key="key" class="editor-appearance-popover__field">
                <span>{{ t(`settings.resume.${key}`) }}</span>
                <div class="editor-appearance-popover__pills">
                  <button
                    v-for="option in appearanceOptions[key]"
                    :key="option"
                    type="button"
                    :class="{ 'is-selected': app.resumeAppearance[key] === option }"
                    @click="updateAppearance(key, option)"
                  >
                    {{ t(`settings.resume.options.${option}`) }}
                  </button>
                </div>
              </div>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>

        <button
          type="button"
          class="editor-bar__btn"
          :aria-label="t('command.import_file')"
          @click="execute('resume.import-file')"
        >
          <span i-ri-file-upload-line aria-hidden="true" />
          <span class="editor-bar__label">{{ t('editor.import_file') }}</span>
        </button>

        <button
          type="button"
          class="editor-bar__btn"
          :disabled="!editorStore.resumeText"
          :aria-label="t('command.export_yaml')"
          @click="execute('resume.export-yaml')"
        >
          <span i-ri-file-download-line aria-hidden="true" />
          <span class="editor-bar__label">{{ t('editor.export_yaml') }}</span>
        </button>

        <template v-if="cloud.config.enabled">
          <button
            v-if="!cloud.isAuthenticated"
            type="button"
            class="editor-bar__btn"
            :aria-label="t('cloud.editor_login')"
            :disabled="cloud.status === 'loading'"
            @click="loginFromEditor"
          >
            <span i-ri-cloud-line aria-hidden="true" />
            <span class="editor-bar__label">{{ t('cloud.editor_login') }}</span>
          </button>
          <button
            v-else-if="!cloud.activeBinding"
            type="button"
            class="editor-bar__btn"
            :aria-label="t('cloud.editor_save_to_drive')"
            :disabled="!editorStore.resumeText || cloud.status === 'saving'"
            @click="app.cloudSaveOpen = true"
          >
            <span class="i-ri-upload-cloud-2-line" aria-hidden="true" />
            <span class="editor-bar__label">{{ t('cloud.editor_save_to_drive') }}</span>
          </button>
          <PopoverRoot v-else>
            <PopoverTrigger
              class="editor-bar__btn"
              :class="{
                'editor-bar__btn--danger': cloudIndicator.tone === 'error',
                'editor-bar__btn--ok': cloudIndicator.tone === 'ok',
                'editor-bar__btn--warning': cloudIndicator.tone === 'warning' || cloudIndicator.tone === 'saving',
              }"
              :aria-label="`${cloud.activeBinding.name} · ${cloudIndicator.label}`"
            >
              <span :class="cloudIndicator.icon" aria-hidden="true" />
              <span class="editor-bar__label">{{ cloudIndicator.label }}</span>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent class="editor-cloud-popover" :side-offset="8" align="end">
                <div class="editor-cloud-popover__header">
                  <strong>{{ cloud.activeBinding.name }}</strong>
                  <span>v{{ cloud.activeBinding.version }}</span>
                </div>
                <p class="editor-cloud-popover__meta">
                  <template v-if="cloud.status === 'saving'">
                    {{ t('cloud.saving') }}
                  </template>
                  <template v-else-if="cloud.hasUnsavedChanges">
                    {{ t('cloud.unsaved_changes') }}
                  </template>
                  <template v-else-if="cloud.lastSavedAt">
                    {{ t('cloud.saved_at', { date: formatCloudTime(cloud.lastSavedAt) }) }}
                  </template>
                  <template v-else>
                    {{ t('cloud.synced') }}
                  </template>
                </p>
                <div v-if="cloud.conflictCreated" class="editor-cloud-popover__notice" role="status">
                  <p>{{ t('cloud.conflict_banner', { name: cloud.conflictDocumentName || cloud.activeBinding.name }) }}</p>
                  <button type="button" @click="cloud.dismissConflict()">
                    {{ t('cloud.dismiss') }}
                  </button>
                </div>
                <p v-if="cloud.syncError || cloud.errorMessage" class="editor-cloud-popover__error" role="alert">
                  {{ cloud.syncError || cloud.errorMessage }}
                </p>
                <div class="editor-cloud-popover__actions">
                  <button
                    type="button"
                    class="command-button command-button--primary"
                    :disabled="cloud.status === 'saving' || !editorStore.resumeText"
                    @click="syncCloudNow"
                  >
                    <span :class="cloud.status === 'saving' ? 'i-ri-loader-4-line animate-spin' : 'i-ri-upload-cloud-2-line'" aria-hidden="true" />
                    <span>{{ t('cloud.editor_save_now') }}</span>
                  </button>
                  <button
                    type="button"
                    class="command-button"
                    :disabled="cloud.status === 'saving' || !editorStore.resumeText"
                    @click="app.cloudSaveOpen = true"
                  >
                    <span i-ri-save-3-line aria-hidden="true" />
                    <span>{{ t('cloud.editor_save_as_new') }}</span>
                  </button>
                  <RouterLink to="/user" class="command-button command-button--quiet">
                    <span i-ri-cloud-line aria-hidden="true" />
                    <span>{{ t('cloud.editor_manage') }}</span>
                  </RouterLink>
                  <button type="button" class="command-button" @click="detachCloud">
                    <span i-ri-link-unlink-m aria-hidden="true" />
                    <span>{{ t('cloud.detach') }}</span>
                  </button>
                </div>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
        </template>

        <button
          type="button"
          class="editor-bar__btn editor-bar__btn--accent"
          @click="app.openAiAssistant({ tab: 'prompt', preset: hasErrors ? 'fix-yaml' : undefined })"
        >
          <span i-ri-sparkling-2-line aria-hidden="true" />
          <span>{{ t('editor.ai_assistant') }}</span>
        </button>
      </div>
    </div>

    <div
      ref="splitContainer"
      class="preview-container"
      :class="`preview-container--${viewMode}`"
      :style="splitStyle"
    >
      <div
        v-show="viewMode !== 'code'"
        class="resume-container"
      >
        <div class="editor-preview-scroll">
          <ResumeAll
            v-if="editorStore.resumeJson"
            class="resume editor-resume"
            editable
            :resume="editorStore.resumeJson"
            :template-id="app.resumeTemplateId"
            @reorder="handleReorder"
          />
          <div v-else-if="editorStore.resumeText" class="editor-error-card" role="alert">
            <div class="editor-error-card__head">
              <span i-ri-error-warning-line class="editor-error-card__icon" aria-hidden="true" />
              <div>
                <h2>{{ t('editor.error_title') }}</h2>
                <p>{{ t('editor.error_hint') }}</p>
              </div>
            </div>
            <p v-if="editorStore.resumeErrorPosition" class="editor-error-card__location">
              {{ t('editor.error_location', editorStore.resumeErrorPosition) }}
            </p>
            <ul v-if="editorStore.resumeValidationErrors.length" class="editor-error-card__list">
              <li v-for="(err, idx) in editorStore.resumeValidationErrors" :key="idx">
                <code>{{ err }}</code>
              </li>
            </ul>
            <div class="editor-error-card__actions">
              <button
                v-if="editorStore.resumeErrorPosition"
                type="button"
                class="command-button command-button--quiet"
                @click="jumpToError"
              >
                <span i-ri-focus-3-line aria-hidden="true" />
                <span>{{ t('editor.error_jump') }}</span>
              </button>
              <button type="button" class="command-button command-button--primary" @click="openAiFix">
                <span i-ri-sparkling-2-line aria-hidden="true" />
                <span>{{ t('editor.error_fix_with_ai') }}</span>
              </button>
            </div>
          </div>
        </div>

        <button
          v-if="!app.isPrinting"
          type="button"
          class="editor-fullscreen-button"
          :aria-label="t('command.fullscreen_editor')"
          @click="app.toggleFullscreen"
        >
          <span i-ri-fullscreen-line aria-hidden="true" />
        </button>
      </div>

      <div
        v-show="viewMode === 'split'"
        class="editor-splitter"
        role="separator"
        aria-orientation="vertical"
        :aria-label="t('editor.resize_handle')"
        :aria-valuenow="Math.round(clampedSplitRatio * 100)"
        aria-valuemin="25"
        aria-valuemax="75"
        tabindex="0"
        @pointerdown="startResize"
        @pointermove="moveResize"
        @pointerup="endResize"
        @pointercancel="endResize"
        @dblclick="resetSplitRatio"
        @keydown="onSplitterKeydown"
      />

      <div v-show="viewMode !== 'preview'" class="editor-container">
        <client-only>
          <MonacoEditor />
        </client-only>
      </div>
    </div>

    <div v-if="isDraggingFile" class="editor-drop-overlay" aria-live="polite">
      <div class="editor-drop-overlay__card">
        <span class="i-ri-upload-cloud-2-line" aria-hidden="true" />
        <strong>{{ t('editor.drop_file_hint') }}</strong>
      </div>
    </div>
  </div>

  <div v-else class="editor-fullscreen-layer">
    <div class="editor-fullscreen-scroll">
      <ResumeAll
        v-if="editorStore.resumeJson"
        class="resume editor-resume"
        editable
        :resume="editorStore.resumeJson"
        :template-id="app.resumeTemplateId"
        @reorder="handleReorder"
      />
    </div>

    <button
      v-if="!app.isPrinting"
      type="button"
      class="editor-fullscreen-button editor-fullscreen-button--fixed"
      :aria-label="t('command.exit_fullscreen')"
      @click="app.toggleFullscreen"
    >
      <span i-ri-fullscreen-exit-line aria-hidden="true" />
    </button>
  </div>
</template>

<style lang="scss">
.editor-page {
  --editor-bar-height: 46px;
  position: relative;
  overflow: hidden;
  height: calc(100dvh - var(--top-nav-height) - var(--bottom-menu-height));
  text-align: center;
}

.editor-page--resizing {
  user-select: none;
  cursor: col-resize;
}

.editor-bar {
  display: flex;
  height: var(--editor-bar-height);
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px solid var(--wr-c-divider);
  padding: 0 max(10px, var(--wr-safe-area-right)) 0 max(10px, var(--wr-safe-area-left));
  background: var(--wr-c-bg);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.editor-bar__group {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 10px;
  padding: 2px;
  background: var(--wr-c-bg-soft);
}

.editor-bar__segment {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: 5px;
  border: 0;
  border-radius: 8px;
  padding: 0 9px;
  color: var(--wr-c-text-muted);
  background: transparent;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;

  &:hover:not(.is-active) {
    color: var(--wr-c-text);
    background: var(--wr-c-hover);
  }

  &.is-active {
    color: var(--wr-c-link);
    background: var(--wr-c-bg);
    box-shadow: 0 1px 4px rgb(0 0 0 / 10%);
  }

  &:focus-visible {
    outline: 2px solid var(--wr-c-link);
    outline-offset: 1px;
  }
}

.editor-bar__actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
}

.editor-bar__btn {
  display: inline-flex;
  min-width: 32px;
  min-height: 32px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 9px;
  padding: 0 9px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;

  &:hover:not(:disabled) {
    background: var(--wr-c-hover);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: var(--wr-disabled-opacity);
  }

  &:focus-visible {
    outline: 2px solid var(--wr-c-link);
    outline-offset: 2px;
  }
}

.editor-bar__btn--accent {
  border-color: color-mix(in srgb, var(--wr-c-link), transparent 55%);
  color: var(--wr-c-link);
  background: var(--wr-c-selected);

  &:hover:not(:disabled) {
    background: color-mix(in srgb, var(--wr-c-link), transparent 82%);
  }
}

.editor-bar__btn--ok {
  border-color: color-mix(in srgb, var(--wr-c-success), transparent 58%);
  color: var(--wr-c-success);
  background: color-mix(in srgb, var(--wr-c-success), transparent 90%);
}

.editor-bar__btn--warning {
  border-color: color-mix(in srgb, var(--wr-c-warning), transparent 55%);
  color: var(--wr-c-warning);
  background: var(--wr-c-warning-soft);
}

.editor-bar__btn--danger {
  border-color: color-mix(in srgb, var(--wr-c-danger), transparent 55%);
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
}

.editor-status {
  display: inline-flex;
  min-height: 28px;
  align-items: center;
  gap: 4px;
  border: 0;
  border-radius: 999px;
  padding: 0 9px;
  font: inherit;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.editor-status--ok {
  color: var(--wr-c-success);
  background: color-mix(in srgb, var(--wr-c-success), transparent 88%);
}

.editor-status--error {
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--wr-c-danger);
    outline-offset: 2px;
  }
}

.preview-container {
  display: flex;
  height: calc(100% - var(--editor-bar-height));
  text-align: left;
  overflow: hidden;
  border-bottom: 1px solid var(--wr-c-divider);
}

.resume-container,
.editor-container {
  position: relative;
  height: 100%;
  min-width: 0;
  min-height: 0;
  text-align: left;
}

.resume-container {
  z-index: 99;
  flex: 0 0 var(--editor-split-percent, 50%);
  overflow: hidden;
}

.editor-container {
  flex: 1 1 0%;
}

.preview-container--preview .resume-container,
.preview-container--code .editor-container {
  flex: 1 1 100%;
}

.editor-splitter {
  position: relative;
  z-index: 100;
  flex: 0 0 7px;
  margin: 0 -3px;
  cursor: col-resize;
  touch-action: none;

  &::after {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 1px;
    background: var(--wr-c-divider);
    content: '';
    transition: background-color 150ms ease, width 150ms ease;
  }

  &:hover::after,
  &:focus-visible::after {
    left: 2px;
    width: 3px;
    background: var(--wr-c-link);
  }

  &:focus-visible {
    outline: none;
  }
}

.editor-preview-scroll {
  position: absolute;
  inset: 0;
  overflow: auto;
  background: var(--wr-c-resume-bg);
}

.editor-resume {
  min-width: 500px;
}

.editor-fullscreen-layer {
  position: relative;
  z-index: 101;
  width: 100%;
  min-height: 100dvh;
  padding: var(--wr-safe-area-top) var(--wr-safe-area-right) var(--wr-safe-area-bottom) var(--wr-safe-area-left);
  background: var(--wr-c-resume-bg);
}

.editor-fullscreen-scroll {
  width: 100%;
  overflow: auto;
}

.editor-fullscreen-button {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 102;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 999px;
  color: var(--wr-c-text);
  background: color-mix(in srgb, var(--wr-c-bg), transparent 18%);
  backdrop-filter: blur(8px);
  opacity: 0.78;
  cursor: pointer;
  transition: background-color 150ms ease, opacity 150ms ease;

  &:hover {
    color: var(--wr-c-text);
    background: var(--wr-c-hover);
    opacity: 1;
  }

  &:focus-visible {
    outline: 2px solid var(--wr-c-link);
    outline-offset: 2px;
    opacity: 1;
  }
}

.editor-fullscreen-button--fixed {
  position: fixed;
  top: calc(10px + var(--wr-safe-area-top));
  right: max(10px, var(--wr-safe-area-right));
}

.editor-error-card {
  margin: 28px auto;
  width: min(560px, calc(100% - 32px));
  border: 1px solid color-mix(in srgb, var(--wr-c-danger), transparent 65%);
  border-radius: var(--wr-radius-surface);
  padding: 20px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-surface);
}

.editor-error-card__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;

  h2 {
    margin: 0;
    font-size: 18px;
  }

  p {
    margin: 4px 0 0;
    color: var(--wr-c-text-muted);
    font-size: 13px;
    line-height: 1.5;
  }
}

.editor-error-card__icon {
  flex: 0 0 auto;
  color: var(--wr-c-danger);
  font-size: 24px;
}

.editor-error-card__location {
  display: inline-flex;
  margin: 12px 0 0;
  border-radius: 999px;
  padding: 3px 10px;
  color: var(--wr-c-warning);
  background: var(--wr-c-warning-soft);
  font-size: 12px;
  font-weight: 600;
}

.editor-error-card__list {
  display: grid;
  gap: 6px;
  margin: 14px 0 0;
  padding: 12px;
  border-radius: 10px;
  background: var(--wr-c-danger-soft);
  list-style: none;

  code {
    color: var(--wr-c-danger);
    font-size: 12px;
    word-break: break-word;
  }
}

.editor-error-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}

.editor-drop-overlay {
  position: absolute;
  z-index: 250;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  background: color-mix(in srgb, var(--wr-c-bg), transparent 16%);
  backdrop-filter: blur(6px);
  pointer-events: none;
}

.editor-drop-overlay__card {
  display: grid;
  justify-items: center;
  gap: 10px;
  border: 2px dashed var(--wr-c-link);
  border-radius: var(--wr-radius-dialog);
  padding: 32px 40px;
  color: var(--wr-c-link);
  background: var(--wr-c-bg);
  font-size: 15px;

  > span {
    font-size: 36px;
  }
}

.editor-appearance-popover {
  z-index: var(--overlay-z-index);
  width: min(330px, calc(100vw - 24px));
  border: 1px solid var(--wr-c-divider);
  border-radius: 14px;
  padding: 14px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-overlay);
}

.editor-appearance-popover__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  font-size: 13px;
}

.editor-appearance-popover__reset {
  border: 0;
  padding: 2px 6px;
  color: var(--wr-c-link);
  background: transparent;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.editor-appearance-popover__field {
  display: grid;
  gap: 6px;
  margin-top: 10px;

  > span {
    color: var(--wr-c-text-muted);
    font-size: 11px;
    font-weight: 700;
  }
}

.editor-appearance-popover__pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;

  button {
    display: inline-flex;
    min-height: 32px;
    align-items: center;
    gap: 5px;
    border: 1px solid var(--wr-c-divider);
    border-radius: 8px;
    padding: 0 9px;
    color: var(--wr-c-text);
    background: var(--wr-c-bg-soft);
    font: inherit;
    font-size: 12px;
    cursor: pointer;

    &.is-selected {
      border-color: var(--wr-c-link);
      color: var(--wr-c-link);
      background: var(--wr-c-selected);
      font-weight: 650;
    }

    &:focus-visible {
      outline: 2px solid var(--wr-c-link);
      outline-offset: 1px;
    }
  }
}

.editor-palette-dot {
  width: 10px;
  height: 10px;
  border: 1px solid rgb(127 127 127 / 45%);
  border-radius: 50%;
}

.editor-cloud-popover {
  z-index: var(--overlay-z-index);
  width: min(320px, calc(100vw - 24px));
  border: 1px solid var(--wr-c-divider);
  border-radius: 14px;
  padding: 14px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-overlay);
}

.editor-cloud-popover__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;

  strong {
    overflow: hidden;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  span {
    flex: 0 0 auto;
    color: var(--wr-c-text-muted);
    font-size: 11px;
  }
}

.editor-cloud-popover__meta {
  margin: 4px 0 12px;
  color: var(--wr-c-text-muted);
  font-size: 12px;
}

.editor-cloud-popover__notice,
.editor-cloud-popover__error {
  margin: 0 0 10px;
  border-radius: 9px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
}

.editor-cloud-popover__notice {
  color: var(--wr-c-warning);
  background: var(--wr-c-warning-soft);

  p {
    margin: 0;
  }

  button {
    margin-top: 6px;
    border: 0;
    padding: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    font-size: 11px;
    font-weight: 700;
    text-decoration: underline;
    cursor: pointer;
  }
}

.editor-cloud-popover__error {
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
}

.editor-cloud-popover__actions {
  display: grid;
  gap: 6px;

  > button,
  > a {
    justify-content: flex-start;
  }
}

@media (max-width: 900px) {
  .editor-bar__label,
  .editor-status--ok {
    display: none;
  }
}

@media (max-width: 767px) {
  .editor-bar__segment,
  .editor-bar__btn {
    min-height: 40px;
  }
}

@media (max-width: 639px) {
  .editor-page {
    --editor-bar-height: 50px;
  }

  .preview-container {
    flex-direction: column;
  }

  .resume-container,
  .editor-container {
    width: 100%;
    flex: 1 1 50%;
    height: 50%;
  }

  .preview-container--preview .resume-container,
  .preview-container--code .editor-container {
    height: 100%;
    flex: 1 1 100%;
  }

  .resume-container {
    border-bottom: 1px solid var(--wr-c-divider);
  }

  .editor-splitter {
    display: none;
  }

  .editor-resume {
    min-width: 0;
  }
}

@media print {
  .editor-bar,
  .editor-splitter,
  .editor-fullscreen-button,
  .editor-drop-overlay {
    display: none;
  }
}
</style>
