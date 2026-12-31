<script lang="ts" setup>
import type { AiPromptPreset, ContactRedactionMap } from '~/utils/resume-ai'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
} from 'reka-ui'
import { useCloudStore } from '~/stores/cloud'
import {
  analyzeResumeHealth,
  buildAiPromptWithMap,
  hasRedactionEntries,
  resumeToMarkdown,
  validateAiResumeOutput,
} from '~/utils/resume-ai'
import { copyTextWithHostFallback, triggerHostHaptic } from '~/utils/ylf-host'

const app = useAppStore()
const cloud = useCloudStore()
const editor = useEditorStore()
const route = useRoute()
const router = useRouter()
const { locale, t } = useI18n()

const presets: AiPromptPreset[] = ['polish', 'tailor', 'translate', 'from-text', 'review', 'fix-yaml']

const redactContacts = ref(true)
const jobDescription = ref('')
const rawInput = ref('')
const targetLanguage = ref<'en' | 'zh-CN'>('en')
const rawReply = ref('')
const copiedRedactionMap = ref<ContactRedactionMap | null>(null)

const generatedPromptResult = computed(() => buildAiPromptWithMap({
  jobDescription: jobDescription.value,
  locale: locale.value,
  preset: app.aiAssistantPreset,
  rawInput: rawInput.value,
  redactContacts: redactContacts.value,
  resumeText: editor.resumeText,
  targetLanguage: targetLanguage.value,
  validationErrors: editor.resumeValidationErrors,
}))

const generatedPrompt = computed(() => generatedPromptResult.value.prompt)

const activeRedactionMap = computed<ContactRedactionMap>(() => {
  if (copiedRedactionMap.value && hasRedactionEntries(copiedRedactionMap.value))
    return copiedRedactionMap.value
  return generatedPromptResult.value.redactionMap
})

const validationResult = computed(() => {
  if (!rawReply.value.trim())
    return null
  return validateAiResumeOutput(rawReply.value, editor.resumeText, activeRedactionMap.value)
})

watch(() => app.aiAssistantPreset, (next, prev) => {
  if (next !== prev)
    copiedRedactionMap.value = null
})

const healthReport = computed(() => analyzeResumeHealth(editor.resumeText, {
  errors: editor.resumeValidationErrors,
  format: editor.resumeFormat,
  renderResume: editor.resumeJson,
}))

const scoreTone = computed(() => {
  if (healthReport.value.score >= 80)
    return 'ok'
  if (healthReport.value.score >= 55)
    return 'warn'
  return 'bad'
})

const pageEstimateLabel = computed(() => {
  if (healthReport.value.pageEstimate === 'short')
    return t('ai.health.page_short')
  if (healthReport.value.pageEstimate === 'multi-page')
    return t('ai.health.page_multi')
  return t('ai.health.page_one')
})

function formatLineDelta(delta: number) {
  if (delta > 0)
    return `+${delta}`
  return String(delta)
}

async function copyText(text: string, toastTitleKey: string) {
  const copied = await copyTextWithHostFallback(text)
  if (copied) {
    void triggerHostHaptic('success')
    app.showToast({ title: t(toastTitleKey) })
  }
  else {
    app.showToast({ title: t('toast.content_share_failed') })
  }
}

function copyPrompt() {
  copiedRedactionMap.value = {
    emails: { ...generatedPromptResult.value.redactionMap.emails },
    phones: { ...generatedPromptResult.value.redactionMap.phones },
  }
  void copyText(generatedPrompt.value, 'toast.prompt_copied')
}

function copyMarkdown() {
  if (!editor.rawResumeJson)
    return
  void copyText(resumeToMarkdown(editor.rawResumeJson, { redactContacts: redactContacts.value }), 'toast.markdown_copied')
}

function copyLlmsLink() {
  const origin = typeof window === 'undefined' ? 'https://resume.yunle.fun' : window.location.origin
  void copyText(`${origin}/llms.txt`, 'toast.llms_link_copied')
}

async function pasteFromClipboard() {
  try {
    rawReply.value = await navigator.clipboard.readText()
  }
  catch {
    // User can paste manually when clipboard read permission is denied.
  }
}

function waitForEditorModel(timeoutMs = 4000): Promise<boolean> {
  if (editor.codeEditor?.getModel())
    return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    let stop: () => void = () => {}
    const timer = window.setTimeout(() => {
      if (settled)
        return
      settled = true
      stop()
      resolve(false)
    }, timeoutMs)
    stop = watch(() => editor.codeEditor?.getModel(), (model) => {
      if (!model || settled)
        return
      settled = true
      window.clearTimeout(timer)
      stop()
      resolve(true)
    })
  })
}

