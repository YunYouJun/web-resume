<script lang="ts" setup>
import { useI18n } from 'vue-i18n'

const props = defineProps<{ msg: string }>()

const { t } = useI18n()
</script>

<template>
  <div text="center">
    <h1 class="hello-resume__title font-light">
      {{ props.msg }}
    </h1>
    <small text-base op="60">
      {{ t('home.description') }}</small>
  </div>
</template>

<style lang="scss" scoped>
.hello-resume__title {
  margin: 0;
  font-size: clamp(2.25rem, 11vw, 3.75rem);
  line-height: 1.2;
}
</style>
