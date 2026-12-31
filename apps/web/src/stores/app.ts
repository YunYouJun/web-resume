import type { CloudResumeBinding, ResumeItem, ResumeTemplateId } from '~/types'
import type { AiPromptPreset } from '~/utils/resume-ai'
import { isClient } from '@vueuse/core'
import { acceptHMRUpdate, defineStore, skipHydrate } from 'pinia'
import { defaultResumeTemplateId, resolveResumeTemplateId } from '~/data/resume-catalog'
import { getPreviewUrl, namespace, resumeExamples } from '~/utils'
import { defaultResumeAppearance, resolveResumeAppearance } from '~/utils/resume-appearance'

export const useAppStore = defineStore('app', () => {
  const isPrinting = ref(false)
  const showToolbar = ref(true)
  const inYunleApp = ref(false)
  const nativeNavigationActive = ref(false)
  const hostCapsuleRight = ref(0)

  // resume is full screen
  const isFullscreen = ref(false)

  const commandPaletteOpen = ref(false)
  const cloudSaveOpen = ref(false)
  const resumeSourceOpen = ref(false)
  const onboardingOpen = ref(false)
  const aiAssistantOpen = ref(false)
  const aiAssistantTab = ref<'prompt' | 'apply' | 'health'>('prompt')
  const aiAssistantPreset = ref<AiPromptPreset>('polish')
  const isResumeLoading = ref(false)
  const resumeLoadError = ref('')
  const skipInitialEditorReset = ref(false)

  const hasSeenPrintGuide = skipHydrate(useStorage(`${namespace}:print-guide-seen`, false))
  const recentCommandIds = skipHydrate(useStorage<string[]>(`${namespace}:recent-commands`, []))
  const editorSplitRatio = skipHydrate(useStorage<number>(`${namespace}:editor-split`, 0.5))

  const toastOpen = ref(false)
  const toast = ref<{
    actionCommandId?: string
    actionLabel?: string
    description?: string
    title: string
  }>({ title: '' })

  const restoreSnapshot = ref<{
    baseline: string
    cloudBinding?: CloudResumeBinding | null
    ownerCloudDocumentId?: string | null
    resume: ResumeItem
    text: string
  }>()

  const resumeTemplateId = skipHydrate(useStorage<ResumeTemplateId>(`${namespace}:resume-template`, defaultResumeTemplateId))
  resumeTemplateId.value = resolveResumeTemplateId(resumeTemplateId.value)

  const resumeAppearance = skipHydrate(useStorage(`${namespace}:resume-appearance`, { ...defaultResumeAppearance }))
  resumeAppearance.value = resolveResumeAppearance(resumeAppearance.value)

  const usedResumes = skipHydrate(useStorage<ResumeItem[]>(`${namespace}:used-resumes`, [{ url: '' }].concat(resumeExamples)))
  resumeExamples.forEach((example) => {
    if (!usedResumes.value.some(resume => resume.url === example.url))
      usedResumes.value.push(example)
  })
  const curResume = skipHydrate(useStorage<ResumeItem>(`${namespace}:cur-resume`, resumeExamples[0]))
  const copiedResumeUrl = computed(() => {
    if (!isClient)
      return ''
    return getPreviewUrl(curResume.value, 'url', resumeTemplateId.value, resumeAppearance.value)
  })

  function toggleFullscreen() {
    isFullscreen.value = !isFullscreen.value
  }

  function openAiAssistant(options?: { tab?: 'prompt' | 'apply' | 'health', preset?: AiPromptPreset }) {
    if (options?.tab)
      aiAssistantTab.value = options.tab
    if (options?.preset)
      aiAssistantPreset.value = options.preset
    aiAssistantOpen.value = true
  }

  return {
    aiAssistantOpen,
    aiAssistantPreset,
    aiAssistantTab,
    cloudSaveOpen,
    commandPaletteOpen,
    editorSplitRatio,
    hasSeenPrintGuide,
    hostCapsuleRight,
    inYunleApp,
    isResumeLoading,
    isFullscreen,
    isPrinting,
    nativeNavigationActive,
    onboardingOpen,
    recentCommandIds,
    restoreSnapshot,
    resumeLoadError,
    resumeSourceOpen,
    showToolbar,
    skipInitialEditorReset,
    toast,
    toastOpen,

    resumeTemplateId,
    resumeAppearance,

    curResume,
    usedResumes,
    copiedResumeUrl,

    openAiAssistant,
    toggleFullscreen,
    recordCommand(id: string) {
      recentCommandIds.value = [id, ...recentCommandIds.value.filter(commandId => commandId !== id)].slice(0, 5)
    },
    showToast(nextToast: typeof toast.value) {
      toast.value = nextToast
      toastOpen.value = false
      nextTick(() => {
        toastOpen.value = true
      })
    },
    setNewResume(r: ResumeItem) {
      if (r.url) {
        if (!usedResumes.value.some(v => v.url === r.url))
          usedResumes.value.push(r)
      }
    },
    removeResume(r: ResumeItem) {
      const idx = usedResumes.value.findIndex(v => v.url === r.url)
      if (idx !== -1)
        usedResumes.value.splice(idx, 1)
    },
  }
})

if (import.meta.hot)
  import.meta.hot.accept(acceptHMRUpdate(useAppStore, import.meta.hot))
