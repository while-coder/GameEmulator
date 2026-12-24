export type UpdateProgress = { downloaded: number; total: number | null }

export type AppUpdate = {
  version?: string
  notes?: string
  size?: number
  close?: () => Promise<void>
} & (
  | { kind: 'external'; instructions: string }
  | { kind: 'browser'; reload: () => void }
  | {
      kind: 'package'
      download: (report: (progress: UpdateProgress) => void) => Promise<() => Promise<void>>
      restart?: () => Promise<void>
    }
)

export type UpdateService = {
  check: () => Promise<AppUpdate | string | null>
  permission?: {
    granted: () => Promise<boolean>
    request: () => Promise<void>
  }
}
