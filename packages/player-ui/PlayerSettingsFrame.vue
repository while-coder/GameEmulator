<script setup lang="ts">
import { ref, useId, watch, type Component } from 'vue'
import './settings.css'
import './settingsPage.css'

defineOptions({ inheritAttrs: false })
withDefaults(defineProps<{
  show: boolean
  title: string
  modal: Component
  page?: boolean
  closable?: boolean
}>(), { closable: true })
const emit = defineEmits<{ close: [] }>()
const titleId = useId()
const pageRoot = ref<HTMLElement | null>(null)
const backButton = ref<HTMLButtonElement | null>(null)

watch(pageRoot, root => {
  if (root) backButton.value?.focus({ preventScroll: true })
}, { flush: 'post' })
defineExpose({ pageRoot })
</script>

<template>
  <Teleport v-if="page" to="body">
    <section v-if="show" ref="pageRoot" v-bind="$attrs" class="player-modal platform-settings-page settings-page-layout" :aria-labelledby="titleId">
      <header class="platform-settings-header settings-page-header" data-nav-row>
        <button ref="backButton" type="button" class="settings-back" :disabled="!closable" @click="emit('close')">‹ 返回</button>
        <h1 :id="titleId">{{ title }}</h1>
      </header>
      <slot />
    </section>
  </Teleport>
  <component :is="modal" v-else v-bind="$attrs" :show="show" :title="title" width="840px" fill-height class="player-modal"
    :closable="closable" :mask-closable="closable" :close-on-esc="false" :body-scrollable="false"
    @close="emit('close')">
    <slot />
  </component>
</template>
