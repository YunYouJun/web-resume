import type * as m from 'monaco-editor'

import type { ResumeFormat, ResumeInfo, ResumeItem, ResumeMigrationWarning, ResumeSection } from '~/types'

import * as yaml from 'js-yaml'
import { acceptHMRUpdate, defineStore, skipHydrate } from 'pinia'
import { fetchText, isClient, namespace, overrideResume, reorderResumeSectionBlocks, resumeExamples } from '~/utils'
import { convertLegacyResume, readResumeDocument, reorderJsonResumeSource } from '~/utils/resume-format'

import { useAppStore } from './app'
import { useCloudStore } from './cloud'

export function locateYamlPath(source: string, errorMessage: string): { line: number, column: number } | null {
  const match = errorMessage.match(/^\/(\S+)/)
  if (!match)
    return null
  const segments = match[1]
    .split('/')
    .filter(Boolean)
    .map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
  if (!segments.length)
    return null

  const lines = source.split(/\r?\n/)
  let minLine = 0
  let maxLine = lines.length
  let parentIndent = -1
  let lastMatch: { line: number, column: number } | null = null
  let inlineAfterDash = false

  for (let s = 0; s < segments.length; s += 1) {
    const segment = segments[s]
    if (/^\d+$/.test(segment)) {
      const targetIndex = Number(segment)
      let currentIndex = -1
      let dashIndent = -1
      let itemStart = -1
      let itemEnd = maxLine
      inlineAfterDash = false

      for (let index = minLine; index < maxLine; index += 1) {
        const line = lines[index]
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#'))
          continue
        const indent = line.match(/^\s*/)?.[0].length ?? 0
        if (parentIndent >= 0 && indent < parentIndent)
          break
        if (parentIndent >= 0 && indent === parentIndent && !trimmed.startsWith('-'))
          break
        const dashMatch = line.match(/^(\s*)-(?:\s|$)/)
        if (!dashMatch)
          continue
        const currentDashIndent = dashMatch[1].length
        if (dashIndent === -1)
          dashIndent = currentDashIndent
        if (currentDashIndent !== dashIndent)
          continue
        currentIndex += 1
        if (currentIndex === targetIndex) {
          itemStart = index
          parentIndent = dashIndent
          lastMatch = { line: index + 1, column: dashIndent + 1 }
          inlineAfterDash = true
          continue
        }
        if (itemStart >= 0) {
          itemEnd = index
          break
        }
      }

      if (itemStart < 0)
        break
      minLine = itemStart
      maxLine = itemEnd
      continue
    }

    const escaped = segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const keyRe = inlineAfterDash
      ? new RegExp(`^(\\s*-\\s+|\\s*)(?:['"]?${escaped}['"]?)\\s*:`)
      : new RegExp(`^(\\s*)(?:['"]?${escaped}['"]?)\\s*:`)
    let found = false

    for (let index = minLine; index < maxLine; index += 1) {
      const line = lines[index]
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#'))
        continue
      const indent = line.match(/^\s*/)?.[0].length ?? 0
      const keyMatch = line.match(keyRe)
      if (keyMatch) {
        const isInlineDashMatch = keyMatch[1].includes('-')
        if (!isInlineDashMatch && parentIndent >= 0 && indent <= parentIndent && !(inlineAfterDash && index === minLine))
          break
        const column = keyMatch[1].length + 1
        parentIndent = isInlineDashMatch ? keyMatch[1].length : indent
        minLine = index + 1
        lastMatch = { line: index + 1, column }
        inlineAfterDash = false
        found = true
        break
      }
      if (!(inlineAfterDash && index === minLine) && parentIndent >= 0 && indent <= parentIndent)
        break
    }

    if (!found)
      break
  }

  return lastMatch
}