async function applyAiOutput() {
  const result = validationResult.value
  if (!result || !result.ok)
    return

  app.restoreSnapshot = {
    baseline: editor.loadedResumeText,
    cloudBinding: cloud.getBindingSnapshot(),
    ownerCloudDocumentId: cloud.activeBinding?.documentId ?? null,
    resume: { ...app.curResume },
    text: editor.resumeText,
  }
  rawReply.value = ''
  copiedRedactionMap.value = null
  app.aiAssistantOpen = false
  editor.cancelPendingLoads()

  if (route.path !== '/editor') {
    app.skipInitialEditorReset = true
    try {
      await router.push('/editor')
      await waitForEditorModel()
    }
    finally {
      app.skipInitialEditorReset = false
    }
  }

  editor.cancelPendingLoads()
  editor.applyResumeText(result.yamlText, 'ai-assistant')
  void triggerHostHaptic('success')

  app.showToast({
    actionCommandId: 'resume.undo-restore',
    actionLabel: t('command.undo'),
    title: t('toast.ai_applied'),
  })
}

function openPreset(preset: AiPromptPreset) {
  app.aiAssistantPreset = preset
  app.aiAssistantTab = 'prompt'
}
</script>

<template>
  <DialogRoot v-model:open="app.aiAssistantOpen">
    <DialogPortal>
      <DialogOverlay class="app-dialog-overlay" />
      <DialogContent class="app-dialog-content ai-dialog">
        <header class="app-dialog-header">
          <div class="ai-dialog__title-row">
            <span class="ai-dialog__badge" aria-hidden="true">
              <span i-ri-sparkling-2-line />
            </span>
            <DialogTitle class="app-dialog-title">
              {{ t('ai.title') }}
            </DialogTitle>
          </div>
          <DialogDescription class="app-dialog-description">
            {{ t('ai.description') }}
          </DialogDescription>
        </header>

        <TabsRoot v-model="app.aiAssistantTab" class="ai-tabs">
          <TabsList class="ai-tabs__list" :aria-label="t('ai.title')">
            <TabsTrigger class="ai-tabs__trigger" value="prompt">
              <span i-ri-sparkling-2-line aria-hidden="true" />
              <span>{{ t('ai.tabs.prompt') }}</span>
            </TabsTrigger>
            <TabsTrigger class="ai-tabs__trigger" value="apply">
              <span i-ri-magic-line aria-hidden="true" />
              <span>{{ t('ai.tabs.apply') }}</span>
            </TabsTrigger>
            <TabsTrigger class="ai-tabs__trigger" value="health">
              <span i-ri-heart-pulse-line aria-hidden="true" />
              <span>{{ t('ai.tabs.health') }}</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent class="ai-tabs__panel" value="prompt">
            <div class="ai-presets" role="group" :aria-label="t('ai.tabs.prompt')">
              <button
                v-for="preset in presets"
                :key="preset"
                type="button"
                class="ai-preset-chip"
                :class="{ 'is-active': app.aiAssistantPreset === preset }"
                :aria-pressed="app.aiAssistantPreset === preset"
                @click="app.aiAssistantPreset = preset"
              >
                {{ t(`ai.presets.${preset}`) }}
              </button>
            </div>

            <div v-if="app.aiAssistantPreset === 'tailor'" class="ai-field">
              <label for="ai-jd-input">{{ t('ai.prompt.jd_label') }}</label>
              <textarea
                id="ai-jd-input"
                v-model="jobDescription"
                class="wr-field-control ai-textarea"
                rows="3"
                :placeholder="t('ai.prompt.jd_placeholder')"
              />
            </div>

            <div v-if="app.aiAssistantPreset === 'from-text'" class="ai-field">
              <label for="ai-raw-input">{{ t('ai.prompt.raw_label') }}</label>
              <textarea
                id="ai-raw-input"
                v-model="rawInput"
                class="wr-field-control ai-textarea"
                rows="4"
                :placeholder="t('ai.prompt.raw_placeholder')"
              />
            </div>

            <div v-if="app.aiAssistantPreset === 'translate'" class="ai-field ai-field--inline">
              <span>{{ t('ai.prompt.target_lang') }}</span>
              <div class="ai-lang-toggle" role="group" :aria-label="t('ai.prompt.target_lang')">
                <button
                  type="button"
                  class="ai-preset-chip"
                  :class="{ 'is-active': targetLanguage === 'en' }"
                  :aria-pressed="targetLanguage === 'en'"
                  @click="targetLanguage = 'en'"
                >
                  {{ t('ai.prompt.lang_en') }}
                </button>
                <button
                  type="button"
                  class="ai-preset-chip"
                  :class="{ 'is-active': targetLanguage === 'zh-CN' }"
                  :aria-pressed="targetLanguage === 'zh-CN'"
                  @click="targetLanguage = 'zh-CN'"
                >
                  {{ t('ai.prompt.lang_zh') }}
                </button>
              </div>
            </div>

            <label class="ai-redact-toggle">
              <input v-model="redactContacts" type="checkbox">
              <span>
                <strong>
                  <span i-ri-shield-user-line aria-hidden="true" />
                  {{ t('ai.prompt.redact_label') }}
                </strong>
                <small>{{ t('ai.prompt.redact_hint') }}</small>
              </span>
            </label>

            <div class="ai-field">
              <div class="ai-field__meta">
                <label for="ai-prompt-preview">{{ t('ai.prompt.preview_label') }}</label>
                <span>{{ t('ai.prompt.char_count', { count: generatedPrompt.length }) }}</span>
              </div>
              <textarea
                id="ai-prompt-preview"
                class="wr-field-control ai-textarea ai-textarea--mono"
                readonly
                rows="8"
                :value="generatedPrompt"
              />
            </div>

            <div class="ai-actions">
              <button type="button" class="command-button command-button--primary" @click="copyPrompt">
                <span i-ri-file-copy-line aria-hidden="true" />
                <span>{{ t('ai.prompt.copy_prompt') }}</span>
              </button>
              <button
                type="button"
                class="command-button command-button--quiet"
                :disabled="!editor.rawResumeJson"
                @click="copyMarkdown"
              >
                <span i-ri-markdown-line aria-hidden="true" />
                <span>{{ t('ai.prompt.copy_markdown') }}</span>
              </button>
              <button type="button" class="command-button command-button--quiet" @click="copyLlmsLink">
                <span i-ri-link aria-hidden="true" />
                <span>{{ t('ai.prompt.copy_llms') }}</span>
              </button>
            </div>
          </TabsContent>

          <TabsContent class="ai-tabs__panel" value="apply">
            <div class="ai-field">
              <div class="ai-field__meta">
                <label for="ai-apply-input">{{ t('ai.apply.label') }}</label>
                <button type="button" class="ai-link-btn" @click="pasteFromClipboard">
                  <span i-ri-clipboard-line aria-hidden="true" />
                  <span>{{ t('ai.apply.paste_clipboard') }}</span>
                </button>
              </div>
              <textarea
                id="ai-apply-input"
                v-model="rawReply"
                class="wr-field-control ai-textarea ai-textarea--mono"
                rows="9"
                :placeholder="t('ai.apply.placeholder')"
              />
            </div>

            <p v-if="!validationResult" class="ai-hint">
              <span i-ri-information-line aria-hidden="true" />
              <span>{{ t('ai.apply.empty_hint') }}</span>
            </p>

            <div v-else-if="validationResult.ok" class="ai-validation ai-validation--ok" role="status">
              <div class="ai-validation__head">
                <span i-ri-checkbox-circle-line aria-hidden="true" />
                <strong>{{ t('ai.apply.valid_title') }}</strong>
                <span class="ai-validation__badge">
                  {{ validationResult.format === 'json-resume' ? t('ai.apply.format_json') : t('ai.apply.format_legacy') }}
                </span>
              </div>
              <p>
                {{ t('ai.apply.lines_summary', {
                  delta: formatLineDelta(validationResult.diff.lineDelta),
                  next: validationResult.diff.nextLines,
                  prev: validationResult.diff.previousLines,
                }) }}
              </p>
              <p v-if="validationResult.diff.addedSections.length">
                {{ t('ai.apply.sections_added', { sections: validationResult.diff.addedSections.join(', ') }) }}
              </p>
              <p v-if="validationResult.diff.removedSections.length">
                {{ t('ai.apply.sections_removed', { sections: validationResult.diff.removedSections.join(', ') }) }}
              </p>
            </div>

            <div v-else class="ai-validation ai-validation--error" role="alert">
              <div class="ai-validation__head">
                <span i-ri-alert-line aria-hidden="true" />
                <strong>{{ t('ai.apply.invalid_title') }}</strong>
              </div>
              <ul>
                <li v-for="(err, idx) in validationResult.errors" :key="idx">
                  <code>{{ err }}</code>
                </li>
              </ul>
            </div>

            <div class="ai-actions">
              <button
                type="button"
                class="command-button command-button--primary"
                :disabled="!validationResult?.ok"
                @click="applyAiOutput"
              >
                <span i-ri-magic-line aria-hidden="true" />
                <span>{{ t('ai.apply.apply_button') }}</span>
              </button>
            </div>
          </TabsContent>

          <TabsContent class="ai-tabs__panel" value="health">
            <div class="ai-health-summary">
              <div class="ai-score-ring" :class="`ai-score-ring--${scoreTone}`">
                <strong>{{ healthReport.score }}</strong>
                <span>{{ t('ai.health.score_label') }}</span>
              </div>
              <div class="ai-metrics">
                <div class="ai-metric-tile">
                  <span>{{ t('ai.health.chars') }}</span>
                  <strong>{{ healthReport.charCount }}</strong>
                </div>
                <div class="ai-metric-tile">
                  <span>{{ t('ai.health.page') }}</span>
                  <strong>{{ pageEstimateLabel }}</strong>
                </div>
                <div class="ai-metric-tile">
                  <span>{{ t('ai.health.metrics') }}</span>
                  <strong>{{ healthReport.quantifiedHighlightCount }}/{{ healthReport.highlightCount }}</strong>
                </div>
                <div class="ai-metric-tile">
                  <span>{{ t('ai.health.sections') }}</span>
                  <strong>{{ healthReport.sectionCount }}</strong>
                </div>
              </div>
            </div>

            <ul class="ai-checks">
              <li
                v-for="item in healthReport.checks"
                :key="item.id"
                class="ai-check"
                :class="`ai-check--${item.status}`"
              >
                <span
                  class="ai-check__icon"
                  :class="item.status === 'pass' ? 'i-ri-checkbox-circle-line' : item.status === 'warn' ? 'i-ri-alert-line' : 'i-ri-information-line'"
                  aria-hidden="true"
                />
                <div class="ai-check__copy">
                  <strong>{{ t(item.labelKey) }}</strong>
                  <p>{{ t(item.detailKey, item.detailParams || {}) }}</p>
                </div>
                <button
                  v-if="item.suggestedPreset"
                  type="button"
                  class="command-button command-button--quiet ai-check__action"
                  @click="openPreset(item.suggestedPreset)"
                >
                  {{ t('ai.health.optimize_action') }}
                </button>
              </li>
            </ul>
          </TabsContent>
        </TabsRoot>

        <DialogClose class="command-button app-dialog-close" :aria-label="t('button.close')">
          <span i-ri-close-line aria-hidden="true" />
        </DialogClose>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style lang="scss" scoped>
