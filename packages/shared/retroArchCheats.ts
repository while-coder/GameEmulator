interface CheatModule {
  stringToNewUTF8(code: string): number
  _free(pointer: number): void
  _cmd_cheat_realloc(size: number): void
  _cmd_cheat_set_code(index: number, code: number): void
  _cmd_cheat_apply_cheats(): void
}

// The bundled RetroArch 1.22.2 cores expose these commands to Emscripten.
export function setRetroArchCheats(module: CheatModule, codes: readonly string[]) {
  const pointers: number[] = []
  try {
    for (const code of codes) {
      const pointer = module.stringToNewUTF8(code)
      if (!pointer) throw new Error('无法为金手指分配内存')
      pointers.push(pointer)
    }
    // Clear retained slots first. An empty list needs one disabled slot to reset the core.
    module._cmd_cheat_realloc(0)
    module._cmd_cheat_realloc(Math.max(1, pointers.length))
    for (const [index, pointer] of pointers.entries()) module._cmd_cheat_set_code(index, pointer)
    module._cmd_cheat_apply_cheats()
    if (!pointers.length) module._cmd_cheat_realloc(0)
  } finally {
    for (const pointer of pointers) module._free(pointer)
  }
}
