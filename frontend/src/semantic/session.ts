import { createAuthClient } from '../auth/client.ts'
import { sessionOCRClient } from '../ocr/session.ts'
import { createSemanticClient } from './client.ts'
import { createLearningClient } from '../learning/client.ts'

// Explicit C2 assembly. The default App stays on createOCRSession until the
// endpoint/config/schema/service activation is switched atomically.
export function createSemanticSession(fetcher?: typeof fetch, changed?: () => void) {
  const auth = createAuthClient(fetcher, changed, (request, role, downloadOriginal) => ({
    ocr: sessionOCRClient(request, role, downloadOriginal),
    semantic: createSemanticClient(request, role),
    learning: createLearningClient(request, role),
  }))
  if (!auth.extension) throw new Error('Semantic session assembly failed')
  return { ...auth, extension: auth.extension.ocr, semantic: auth.extension.semantic, learning: auth.extension.learning }
}
