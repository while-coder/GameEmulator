<script setup lang="ts">
import { iconStyle } from './icons'

defineProps<{ id: string; locked?: boolean }>()
</script>

<template>
  <span v-if="locked && id === 'return1'" class="achievement-icon secret" aria-hidden="true">?</span>
  <span v-else class="achievement-icon" :class="{ locked }" :style="iconStyle(id)" aria-hidden="true"></span>
</template>

<style scoped>
.locked::before { filter: grayscale(.82) sepia(.24); opacity: .63; }
.secret { color: var(--retro-muted); font-weight: 900; }
</style>
