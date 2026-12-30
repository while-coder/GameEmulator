<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { cheatFormatHint, enabledCheatCodes, parseCheatCodes, readCheats, writeCheats, type CheatSystem, type GameCheats } from '../shared/cheats'
import { cheatPresets, hasLibretroCheats } from '../shared/cheatPresets'
import { finishTextEditing } from './remoteNavigation'
import { navEnabled, useRemoteNav } from './useRemoteNav'

const props = defineProps<{
  gameName: string
  rom: string
  system: CheatSystem
  apply: (codes: readonly string[]) => void | Promise<void>
}>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement | null>(null)
const presets = computed(() => cheatPresets(props.system, props.rom))
const cheats = ref(readCheats(props.system, props.rom))
const entries = computed(() => cheats.value.entries)
const editing = ref<number | null>(null)
const name = ref(''), code = ref('')
const busy = ref(false), error = ref('')
const addButton = ref<HTMLButtonElement | null>(null)
const editorHeading = ref<HTMLElement | null>(null)

function back() {
  if (busy.value) return
  if (editing.value !== null) finishEdit()
  else emit('close')
}
function backFromInput() {
  if (!navEnabled.value || !finishTextEditing()) back()
}
function beginEdit(index: number) {
  const entry = entries.value[index]
  editing.value = index
  name.value = entry?.name ?? ''
  code.value = entry?.code ?? ''
  error.value = ''
  void nextTick(() => editorHeading.value?.focus())
}
function finishEdit() {
  editing.value = null
  error.value = ''
  void nextTick(() => addButton.value?.focus())
}
async function update(next: GameCheats) {
  if (busy.value) return false
  busy.value = true
  error.value = ''
  try {
    const currentCodes = enabledCheatCodes(props.system, props.rom, cheats.value)
    const nextCodes = enabledCheatCodes(props.system, props.rom, next)
    const changed = currentCodes.join('\n') !== nextCodes.join('\n')
    if (changed) await props.apply(nextCodes)
    try { writeCheats(props.system, props.rom, next) }
    catch {
      if (changed) await props.apply(currentCodes)
      throw new Error('无法保存金手指，请检查设备存储空间')
    }
    cheats.value = next
    return true
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
    return false
  } finally { busy.value = false }
}
async function save() {
  const index = editing.value
  if (index === null || busy.value) return
  try {
    const normalized = parseCheatCodes(props.system, code.value).join('\n')
    const next = [...entries.value]
    next[index] = { name: name.value.trim(), code: normalized, enabled: next[index]?.enabled ?? false }
    if (await update({ ...cheats.value, entries: next })) finishEdit()
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
}
function selectPreset(id: string, choice: string) {
  if ((cheats.value.selections[id] ?? '') === choice) return
  const selections = { ...cheats.value.selections }
  if (choice) selections[id] = choice
  else delete selections[id]
  void update({ ...cheats.value, selections })
}
function toggle(index: number) {
  const next = entries.value.map((entry, i) => i === index ? { ...entry, enabled: !entry.enabled } : entry)
  void update({ ...cheats.value, entries: next })
}
async function remove(index: number) {
  const next = entries.value.filter((_, i) => i !== index)
  if (await update({ ...cheats.value, entries: next })) finishEdit()
}

useRemoteNav({ container: panel, active: computed(() => !!panel.value), autoFocus: true, priority: 20, onBack: backFromInput })
onMounted(() => panel.value?.showModal())
onBeforeUnmount(() => panel.value?.close())
defineExpose({ back: backFromInput })
</script>

<template>
  <Teleport to="body">
    <dialog ref="panel" class="player-cheats" aria-labelledby="player-cheats-title" @cancel.prevent="backFromInput">
      <header>
        <div class="cheat-heading"><h1 id="player-cheats-title">金手指</h1><p>{{ gameName }}</p></div>
        <button type="button" :disabled="busy" @click="back">返回</button>
      </header>
      <p v-if="error" class="cheat-error" role="alert">{{ error }}</p>
      <form v-if="editing !== null" @submit.prevent="save">
        <h2 ref="editorHeading" tabindex="-1">{{ entries[editing] ? '编辑金手指' : '添加金手指' }}</h2>
        <label>名称（选填）<input v-model="name" maxlength="80" :disabled="busy" /></label>
        <label>代码<textarea v-model="code" maxlength="4096" rows="4" spellcheck="false" autocapitalize="characters" autocomplete="off" :disabled="busy" aria-describedby="cheat-format" /></label>
        <p id="cheat-format">每行一条。{{ cheatFormatHint(system) }}</p>
        <div class="cheat-actions">
          <button type="button" :disabled="busy" @click="finishEdit()">取消</button>
          <button type="submit" :disabled="busy">保存</button>
        </div>
      </form>
      <template v-else>
        <div v-if="presets.length" class="cheat-presets">
          <section v-for="preset in presets" :key="preset.id" class="cheat-preset" :aria-labelledby="`cheat-preset-${preset.id}`">
            <h2 :id="`cheat-preset-${preset.id}`">{{ preset.label }}</h2>
            <div class="cheat-actions">
              <button v-for="choice in preset.choices" :key="choice.id" type="button"
                :aria-pressed="(cheats.selections[preset.id] ?? '') === choice.id" :disabled="busy"
                @click="selectPreset(preset.id, choice.id)">{{ choice.label }}</button>
            </div>
            <p v-if="preset.hint">{{ preset.hint }}</p>
          </section>
        </div>
        <ul v-if="entries.length">
          <li v-for="(entry, index) in entries" :key="index">
            <div class="cheat-label">
              <strong v-if="entry.name">{{ entry.name }}</strong>
              <code>{{ entry.code }}</code>
            </div>
            <div class="cheat-actions">
              <button type="button" :aria-pressed="entry.enabled" :disabled="busy" @click="toggle(index)">{{ entry.enabled ? '已启用' : '已关闭' }}</button>
              <button type="button" :disabled="busy" @click="beginEdit(index)">编辑</button>
              <button type="button" :disabled="busy" @click="remove(index)">删除</button>
            </div>
          </li>
        </ul>
        <p v-else-if="!presets.length">这个游戏还没有金手指。</p>
        <button ref="addButton" type="button" :disabled="busy" @click="beginEdit(entries.length)">{{ presets.length ? '添加自定义代码' : '添加金手指' }}</button>
        <p v-if="hasLibretroCheats(system, rom)" class="cheat-credit">
          预设来源 <a href="https://github.com/libretro/libretro-database/tree/master/cht" target="_blank" rel="noopener noreferrer">Libretro</a>
          · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>
        </p>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.player-cheats { position: fixed; inset: 0; width: min(550px, calc(100% - 28px)); max-height: calc(100dvh - 28px); box-sizing: border-box; margin: auto; padding: clamp(14px, 3vw, 24px); border: 1px solid var(--retro-border); border-radius: 15px; background: var(--retro-panel); color: var(--retro-ink); color-scheme: light; overflow: auto; }
.player-cheats::backdrop { background: #090713b8; }
header, .cheat-actions { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; margin-bottom: 14px; }
.cheat-heading { min-width: 0; }
h1, h2, p { margin: 0; }
h1 { font-size: 22px; }
h2 { font-size: 16px; }
p { color: var(--retro-muted); font-size: 13px; overflow-wrap: anywhere; }
.cheat-error { margin-bottom: 10px; color: var(--retro-danger); }
.cheat-presets, .cheat-preset { display: grid; gap: 8px; }
.cheat-presets { margin-bottom: 14px; }
.cheat-preset { padding: 10px; border: 1px solid var(--retro-rule); border-radius: 8px; }
.cheat-preset .cheat-actions { flex-wrap: wrap; }
.cheat-credit { margin-top: 12px; }
.cheat-credit a { color: inherit; text-underline-offset: 2px; }
form, label { display: grid; gap: 6px; }
form { gap: 10px; }
input, textarea, button { min-height: 40px; padding: 6px 10px; border: 1px solid var(--retro-border); border-radius: 8px; background: var(--retro-paper); color: inherit; font: inherit; }
textarea, code { font-family: ui-monospace, monospace; }
button { cursor: pointer; white-space: nowrap; }
button:disabled { opacity: .55; cursor: default; }
button[aria-pressed="true"] { border-color: var(--retro-red); background: var(--retro-hover); }
button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--retro-red); outline-offset: 2px; }
ul { display: grid; gap: 6px; margin: 0 0 12px; padding: 0; list-style: none; }
li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding: 8px; border: 1px solid var(--retro-rule); border-radius: 8px; }
.cheat-label { min-width: 0; overflow-wrap: anywhere; }
code { display: block; font-size: 12px; white-space: pre-wrap; }
.player-cheats > p:last-of-type { margin-bottom: 12px; }
</style>
