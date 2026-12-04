// DI-SC-16/17: independent scorer; never imported by the recognizer.
import assert from 'node:assert/strict'
import { boxIoU, microCER, normalizeText, thresholds } from './ocr-corpus.mjs'

function normalizedMap(text) {
  assert.equal(text.normalize('NFC'), text, 'Offsets require the frozen NFC coordinate text')
  const chars = [...text], values = [], origins = []
  let space
  for (let i = 0; i < chars.length; i++) {
    if (/\p{White_Space}/u.test(chars[i])) { if (values.length && space === undefined) space = i; continue }
    if (space !== undefined) { values.push(' '); origins.push(space); space = undefined }
    values.push(chars[i]); origins.push(i)
  }
  assert.equal(values.join(''), normalizeText(text))
  return { values, origins }
}

// Global Levenshtein alignment. Ties prefer diagonal, deletion, insertion.
// Geometry and gold bbox coordinates never influence alignment or word choice.
export function alignCharacters(reference, actual) {
  const n = reference.length, m = actual.length
  assert.ok((n + 1) * (m + 1) <= 16_000_000, 'Evaluation page exceeds bounded alignment matrix')
  const directions = new Uint8Array((n + 1) * (m + 1))
  let previous = Uint32Array.from({ length: m + 1 }, (_, j) => j)
  for (let i = 1; i <= n; i++) {
    const row = new Uint32Array(m + 1); row[0] = i; directions[i * (m + 1)] = 1
    for (let j = 1; j <= m; j++) {
      const diagonal = previous[j - 1] + (reference[i - 1] === actual[j - 1] ? 0 : 1)
      const deletion = previous[j] + 1, insertion = row[j - 1] + 1
      row[j] = Math.min(diagonal, deletion, insertion)
      directions[i * (m + 1) + j] = row[j] === diagonal ? 0 : row[j] === deletion ? 1 : 2
    }
    previous = row
  }
  const map = new Int32Array(n).fill(-1)
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (i === 0) { j--; continue }
    if (j === 0) { i--; continue }
    const direction = directions[i * (m + 1) + j]
    if (direction === 0) { map[--i] = --j }
    else if (direction === 1) i--
    else j--
  }
  return { map, distance: previous[m] }
}

export function scorePage(gold, result, pageIndex = 0) {
  assert.ok(result && result.status === 'needs_review' && Array.isArray(result.pages))
  const page = result.pages[pageIndex]
  assert.ok(page, 'Every input page needs an actual OCR result')
  assert.equal(page.page, pageIndex + 1)
  assert.equal(page.width, gold.width, 'Original encoded raster width must be retained')
  assert.equal(page.height, gold.height, 'Original encoded raster height must be retained')
  const body = [...result.body].slice(page.char_start, page.char_end).join('')
  const expected = normalizedMap(gold.gold), actual = normalizedMap(body)
  const alignment = alignCharacters(expected.values, actual.values)
  const metrics = microCER([{ gold: gold.gold, actual: body }])
  assert.equal(alignment.distance, metrics.errors)
  const boxes = gold.boxes.map(box => {
    assert.equal([...gold.gold].slice(box.char_start, box.char_end).join(''), box.text)
    const positions = []
    for (let i = 0; i < expected.origins.length; i++) {
      if (expected.origins[i] >= box.char_start && expected.origins[i] < box.char_end && alignment.map[i] >= 0) positions.push(actual.origins[alignment.map[i]])
    }
    if (!positions.length) return { id: box.id, iou: 0, matched: false, reason: 'no_aligned_characters' }
    const start = Math.min(...positions) + page.char_start, end = Math.max(...positions) + page.char_start + 1
    const words = page.words.filter(w => w.char_start < end && w.char_end > start)
    if (!words.length) return { id: box.id, iou: 0, matched: false, reason: 'no_word_box' }
    const predicted = [Math.min(...words.map(w => w.bbox[0])), Math.min(...words.map(w => w.bbox[1])),
      Math.max(...words.map(w => w.bbox[2])), Math.max(...words.map(w => w.bbox[3]))]
    const iou = boxIoU(predicted, box.bbox)
    return { id: box.id, predicted, expected: box.bbox, iou, matched: iou >= thresholds.bbox_iou, words: words.length }
  })
  return { id: gold.id, group: gold.group, language: gold.language, page: pageIndex + 1,
    ...metrics, boxes, page_correct: true, quality: result.quality }
}

export function summarizeQuality(rows, negatives) {
  assert.equal(rows.length, 50)
  assert.equal(new Set(rows.map(r => r.id)).size, 50)
  const group = name => {
    const selected = rows.filter(r => name === 'clear' ? r.group === 'clear_zh' || r.group === 'clear_en' : r.group === name)
    const errors = selected.reduce((n, r) => n + r.errors, 0), denominator = selected.reduce((n, r) => n + r.denominator, 0)
    assert.ok(denominator > 0)
    return { pages: selected.length, errors, denominator, cer: errors / denominator }
  }
  const clear = group('clear'), rotated = group('rotated'), clear_zh = group('clear_zh'), clear_en = group('clear_en')
  assert.equal(clear.pages, 40); assert.equal(clear_zh.pages, 20); assert.equal(clear_en.pages, 20); assert.equal(rotated.pages, 10)
  const boxes = rows.flatMap(r => r.boxes)
  assert.equal(boxes.length, 100); assert.equal(new Set(boxes.map(b => b.id)).size, 100)
  assert.equal(negatives.length, 10)
  const bbox_matches = boxes.filter(b => b.matched).length, negative_attention = negatives.filter(n => n.reason || n.quality === 'low_quality').length
  const page_accuracy = rows.filter(r => r.page_correct).length / rows.length
  return { clear, clear_zh, clear_en, rotated, bbox: { matched: bbox_matches, total: 100, rate: bbox_matches / 100 },
    page_accuracy, negative_attention, thresholds, passed: clear.cer <= thresholds.clear_micro_cer && rotated.cer <= thresholds.rotated_micro_cer &&
      bbox_matches / 100 >= thresholds.bbox_match_rate && page_accuracy === thresholds.page_accuracy && negative_attention >= thresholds.negative_review_minimum }
}
