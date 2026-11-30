export type UpdateNotice = {
  message: string
  action?: {
    label: string
    pendingLabel: string
    run: () => Promise<UpdateNotice>
  }
}
