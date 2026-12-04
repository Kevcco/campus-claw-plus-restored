import { useEffect, useState } from 'react'
import type { LearningClient } from './client'
import type { LearningNote } from './workspace'
import { readMemoryReceipts } from './memory-receipts'

export function useMemoryReceipts(client: LearningClient, conversation: string | undefined, revision: string) {
  const [attempt, retry] = useState(0)
  const [state, setState] = useState<{
    client: LearningClient; conversation: string; revision: string; attempt: number;
    notes: LearningNote[]; failed: boolean;
  }>()
  useEffect(() => {
    if (!conversation || !revision) return
    const controller = new AbortController()
    void readMemoryReceipts(signal => client.workspace.notes(signal), controller.signal,
      (notes, failed) => setState({ client, conversation, revision, attempt, notes, failed }))
    return () => controller.abort()
  }, [client, conversation, revision, attempt])
  const current = state?.client === client && state.conversation === conversation &&
    state.revision === revision && state.attempt === attempt ? state : undefined
  return { notes: current?.notes ?? [], failed: current?.failed ?? false, retry: () => retry(n => n + 1) }
}
