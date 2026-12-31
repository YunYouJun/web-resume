<script lang="ts" setup>
import type { CertificateHistory } from '~/types/base'

const props = defineProps<{
  history: CertificateHistory
}>()

const history = toRef(props, 'history')
</script>

<template>
  <li v-if="history" class="resume-certificate__item">
    <div class="resume-certificate__row">
      <span class="resume-certificate__content">
        <span class="font-black text-kaiti">{{ history.name }}</span>
        <span v-if="history.place">
          <iconify-icon class="position-icon" icon="ri:map-pin-line" />
          {{ history.place }}
        </span>
      </span>
      <span v-if="history.time" class="resume-certificate__date" font="mono">
        {{ history.time }}
      </span>
    </div>
  </li>
</template>

<style lang="scss" scoped>
.resume-certificate__row {
  display: inline-flex;
  width: calc(100% - 14px);
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px 12px;
  vertical-align: top;
}

.resume-certificate__content {
  min-width: 0;
}

.resume-certificate__date {
  flex-shrink: 0;
  color: var(--wr-c-text-muted);
  font-size: 12px;
}
</style>
