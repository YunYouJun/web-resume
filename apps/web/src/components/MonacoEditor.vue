<script lang="ts" setup>
import type * as m from 'monaco-editor'
import { isDark } from '~/composables'

import setupMonaco from '~/monaco/setup'

import { useEditorStore } from '~/stores/editor'

import { isClient } from '~/utils'

const editorStore = useEditorStore()
const container = ref<HTMLElement | null>(null)
let disposed = false
let editorInstance: m.editor.IStandaloneCodeEditor | null = null
let mediaQuery: MediaQueryList | null = null

function mobileEditorOptions(compact: boolean): m.editor.IEditorOptions {
  if (compact) {
    return {
      folding: false,
      fontSize: 14,
      glyphMargin: false,
      lineDecorationsWidth: 4,
      lineNumbersMinChars: 3,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
    }
  }
  return {
    folding: true,
    fontSize: 14,
    glyphMargin: true,
    lineDecorationsWidth: 10,
    lineNumbersMinChars: 5,
    minimap: { enabled: true },
    scrollBeyondLastLine: true,
  }
}

function onViewportResize() {
  editorInstance?.layout()
}

function onMediaChange(event: MediaQueryListEvent) {
  editorInstance?.updateOptions(mobileEditorOptions(event.matches))
  editorInstance?.layout()
}

watch(isDark, (val) => {
  if (isClient)
    window.monaco?.editor.setTheme(val ? 'vs-dark' : 'vs')
})

useResizeObserver(container, () => {
  editorInstance?.layout()
})

if (isClient) {
  useEventListener(window, 'resize', () => {
    editorInstance?.layout()
  })
}

async function start() {
  if (!isClient)
    return

  // https://github.com/antfu/vite-ssg/issues/74
  // dynamic import
  const { monaco } = await setupMonaco()
  if (disposed || !container.value || editorStore.codeEditor)
    return

  mediaQuery = window.matchMedia('(max-width: 767px)')
  const created = monaco.editor.create(container.value, {
    ...mobileEditorOptions(mediaQuery.matches),
    language: 'yaml',
    theme: isDark.value ? 'vs-dark' : 'vs',
    wordWrap: 'on',
    // for monaco-yaml, see `src/monaco/setup.ts`
    model: monaco.editor.createModel(
      editorStore.resumeText,
      'yaml',
      monaco.Uri.parse('resume.yml'),
    ),
    value: editorStore.resumeText,
  })

  editorInstance = created
  editorStore.setEditor(created)
  monaco.editor.setTheme(isDark.value ? 'vs-dark' : 'vs')
  mediaQuery.addEventListener('change', onMediaChange)
  window.visualViewport?.addEventListener('resize', onViewportResize)

  created.onDidChangeModelContent(() => {
    editorStore.setResumeText(created.getValue())
  })
}

onMounted(() => {
  void start()
})

onUnmounted(() => {
  disposed = true
  mediaQuery?.removeEventListener('change', onMediaChange)
  mediaQuery = null
  window.visualViewport?.removeEventListener('resize', onViewportResize)
  const active = editorInstance || editorStore.codeEditor
  active?.getModel()?.dispose()
  active?.dispose()
  editorInstance = null
  editorStore.codeEditor = null
})
</script>

<template>
  <div id="editor-container" ref="container" />
</template>

<style>
#editor-container {
  width: 100%;
  height: 100%;
}
</style>
