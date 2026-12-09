import {readBeforeImageSecurity} from './image-security-20261209.mjs'
// Historical test input only. Execution entry points keep reading the live application.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const inputs = JSON.parse(readFileSync('reports/changes/10/C/local-public-audit-20261122/before/inputs.json'))
inputs['backend/internal/migrations/structure.go'] = {
  snapshot: 'reports/changes/10/C/local-public-audit-gate/before/structure.go.txt',
  before_sha256: '0465343f2948a59b05179b2bd540ad048b661107779b123bdbfcfa287e2dcc90',
  after_sha256: 'c65f725212d75fd466dbbdcb8b71029b8d0d1235fea48b657f695892a1c5b66d',
}
inputs['backend/internal/migrations/assignments.go'] = {
  snapshot: 'reports/changes/10/C/local-public-audit-gate/before/assignments.go.txt',
  before_sha256: '21adecf396a5b0fdf84c6e74215ccb8ee7ac67e58afcd651e4f723ef61b5eb77',
  after_sha256: '59154fdc47a2bf0991da2fa2dabe348187ef4d638f32a1d86f27c2d86f0faed2',
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const classroomCurrentCandidates = JSON.parse(readFileSync('reports/changes/classroom-subjects-20261208/historical-current-bindings.json')).inputs
export function readBeforeClassroomUpdates(path, read = readFileSync) {
  const current = readBeforeImageSecurity(path, read)
  const entry = classroomCurrentCandidates[path]
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, entry.current_error + path)
  const previous = read(entry.snapshot)
  assert.equal(digest(previous), entry.previous_sha256, 'Changed pre-classroom-updates snapshot: ' + path)
  if (path === 'package.json') {
    // The dependency update is the only permitted change to the frozen manifest.
    assert.equal(digest(current), '675119b4f5c2dea1eeb98ea1d862c9bd3a37ce7258997c7b99d8a57cded0a1df', 'Changed classroom candidate: ' + path)
    const expected = previous.toString('utf8').replace('"cross-spawn": "7.1.0"', '"cross-spawn": "7.1.1"')
    assert.equal(current.toString('utf8'), expected, 'Changed pre-maintenance manifest: ' + path)
  }
  return previous
}
const practiceCandidates = JSON.parse(readFileSync('reports/changes/knowledge-point-practice-20261206/historical-current-bindings.json')).inputs
export function readBeforeKnowledgePointPractice(path, read = readFileSync) {
  const current = readBeforeClassroomUpdates(path, read)
  const entry = practiceCandidates[path]
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, entry.current_error + path)
  const previous = read(entry.snapshot)
  assert.equal(digest(previous), entry.previous_sha256, entry.snapshot_error + path)
  return previous
}
const insightsCandidates = JSON.parse(readFileSync('reports/changes/learning-insights-20261204/historical-current-bindings.json')).inputs
export function readBeforeLearningInsights(path, read = readFileSync) {
  const current = readBeforeKnowledgePointPractice(path, read)
  const entry = insightsCandidates[path]
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, (entry.current_error ?? 'Changed learning insights candidate: ')+path)
  const previous = read(entry.snapshot)
  assert.equal(digest(previous), entry.previous_sha256, (entry.snapshot_error ?? 'Changed pre-learning-insights snapshot: ')+path)
  return previous
}
const materialSelectionCandidates = JSON.parse(readFileSync('reports/changes/assistant-material-selection-review-20261204/historical-current-bindings.json')).inputs
export function readBeforeMaterialSelection(path, read = readFileSync) {
  const current = readBeforeLearningInsights(path, read), entry = materialSelectionCandidates[path]
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, 'Changed classroom candidate: '+path)
  const before = read(entry.snapshot)
  assert.equal(digest(before), entry.previous_candidate_sha256, 'Changed pre-classroom snapshot: '+path)
  return before
}
const productCopyCandidates = JSON.parse(readFileSync('reports/changes/product-copy-20261203/historical-current-bindings.json')).inputs
export function readBeforeProductCopy(path, read = readFileSync) {
  const entry = productCopyCandidates[path], current = readBeforeMaterialSelection(path, read)
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, entry.current_error + path)
  const before = read(entry.snapshot)
  assert.equal(digest(before), entry.previous_candidate_sha256, entry.snapshot_error + path)
  return before
}
const trialCandidates = JSON.parse(readFileSync('reports/changes/trial-experience-20261203/historical-current-bindings.json')).inputs
export function readBeforeTrialExperience(path, read = readFileSync) {
  const entry = trialCandidates[path], current = readBeforeProductCopy(path, read)
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, entry.current_error + path)
  const before = read(entry.snapshot)
  assert.equal(digest(before), entry.previous_candidate_sha256, entry.snapshot_error + path)
  return before
}
const reliabilityCandidates = JSON.parse(readFileSync('reports/changes/ai-reliability-20261202/historical-current-bindings.json')).inputs
export function readBeforeReliability(path, read = readFileSync) {
  const entry = reliabilityCandidates[path]
  const current = readBeforeTrialExperience(path, read)
  if (!entry) return current
  assert.equal(digest(current), entry.current_sha256, entry.current_error + path)
  const before = read(entry.snapshot)
  assert.equal(digest(before), entry.previous_candidate_sha256, entry.snapshot_error + path)
  return before
}
const personalCandidates = JSON.parse(readFileSync('reports/changes/personal-models-20261201/historical-current-bindings.json')).inputs
export function readBeforePersonalModels(path, read = readFileSync) {
  const previous = p => readBeforeReliability(p, read)
  const entry = personalCandidates[path]
  if (!entry) return previous(path)
  const current = previous(path)
  assert.equal(digest(current), entry.current_sha256, entry.current_error + path)
  const before = read(entry.snapshot)
  assert.equal(digest(before), entry.previous_candidate_sha256, entry.snapshot_error + path)
  return before
}
const laterCandidates = JSON.parse(readFileSync('reports/changes/assignment-boundaries-20261126/historical-current-bindings.json')).inputs
const visualCandidates = JSON.parse(readFileSync('reports/changes/visual-grading-20261127/historical-current-bindings.json')).inputs
const phoneCandidates = JSON.parse(readFileSync('reports/changes/visual-phone-repair-20261128/historical-current-bindings.json')).inputs
const assignmentSnapshots = JSON.parse(readFileSync('reports/changes/assignment-boundaries-20261126/historical-snapshots.json'))
const transcriptionCandidates = JSON.parse(readFileSync('reports/changes/upload-transcription-20261128/historical-current-bindings.json')).inputs
const p0Candidates = JSON.parse(readFileSync('reports/changes/p0-workspace-20261128/historical-current-bindings.json')).inputs
const p1Candidates = JSON.parse(readFileSync('reports/changes/p1-agent-grading-20261129/historical-current-bindings.json')).inputs
const journeyCandidates = JSON.parse(readFileSync('reports/changes/classroom-journeys-20261130/historical-current-bindings.json')).inputs
const uiACandidates = JSON.parse(readFileSync('reports/changes/ui-a-20261201/historical-current-bindings.json')).inputs
const roleCopyCandidates = JSON.parse(readFileSync('reports/changes/rag-quality-20261201/historical-current-bindings.json')).inputs
function checkRoleCopyCandidate(path,current,expected,message) {
  const entry=roleCopyCandidates[path]
  if(entry){assert.equal(entry.previous_candidate_sha256,expected,'Role copy historical candidate binding changed: '+path);assert.equal(digest(current),entry.current_sha256,message+path)}
  else assert.equal(digest(current),expected,message+path)
}
function checkUiACandidate(path,current,expected,message) {
  const entry=uiACandidates[path]
  if(entry){assert.equal(entry.previous_candidate_sha256,expected,'UI A historical candidate binding changed: '+path);checkRoleCopyCandidate(path,current,entry.current_sha256,message)}
  else checkRoleCopyCandidate(path,current,expected,message)
}
function checkJourneyCandidate(path,current,expected,message) {
  const entry=journeyCandidates[path]
  if(entry){assert.equal(entry.previous_candidate_sha256,expected,'Journey historical candidate binding changed: '+path);checkUiACandidate(path,current,entry.current_sha256,message)}
  else checkUiACandidate(path,current,expected,message)
}
function checkP1Candidate(path,current,expected,message) {
  const entry=p1Candidates[path]
  if(entry){assert.equal(entry.previous_candidate_sha256,expected,'P1 historical candidate binding changed: '+path);checkJourneyCandidate(path,current,entry.current_sha256,message)}
  else checkJourneyCandidate(path,current,expected,message)
}
function checkP0Candidate(path,current,expected,message) {
  const entry=p0Candidates[path]
  if(entry){assert.equal(entry.previous_candidate_sha256,expected,'P0 historical candidate binding changed: '+path);checkP1Candidate(path,current,entry.current_sha256,message)}
  else checkP1Candidate(path,current,expected,message)
}
function checkTranscriptionCandidate(path,current,expected,message) {
  const entry=transcriptionCandidates[path]
  if(entry){assert.equal(entry.previous_candidate_sha256,expected,'Transcription historical candidate binding changed: '+path);checkP0Candidate(path,current,entry.current_sha256,message)}
  else checkP0Candidate(path,current,expected,message)
}
function checkCandidate(path, current, expected, message) {
  const later = laterCandidates[path]
  if (later) {
    assert.equal(later.previous_candidate_sha256, expected, 'Historical candidate binding changed: '+path)
    const visual = visualCandidates[path]
    if (visual) {
      assert.equal(visual.previous_candidate_sha256, later.current_sha256, 'Visual historical candidate binding changed: '+path)
      const phone = phoneCandidates[path]
      if (phone) {
        assert.equal(phone.previous_candidate_sha256, visual.current_sha256, 'Phone repair historical candidate binding changed: '+path)
        checkTranscriptionCandidate(path,current,phone.current_sha256,message)
      } else checkTranscriptionCandidate(path,current,visual.current_sha256,message)
    } else checkTranscriptionCandidate(path,current,later.current_sha256,message)
  } else checkTranscriptionCandidate(path,current,expected,message)
}
const assistantInputs = {
  'backend/cmd/server/main.go': ['server', '3595a93c67ef942188f3596ea583cd48b9c6ec0fc5478f66f01b8bfa80d92638', inputs['backend/cmd/server/main.go'].after_sha256],
  'backend/internal/runtimeapp/app.go': ['runtimeapp', '237b57db6f63bc608979769fcaaab8c485ed71dd9ce36cb090613b716bca5641', inputs['backend/internal/runtimeapp/app.go'].after_sha256],
  'backend/cmd/identity-admin/main.go': ['admin', '02f42e261fe83377e0e1e8344dde1649e755e5586b07107118e2efdc67f2fa22', 'd5238098727b9c09116da7b30cbc1dc829d45dc25a500d32b970bf4712990bba'],
}
const classroomSnapshots = JSON.parse(readFileSync('reports/changes/10/B/before-classroom/inputs.json'))
const classroomStore = {
  'backend/internal/mysqlstore/assignments.go': '85489bb535a1056fe7ae055b55f7456bf35c697c7dd194dffef12ac45a75f1df',
  'backend/internal/mysqlstore/store.go': 'dc0dd3f8b53525aa22a706b008bfbb30db0a688425808f927bd2d159de4e1900',
}