.ai-dialog {
  width: min(760px, calc(100vw - 28px - var(--wr-safe-area-left) - var(--wr-safe-area-right)));
}

.ai-dialog__title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ai-dialog__badge {
  display: inline-flex;
  width: 32px;
  height: 32px;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  color: var(--wr-c-link);
  background: var(--wr-c-selected);
  font-size: 18px;
}

.ai-tabs {
  margin-top: 18px;
}

.ai-tabs__list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 12px;
  padding: 4px;
  background: var(--wr-c-bg-soft);
}

.ai-tabs__trigger {
  display: inline-flex;
  min-height: 38px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 0;
  border-radius: 9px;
  padding: 0 10px;
  color: var(--wr-c-text-muted);
  background: transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;

  &[data-state='active'] {
    color: var(--wr-c-link);
    background: var(--wr-c-bg);
    box-shadow: 0 1px 6px rgb(0 0 0 / 10%);
  }

  &:focus-visible {
    outline: 2px solid var(--wr-c-link);
    outline-offset: 1px;
  }
}

.ai-tabs__panel {
  display: grid;
  gap: 14px;
  margin-top: 16px;
  outline: none;
}

.ai-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ai-preset-chip {
  min-height: 34px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 999px;
  padding: 0 12px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg-soft);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &.is-active {
    border-color: var(--wr-c-link);
    color: var(--wr-c-link);
    background: var(--wr-c-selected);
  }

  &:focus-visible {
    outline: 2px solid var(--wr-c-link);
    outline-offset: 1px;
  }
}

