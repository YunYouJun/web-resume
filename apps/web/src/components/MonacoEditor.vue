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

  const created = monaco.editor.create(container.value, {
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

  created.onDidChangeModelContent(() => {
    editorStore.setResumeText(created.getValue())
  })
}

onMounted(() => {
  void start()
})

onUnmounted(() => {
  disposed = true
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