export function readPreviousFormalRunner(path, read = readFileSync) {
  if (path === 'scripts/test_semantic_formal.py') {
    // The current response double now models HTTPResponse completion. Preserve
    // the exact frozen test bytes for history and still reject live corruption.
    assert.equal(digest(read(path)), 'ac0d5f3823cd033ace7ea7979ecce32427c50a251aa5e42fa85cc1d8762095a6', 'Changed formal response double: '+path)
    const before = read('reports/changes/rag-quality-20261201/before/test_semantic_formal.py.txt')
    assert.equal(digest(before), 'a0c57336ca9671f9b83ceb43bb412a3a8895b378916c371d5db412c4d78a2ac9', 'Changed frozen formal response double: '+path)
    return before
  }
  const runner = ['verify-semantic-formal.mjs', 'verify_semantic_formal.py', 'semantic_formal_protocol.py']
    .find(name => path === 'scripts/'+name)
  if (runner) return read('reports/changes/04E/semantic-formal-evaluation/v15-runner/'+runner+'.txt')
  return read(path)
}

export function readBeforePublicAudit(path, read = readFileSync) {
  let current = readPreviousFormalRunner(path, p => readBeforePersonalModels(p, read))
  if(roleCopyCandidates[path]?.historical_projection){
    const entry=roleCopyCandidates[path];checkRoleCopyCandidate(path,current,entry.previous_candidate_sha256,'Changed role copy candidate: ')
    const before=read(entry.snapshot);assert.equal(digest(before),entry.previous_candidate_sha256,'Changed pre-role-copy snapshot: '+path);return before
  }
  if(uiACandidates[path]?.historical_projection){
    const entry=uiACandidates[path];checkUiACandidate(path,current,entry.previous_candidate_sha256,'Changed UI A candidate: ')
    const before=read(entry.snapshot);assert.equal(digest(before),entry.previous_candidate_sha256,'Changed pre-UI A snapshot: '+path);return before
  }
  if(journeyCandidates[path]?.historical_projection){
    const entry=journeyCandidates[path];checkJourneyCandidate(path,current,entry.previous_candidate_sha256,'Changed journey candidate: ')
    const before=read(entry.snapshot);assert.equal(digest(before),entry.previous_candidate_sha256,'Changed pre-journey snapshot: '+path);return before
  }
  if(p1Candidates[path]?.snapshot){
    const entry=p1Candidates[path]
    checkP1Candidate(path,current,entry.previous_candidate_sha256,'Changed P1 candidate: ')
    const before=read(entry.snapshot);assert.equal(digest(before),entry.previous_candidate_sha256,'Changed pre-P1 snapshot: '+path)
    return before
  }
  if(path==='backend/internal/integration/fixture/main.go'){
    const entry=transcriptionCandidates[path]
    checkTranscriptionCandidate(path,current,'a2d18479a7af8669e5c446a41702d1e4038e5a437e35fdb32b60c5ac99d1a9d7','Changed transcription candidate: ')
    const before=read(entry.snapshot);assert.equal(digest(before),entry.previous_candidate_sha256,'Changed pre-transcription snapshot: '+path);return before
  }
  if (Object.hasOwn(assignmentSnapshots, path)) {
    const entry = assignmentSnapshots[path]
    checkTranscriptionCandidate(path,current,entry.current_sha256,'Changed assignment candidate: ')
    const snapshot = read(entry.snapshot)
    assert.equal(digest(snapshot), entry.before_sha256, 'Changed pre-assignment snapshot: '+path)
    return snapshot
  }
  if (Object.hasOwn(classroomSnapshots, path)) {
    const {file, current_sha256, prior_sha256} = classroomSnapshots[path]
    checkCandidate(path, current, current_sha256, 'Changed classroom candidate: ')
    const snapshot = read('reports/changes/10/B/before-classroom/'+file)
    assert.equal(digest(snapshot), prior_sha256, 'Changed pre-classroom snapshot: '+path)
    return snapshot
  }
  if (Object.hasOwn(assistantInputs, path)) {
    const [file, currentHash, previousHash] = assistantInputs[path]
    checkCandidate(path, current, currentHash, 'Changed public audit candidate: ')
    current = read('reports/changes/07A/before/'+file+'.go.txt')
    assert.equal(digest(current), previousHash, 'Changed pre-audit snapshot: '+path)
  }
  if (!Object.hasOwn(inputs, path)) return current
  const { snapshot, before_sha256, after_sha256 } = inputs[path]
  const expected = Object.hasOwn(classroomStore, path) ? classroomStore[path] : after_sha256
  if (Object.hasOwn(assistantInputs, path)) assert.equal(digest(current), expected, 'Changed public audit candidate: '+path)
  else checkCandidate(path, current, expected, 'Changed public audit candidate: ')
  const before = read(snapshot)
  assert.equal(digest(before), before_sha256, 'Changed pre-audit snapshot: '+path)
  return before
}
