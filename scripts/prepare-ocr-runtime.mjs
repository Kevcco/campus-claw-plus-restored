import assert from 'node:assert/strict'
import {prepareRuntimeContext} from './ocr-runtime-context.mjs'
assert.ok(process.argv.length===2 || (process.argv.length===3 && process.argv[2]==='--check'))
console.log(JSON.stringify(prepareRuntimeContext({checkOnly:process.argv[2]==='--check'})))