.ai-field {
  display: grid;
  gap: 6px;

  label {
    font-size: 12px;
    font-weight: 700;
  }
}

.ai-field--inline {
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 12px;

  > span {
    font-size: 12px;
    font-weight: 700;
  }
}

.ai-lang-toggle {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ai-field__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  > span {
    color: var(--wr-c-text-muted);
    font-size: 11px;
  }
}

.ai-textarea {
  resize: vertical;
  line-height: 1.5;
  font-size: 13px;
}

.ai-textarea--mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.ai-redact-toggle {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 12px;
  padding: 10px 12px;
  background: var(--wr-c-bg-soft);
  cursor: pointer;

  input {
    width: 18px;
    height: 18px;
    margin-top: 2px;
    accent-color: var(--wr-c-link);
  }

  strong {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
  }

  small {
    display: block;
    margin-top: 2px;
    color: var(--wr-c-text-muted);
    font-size: 12px;
  }
}

.ai-link-btn {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: 4px;
  border: 0;
  border-radius: 8px;
  padding: 0 8px;
  color: var(--wr-c-link);
  background: transparent;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;

  &:hover {
    background: var(--wr-c-selected);
  }
}

.ai-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ai-hint {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  color: var(--wr-c-text-muted);
  font-size: 12px;
  line-height: 1.5;

  > span:first-child {
    flex: 0 0 auto;
    margin-top: 2px;
  }
}

