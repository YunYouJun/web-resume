<script lang="ts" setup>
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'

export interface AppSelectOption {
  label: string
  value: string
}

const props = defineProps<{
  ariaLabel?: string
  ariaLabelledby?: string
  id?: string
  modelValue: string
  options: AppSelectOption[]
  placeholder?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const selectedLabel = computed(() => (
  props.options.find(option => option.value === props.modelValue)?.label
  ?? props.placeholder
  ?? props.modelValue
))
</script>

<template>
  <SelectRoot
    :model-value="props.modelValue"
    @update:model-value="value => emit('update:modelValue', String(value))"
  >
    <SelectTrigger
      :id="props.id"
      class="app-select__trigger"
      :aria-label="props.ariaLabel"
      :aria-labelledby="props.ariaLabelledby"
    >
      <SelectValue :placeholder="props.placeholder">
        {{ selectedLabel }}
      </SelectValue>
      <span class="app-select__chevron" i-ri-arrow-down-s-line aria-hidden="true" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent class="app-select__content" position="popper" :side-offset="6" align="end">
        <SelectViewport class="app-select__viewport">
          <SelectItem
            v-for="option in props.options"
            :key="option.value"
            class="app-select__item"
            :value="option.value"
          >
            <SelectItemIndicator class="app-select__indicator">
              <span i-ri-check-line aria-hidden="true" />
            </SelectItemIndicator>
            <SelectItemText>{{ option.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

<style lang="scss" scoped>
.app-select__trigger {
  box-sizing: border-box;
  display: inline-flex;
  min-width: 180px;
  min-height: 44px;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid var(--wr-c-divider);
  border-radius: var(--wr-control-radius);
  padding: 0 12px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg-soft);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;

  &:hover {
    background: var(--wr-c-hover);
  }

  &:focus-visible {
    border-color: var(--wr-c-link);
    outline: none;
    box-shadow: var(--wr-focus-ring);
  }
}

.app-select__chevron {
  flex: 0 0 auto;
  color: var(--wr-c-text-muted);
  font-size: 18px;
}

@media (max-width: 767px) {
  .app-select__trigger {
    width: 100%;
  }
}

:global(.app-select__content) {
  z-index: calc(var(--overlay-z-index) + 10);
  min-width: max(var(--reka-select-trigger-width), 180px);
  max-height: min(360px, var(--reka-select-content-available-height));
  overflow: hidden;
  border: 1px solid var(--wr-c-divider);
  border-radius: 12px;
  color: var(--wr-c-text);
  background: var(--wr-c-bg);
  box-shadow: var(--wr-shadow-overlay);
}

:global(.app-select__viewport) {
  padding: 6px;
}

:global(.app-select__item) {
  position: relative;
  display: flex;
  min-height: 40px;
  align-items: center;
  border-radius: 8px;
  padding: 7px 12px 7px 32px;
  outline: none;
  color: var(--wr-c-text);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}

:global(.app-select__item[data-highlighted]) {
  color: var(--wr-c-link);
  background: var(--wr-c-selected);
}

:global(.app-select__item[data-state='checked']) {
  font-weight: 650;
}

:global(.app-select__indicator) {
  position: absolute;
  left: 10px;
  display: inline-flex;
  color: var(--wr-c-link);
}
</style>
