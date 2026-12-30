<script lang="ts" setup>
const props = withDefaults(
  defineProps<{
    icon?: string
  }>(),
  {
    icon: 'ri:question-mark',
  },
)

const knownPrefixes = [
  'simple-icons',
  'file-icons',
  'carbon',
  'lucide',
  'logos',
  'tabler',
  'mdi',
  'ri',
  'fa',
  'ph',
]

const normalizedIcon = computed(() => {
  const raw = (props.icon || '').trim()
  if (!raw)
    return 'ri:question-mark'

  if (raw.startsWith('i-')) {
    const withoutPrefix = raw.slice(2)
    if (withoutPrefix.includes(':'))
      return withoutPrefix

    const matchedPrefix = knownPrefixes.find(prefix => withoutPrefix.startsWith(`${prefix}-`))
    if (matchedPrefix)
      return `${matchedPrefix}:${withoutPrefix.slice(matchedPrefix.length + 1)}`
  }

  return raw
})

const isIconifyName = computed(() => /^[a-z0-9-]+:[a-z0-9-]+$/i.test(normalizedIcon.value))
</script>

<template>
  <span class="icon-container">
    <span v-if="isIconifyName" class="iconify" :data-icon="normalizedIcon" />
    <span v-else class="icon-container__text">{{ props.icon }}</span>
  </span>
</template>

<style lang="scss">
.icon-container {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  vertical-align: -0.15rem;
}

.icon-container__text {
  line-height: 1;
}
</style>
