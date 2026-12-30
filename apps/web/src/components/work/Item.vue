<script lang="ts" setup>
import type { ProjectSet } from '~/types/base'

defineProps<{
  set: ProjectSet
}>()
</script>

<template>
  <ResumeExperienceItem :set="set" />
</template>