export const useEditorStore = defineStore('editor', () => {
  const { t } = useI18n()
  const user = useUserStore()
  const app = useAppStore()

  // must shallow to avoid stuck
  const codeEditor = shallowRef<m.editor.IStandaloneCodeEditor | null>()

  const resumeText = skipHydrate(useStorage(`${namespace}-text`, ''))
  const loadedResumeText = skipHydrate(useStorage(`${namespace}:loaded-resume-text`, ''))
  const isResumeDirty = computed(() => Boolean(resumeText.value && resumeText.value !== loadedResumeText.value))
  const resumeFormat = ref<ResumeFormat>('unknown')
  const resumeWarnings = ref<ResumeMigrationWarning[]>([])
  const resumeValidationErrors = ref<string[]>([])
  const resumeErrorPosition = ref<{ line: number, column: number } | null>(null)
  const rawResumeJson = ref<ResumeInfo | undefined>()
  const lastImportError = ref('')

  let loadSequence = 0
  let resumeCached: ResumeInfo | undefined

  function cancelPendingLoads() {
    loadSequence += 1
    app.isResumeLoading = false
  }

  const resumeJson = computed(() => {
    try {
      const document = yaml.load(resumeText.value)
      const result = readResumeDocument(document)
      resumeFormat.value = result.format
      resumeWarnings.value = result.warnings
      resumeValidationErrors.value = result.errors
      resumeCached = result.renderResume

      if (result.valid) {
        resumeErrorPosition.value = null
        clearErrorMessage()
      }
      else if (result.errors[0]) {
        const pos = locateYamlPath(resumeText.value, result.errors[0])
        resumeErrorPosition.value = pos
        setErrorMessage(pos?.line ?? 1, pos?.column ?? 1, result.errors[0])
      }
      else {
        resumeErrorPosition.value = null
      }
    }
    catch (e: any) {
      resumeCached = undefined
      resumeFormat.value = 'unknown'
      resumeWarnings.value = []
      resumeValidationErrors.value = [e instanceof Error ? e.message : String(e)]
      if (e?.mark && typeof e.mark.line === 'number') {
        const line = e.mark.line + 1
        const column = (e.mark.column ?? 0) + 1
        resumeErrorPosition.value = { line, column }
        setErrorMessage(
          line,
          column,
          e.reason || e.message || String(e),
        )
      }
      else {
        resumeErrorPosition.value = null
      }
    }

    rawResumeJson.value = resumeCached
    if (!resumeCached)
      return

    if (!user.settings.overrideInfo)
      return resumeCached
    else
      return overrideResume(resumeCached, user.userInfo)
  })

  // helper
  async function clearErrorMessage() {
    const editorModel = codeEditor.value?.getModel()
    if (editorModel && isClient) {
      const { editor } = await import('monaco-editor')
      editor.setModelMarkers(editorModel, 'yaml', [])
    }
  }

  async function setErrorMessage(
    line: number,
    column: number,
    message: string,
  ) {
    const editorModel = codeEditor.value?.getModel()
    if (editorModel && isClient) {
      const { editor, MarkerSeverity } = await import('monaco-editor')
      editor.setModelMarkers(editorModel, 'yaml', [
        {
          startLineNumber: line,
          endLineNumber: line,
          startColumn: column,
          endColumn: editorModel.getLineContent(line).length + 1,
          severity: MarkerSeverity.Error,
          message,
        },
      ])
    }
  }

  function setResumeText(value: string) {
    resumeText.value = value
  }

  function setResumeBaseline(value: string) {
    loadedResumeText.value = value
  }

  function setEditor(value: m.editor.IStandaloneCodeEditor) {
    codeEditor.value = value
  }

  function replaceEditorText(value: string, source: string) {
    if (value === resumeText.value)
      return false

    const model = codeEditor.value?.getModel()
    if (model) {
      codeEditor.value?.pushUndoStop()
      codeEditor.value?.executeEdits(source, [{
        forceMoveMarkers: true,
        range: model.getFullModelRange(),
        text: value,
      }])
      codeEditor.value?.pushUndoStop()
    }
    else {
      setResumeText(value)
    }
    return true
  }

  function applyResumeText(value: string, source = 'apply-resume') {
    return replaceEditorText(value, source)
  }

  async function importLocalFile(file: File) {
    const maxBytes = 2 * 1024 * 1024
    lastImportError.value = ''
    if (file.size > maxBytes) {
      lastImportError.value = 'Resume file cannot exceed 2 MiB'
      return false
    }

    try {
      const rawText = await file.text()
      const parsed = yaml.load(rawText)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        lastImportError.value = 'File must contain a valid YAML or JSON resume object'
        return false
      }

      const validation = readResumeDocument(parsed)
      if (!validation.valid || validation.format === 'unknown' || !validation.renderResume) {
        lastImportError.value = validation.errors[0] || 'File does not match a supported resume format'
        return false
      }

      const isJsonFile = file.name.toLowerCase().endsWith('.json')
      const nextText = isJsonFile
        ? `# JSON Resume compatible document\n${yaml.dump(parsed, { lineWidth: 120, noRefs: true })}`
        : rawText

      cancelPendingLoads()
      const cloud = useCloudStore()
      const prevCloudBinding = cloud.getBindingSnapshot()
      cloud.detachActiveDocument()
      if (resumeText.value) {
        app.restoreSnapshot = {
          baseline: loadedResumeText.value,
          cloudBinding: prevCloudBinding,
          ownerCloudDocumentId: null,
          resume: { ...app.curResume },
          text: resumeText.value,
        }
      }

      app.resumeLoadError = ''
      lastImportError.value = ''
      app.curResume = { title: file.name, url: '' }
      setResumeBaseline(nextText)
      if (codeEditor.value?.getModel())
        replaceEditorText(nextText, 'import-local-file')
      else
        setResumeText(nextText)
      return true
    }
    catch (error) {
      lastImportError.value = error instanceof Error ? error.message : String(error)
      return false
    }
  }

  function reorderSections(order: ResumeSection[]) {
    const nextText = resumeFormat.value === 'json-resume'
      ? reorderJsonResumeSource(resumeText.value, order)
      : reorderResumeSectionBlocks(resumeText.value, order)
    replaceEditorText(nextText, 'resume-section-reorder')
  }

  function prepareJsonResumeConversion() {
    const document = yaml.load(resumeText.value)
    const result = readResumeDocument(document)
    if (!result.valid || result.format !== 'legacy' || !result.renderResume)
      return

    const conversion = convertLegacyResume(result.renderResume)
    const warnings = conversion.warnings.slice()
    if (/^\s*#/m.test(resumeText.value)) {
      warnings.push({
        code: 'comment-loss',
        message: 'YAML comments are not carried into the converted document.',
        path: '/',
      })
    }
    return { ...conversion, warnings }
  }

  function previewJsonResumeConversion() {
    return prepareJsonResumeConversion()?.warnings || []
  }

  function convertToJsonResume() {
    // Conversion must enter Monaco's undo stack, including during lazy startup.
    if (!codeEditor.value?.getModel())
      return false

    const conversion = prepareJsonResumeConversion()
    if (!conversion)
      return false

    const { document, warnings } = conversion
    resumeWarnings.value = warnings
    const nextText = `# JSON Resume compatible document\n${yaml.dump(document, {
      lineWidth: 120,
      noRefs: true,
    })}`
    return replaceEditorText(nextText, 'convert-json-resume')
  }

  return {
    codeEditor,

    resumeText,
    rawResumeJson,
    resumeJson,
    resumeFormat,
    isResumeDirty,
    loadedResumeText,
    lastImportError,
    resumeErrorPosition,
    resumeValidationErrors,
    resumeWarnings,

    applyResumeText,
    cancelPendingLoads,
    importLocalFile,
    setEditor,
    setResumeBaseline,
    setResumeText,
    convertToJsonResume,
    previewJsonResumeConversion,
    reorderSections,

    async goToResume(resume: ResumeItem) {
      const url = resume.url.trim()
      if (!url)
        return false

      const seq = ++loadSequence
      app.isResumeLoading = true
      app.resumeLoadError = ''

      try {
        const loadedText = await fetchText(url)
        if (seq !== loadSequence)
          return false

        const nextResume = { ...resume, url }
        const prefix = `# ${t('editor.name')}\n`
        const text = prefix + loadedText

        useCloudStore().detachActiveDocument()
        app.restoreSnapshot = undefined
        app.curResume = nextResume
        app.setNewResume(nextResume)
        this.setResumeText(text)
        this.setResumeBaseline(text)
        codeEditor.value?.setValue(text)
        return true
      }
      catch (error) {
        if (seq === loadSequence)
          app.resumeLoadError = error instanceof Error ? error.message : String(error)
        return false
      }
      finally {
        if (seq === loadSequence)
          app.isResumeLoading = false
      }
    },

    async reset() {
      return this.goToResume(resumeExamples[0])
    },
  }
})

if (import.meta.hot)
  import.meta.hot.accept(acceptHMRUpdate(useEditorStore, import.meta.hot))