.ai-validation {
  border-radius: 12px;
  padding: 12px 14px;
  font-size: 12px;
  line-height: 1.55;

  p {
    margin: 4px 0 0;
  }

  ul {
    margin: 8px 0 0;
    padding-left: 16px;
  }

  code {
    word-break: break-word;
  }
}

.ai-validation--ok {
  border: 1px solid color-mix(in srgb, var(--wr-c-success), transparent 65%);
  color: var(--wr-c-text);
  background: color-mix(in srgb, var(--wr-c-success), transparent 90%);
}

.ai-validation--error {
  border: 1px solid color-mix(in srgb, var(--wr-c-danger), transparent 65%);
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
}

.ai-validation__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ai-validation__badge {
  margin-left: auto;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 650;
  background: var(--wr-c-bg);
}

.ai-health-summary {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 14px;
  align-items: stretch;
}

.ai-score-ring {
  display: flex;
  min-width: 118px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--wr-c-divider);
  border-radius: 16px;
  padding: 14px 16px;
  text-align: center;

  strong {
    font-size: 36px;
    line-height: 1;
  }

  span {
    margin-top: 6px;
    color: var(--wr-c-text-muted);
    font-size: 11px;
    font-weight: 650;
  }
}

.ai-score-ring--ok {
  border-color: var(--wr-c-success);
  color: var(--wr-c-success);
  background: color-mix(in srgb, var(--wr-c-success), transparent 92%);
}

.ai-score-ring--warn {
  border-color: var(--wr-c-warning);
  color: var(--wr-c-warning);
  background: var(--wr-c-warning-soft);
}

.ai-score-ring--bad {
  border-color: var(--wr-c-danger);
  color: var(--wr-c-danger);
  background: var(--wr-c-danger-soft);
}

.ai-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.ai-metric-tile {
  display: flex;
  flex-direction: column;
  justify-content: center;
  border: 1px solid var(--wr-c-divider);
  border-radius: 12px;
  padding: 10px 12px;
  background: var(--wr-c-bg-soft);

  span {
    color: var(--wr-c-text-muted);
    font-size: 11px;
  }

  strong {
    margin-top: 3px;
    font-size: 16px;
  }
}

.ai-checks {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ai-check {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--wr-c-divider);
  border-radius: 12px;
  padding: 11px 12px;
  background: var(--wr-c-bg-soft);
}

.ai-check__icon {
  font-size: 18px;
}

.ai-check--pass .ai-check__icon {
  color: var(--wr-c-success);
}

.ai-check--warn .ai-check__icon {
  color: var(--wr-c-warning);
}

.ai-check--tip .ai-check__icon {
  color: var(--wr-c-link);
}

.ai-check__copy {
  min-width: 0;

  strong {
    font-size: 13px;
  }

  p {
    margin: 2px 0 0;
    color: var(--wr-c-text-muted);
    font-size: 12px;
    line-height: 1.45;
  }
}

.ai-check__action {
  min-height: 34px;
  font-size: 12px;
}

@media (max-width: 767px) {
  .ai-dialog {
    width: 100%;
  }

  .ai-tabs__trigger,
  .ai-preset-chip,
  .ai-check__action {
    min-height: 44px;
  }

  .ai-health-summary {
    grid-template-columns: 1fr;
  }

  .ai-check {
    grid-template-columns: 22px minmax(0, 1fr);
  }

  .ai-check__action {
    grid-column: 1 / -1;
    width: 100%;
  }

  .ai-actions > * {
    flex: 1 1 auto;
  }
}
</style>
