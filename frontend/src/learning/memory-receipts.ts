import type { LearningNote } from './workspace.ts'

export function notesForTurn(notes: LearningNote[], conversation: string, turn: string) {
  const source = `对话 · ${conversation} / 消息 ${turn}`
  return notes.filter(note => note.source === source)
}

// A superseded request must not publish even if its transport ignores cancellation.
export async function readMemoryReceipts(
  read: (signal: AbortSignal) => Promise<LearningNote[]>,
  signal: AbortSignal,
  receive: (notes: LearningNote[], failed: boolean) => void,
) {
  try {
    const notes = await read(signal)
    if (!signal.aborted) receive(notes, false)
  } catch {
    if (!signal.aborted) receive([], true)
  }
}
