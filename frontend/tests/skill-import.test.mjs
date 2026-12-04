import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import { importSkills, validateSkillImport } from '../src/learning/skill-import.ts'

const parse = (name, content) => importSkills(new File([content], name))
test('Markdown frontmatter, text and JSON forms retain instructions and start unequipped', async () => {
  const [md] = await parse('SKILL.md', '---\nname: fraction-tutor\ndescription: 帮助学习分数\n---\n# 分数\n先询问学生的思路。')
  assert.equal(md.name, 'fraction-tutor')
  assert.equal(md.enabled, false)
  assert.match(md.value, /帮助学习分数/)
  assert.match(md.value, /先询问/)
  assert.equal((await parse('讲解.txt', '逐步回答'))[0].name, '讲解')
  for (const value of [{ name: 'A', instructions: '内容' }, [{ name: 'A', content: '内容' }], { skills: [{ name: 'A', value: '内容', enabled: true }] }]) {
    assert.deepEqual(await parse('a.json', JSON.stringify(value)), [{ name: 'A', value: '内容', enabled: false }])
  }
})
test('ZIP imports skill descriptions without executing scripts; rejects bounds and malformed input', async () => {
  const zip = zipSync({ 'tutor/SKILL.md': strToU8('---\nname: tutor\n---\n请循序讲解。'), 'tutor/scripts/run.py': strToU8('raise RuntimeError()') })
  assert.equal((await parse('skills.zip', zip))[0].name, 'tutor')
  await assert.rejects(parse('bad.zip', 'not a zip'))
  await assert.rejects(parse('large.zip', zipSync({ 'SKILL.md': strToU8('x'.repeat(100000)) })))
  await assert.rejects(parse('unsafe.zip', zipSync({ '../SKILL.md': strToU8('内容') })))
  await assert.rejects(parse('bad.json', '{'))
  await assert.rejects(parse('bad.md', '---\nname: a\nname: b\n---\n内容'))
  await assert.rejects(parse('long.txt', 'x'.repeat(12001)))
  await assert.rejects(parse('invalid.txt', new Uint8Array([255,255])))
})
test('duplicates and capacity reject the entire import without changing existing skills', () => {
  const old = [{ name: 'A', value: 'original', enabled: true }]
  const snapshot = JSON.stringify(old)
  assert.throws(() => validateSkillImport(old, [{ name: 'B', value: 'valid', enabled: false }, { name: 'A', value: 'conflict', enabled: false }]))
  assert.equal(JSON.stringify(old), snapshot)
  assert.throws(() => validateSkillImport(Array.from({ length:16 },(_,n)=>({ name:String(n),value:'text',enabled:false })),[{name:'extra',value:'text',enabled:false}]))
})
