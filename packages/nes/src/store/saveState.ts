/**
 * 存档点持久化:把引擎状态快照存入 IndexedDB,按 (romKey, slot) 索引。
 *
 * 快速存档使用固定槽，普通存档使用独立槽。
 */
import { openPlatformLibrary, requestResult, transactionDone } from '../../../shared/platformLibrary'
import type { SaveState } from '../emulator/runner'
import { newSaveSlot } from '../../../shared/saveSlots'
export { saveKindOf } from '../../../shared/saveSlots'
export type { SaveKind } from '../../../shared/saveSlots'
import type { SaveKind } from '../../../shared/saveSlots'

export type SaveStateRecord = {
  /** 主键:`${romKey}:${slot}`。 */
  key: string
  romKey: string
  slot: string
  /** 存档类型;旧记录无此字段时由 saveKindOf 按 slot 回退推断。 */
  kind?: SaveKind
  /** 存档时的 ROM 显示名,供存档列表按游戏分组/过滤展示。 */
  name: string
  /** 用户可编辑的存档名;旧记录无此字段时展示层回退到 name。 */
  label?: string
  state: SaveState
  preview?: Blob
  /** Missing on existing WASM saves. Native builds keep their own state identity. */
  coreBuild?: string
  savedAt: number
}

/** 快速存档固定占用的槽名(覆盖式单槽)。 */
export const QUICK_SLOT = 'quick'

const STORE_NAME = 'saver'

function recordKey(romKey: string, slot: string): string {
  return `${romKey}:${slot}`
}

export async function putSaveState(
  romKey: string,
  slot: string,
  name: string,
  state: SaveState,
  label?: string,
  kind: SaveKind = 'quick',
  coreBuild?: string,
  preview?: Blob,
): Promise<void> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(tx)
  const record: SaveStateRecord = {
    key: recordKey(romKey, slot),
    romKey,
    slot,
    kind,
    coreBuild,
    name,
    label,
    state,
    preview,
    savedAt: Date.now(),
  }
  await requestResult(tx.objectStore(STORE_NAME).put(record))
  await done
}

/** 新建一条多存档列表用的存档(自动分配唯一 slot),返回新记录。 */
export async function createSaveState(
  romKey: string,
  name: string,
  label: string,
  state: SaveState,
  coreBuild?: string,
  preview?: Blob,
): Promise<SaveStateRecord> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(tx)
  const slot = newSaveSlot()
  const record: SaveStateRecord = {
    key: recordKey(romKey, slot),
    romKey,
    slot,
    kind: 'normal',
    coreBuild,
    name,
    label,
    state,
    preview,
    savedAt: Date.now(),
  }
  await requestResult(tx.objectStore(STORE_NAME).put(record))
  await done
  return record
}

/** 修改某条存档的显示名(label)。 */
export async function renameSaveState(key: string, label: string): Promise<void> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(tx)
  const store = tx.objectStore(STORE_NAME)
  const record = await requestResult<SaveStateRecord | undefined>(store.get(key))
  if (record) {
    record.label = label
    await requestResult(store.put(record))
  }
  await done
}

/** 按主键删除一条存档。 */
export async function deleteSaveStateByKey(key: string): Promise<void> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(tx)
  await requestResult(tx.objectStore(STORE_NAME).delete(key))
  await done
}

export async function getSaveState(romKey: string, slot: string): Promise<SaveStateRecord | null> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readonly')
  const done = transactionDone(tx)
  const record = await requestResult<SaveStateRecord | undefined>(
    tx.objectStore(STORE_NAME).get(recordKey(romKey, slot)),
  )
  await done
  return record ?? null
}

/** 列出某卡带的全部存档点(按存档时间倒序)。 */
export async function listSaveStates(romKey: string): Promise<SaveStateRecord[]> {
  const db = await openPlatformLibrary('nes')
  const tx = db.transaction(STORE_NAME, 'readonly')
  const done = transactionDone(tx)
  const range = IDBKeyRange.bound(`${romKey}:`, `${romKey}:\uffff`)
  const all = await requestResult<SaveStateRecord[]>(tx.objectStore(STORE_NAME).getAll(range))
  await done
  return all.filter((r) => r.romKey === romKey).sort((a, b) => b.savedAt - a.savedAt)
}
