<script lang="ts" setup>
import type { Education } from '~/types/base'
import { sanitizeResumeImageSource } from '~/utils'
import IconifyIcon from '../IconifyIcon.vue'

withDefaults(defineProps<{
  education?: Education | null
}>(), {
  education: null,
})

function formatDateRange(start?: string, end?: string) {
  return [start, end].filter(Boolean).join(' ~ ')
}

function formatDetails(studyType?: string, area?: string, grade?: string) {
  return [studyType, area, grade].filter(Boolean).join(' · ')
}
</script>

<template>
  <div v-if="education">
    <base-title :icon="education.icon" :title="education.title" />
    <div
      v-for="(edu, index) in education.histories"
      :key="index"
      class="resume-education__item ml-2 mb-2"
    >
      <div class="resume-education__header">
        <div class="resume-education__school">
          <img v-if="sanitizeResumeImageSource(edu.logo)" class="school-logo" :src="sanitizeResumeImageSource(edu.logo)" alt="">
          <span v-else-if="edu.icon" class="mr-1">
            <IconifyIcon :icon="edu.icon" />
          </span>
          <strong>{{ edu.school }}</strong>
          <template v-if="edu.city">
            <IconifyIcon class="position-icon" icon="ri:map-pin-line" />
            <span>{{ edu.city }}</span>
          </template>
        </div>
        <span v-if="formatDateRange(edu.start, edu.end)" class="resume-experience__date resume-education__date">
          {{ formatDateRange(edu.start, edu.end) }}
        </span>
      </div>
      <div v-if="formatDetails(edu.studyType, edu.area, edu.grade)" mt-0.5 text-sm>
        {{ formatDetails(edu.studyType, edu.area, edu.grade) }}
      </div>
    </div>
  </div>
</template>

<style lang="scss">
.resume-education__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px 12px;
}

.resume-education__school {
  min-width: 0;
}

.resume-education__date {
  float: none;
  flex-shrink: 0;
}

.school-logo {
  display: inline;
  width: 22px;
  border-radius: 3px;
  padding-bottom: 3px;
  margin-right: 5px;
  vertical-align: middle;
}

.position-icon {
  margin-left: 10px;
}
</style>
