import assert from 'node:assert/strict'
import test from 'node:test'
import { alignCharacters, scorePage, summarizeQuality } from './ocr-quality.mjs'

test('DI-SC-16 separate scorer counts substitutions/deletions/insertions and deterministic alignment', () => {
  const a = alignCharacters([...'abcdef'], [...'abXdeYf'])
  assert.equal(a.distance, 2); assert.deepEqual([...a.map], [0, 1, 2, 3, 4, 6])
  const b = alignCharacters([...'abc'], [...'ac'])
  assert.equal(b.distance, 1); assert.deepEqual([...b.map], [0, -1, 1])
})
const gold = { id: 'sample', group: 'clear_en', language: 'en', width: 1000, height: 1000, gold: 'one two one',
  boxes: [{ id: 'second-one', char_start: 8, char_end: 11, text: 'one', bbox: [.1, .6, .3, .7] }] }
const words = [{ text: 'one', char_start: 0, char_end: 3, bbox: [.1, .1, .3, .2] },
  { text: 'two', char_start: 4, char_end: 7, bbox: [.4, .1, .6, .2] }, { text: 'one', char_start: 8, char_end: 11, bbox: [.1, .6, .3, .7] }]
const result = { status: 'needs_review', quality: 'normal', body: 'one two one', pages: [{ page: 1, width: 1000, height: 1000, char_start: 0, char_end: 11, words }] }
test('DI-SC-17 repeated words use global character position, not best geometry or first text match', () => {
  const score = scorePage(gold, result)
  assert.equal(score.boxes[0].iou, 1); assert.equal(score.boxes[0].words, 1)
  const wrong = scorePage(gold, { ...result, pages: [{ ...result.pages[0], words: words.map(w => ({ ...w, bbox: [.8, .8, .9, .9] })) }] })
  assert.equal(wrong.boxes[0].matched, false)
})
test('DI-SC-17 split words union boxes without using gold geometry during matching', () => {
  const g = { ...gold, gold: '课程材料', boxes: [{ id: 'phrase', char_start: 0, char_end: 4, text: '课程材料', bbox: [.1, .1, .5, .2] }] }
  const r = { ...result, body: '课程 材料', pages: [{ ...result.pages[0], char_end: 5, words: [
    { text: '课程', char_start: 0, char_end: 2, bbox: [.1, .1, .3, .2] }, { text: '材料', char_start: 3, char_end: 5, bbox: [.3, .1, .5, .2] }] }] }
  const score = scorePage(g, r)
  assert.equal(score.errors, 1); assert.equal(score.boxes[0].iou, 1); assert.equal(score.boxes[0].words, 2)
  assert.throws(() => scorePage(g, { ...r, pages: [{ ...r.pages[0], width: 999 }] }))
})
test('DI-SC-16/17 missing pages, empty/duplicated denominators and omitted boxes cannot pass', () => {
  assert.throws(() => scorePage(gold, { ...result, pages: [] }))
  assert.throws(() => summarizeQuality([], []))
  const rows = Array.from({ length: 50 }, (_, i) => ({ id: String(i), group: i < 20 ? 'clear_zh' : i < 40 ? 'clear_en' : 'rotated',
    errors: 0, denominator: 100, page_correct: true, boxes: [0, 1].map(n => ({ id: i + '-' + n, matched: true })) }))
  const negatives = Array.from({ length: 10 }, () => ({ quality: 'low_quality' }))
  assert.ok(summarizeQuality(rows, negatives).passed)
  rows[0].errors = 201; assert.equal(summarizeQuality(rows, negatives).passed, false)
  rows[0].errors = 0; rows[0].boxes[0].id = rows[1].boxes[0].id
  assert.throws(() => summarizeQuality(rows, negatives))
})
