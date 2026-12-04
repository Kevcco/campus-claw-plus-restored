import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { lstat, readFile, readlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { sha256 } from './service-batches.mjs'

const gitIn = cwd => args => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
function inputNames(git) {
  const listed = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean)
  return [...new Set(listed)].sort()
}

function sourceState(git, inputs) {
  return {
    commit: git(['rev-parse', 'HEAD']).trim(),
    dirty: git(['status', '--porcelain']).trim() !== '',
    fingerprint: sha256(JSON.stringify(inputs)),
  }
}

export function runtimeSource(cwd = process.cwd()) {
  const git = gitIn(cwd)
  const inputs = inputNames(git).map(name => {
    const path = resolve(cwd, name)
    try {
      const stat = lstatSync(path)
      if (stat.isSymbolicLink()) return [name, 'symlink', readlinkSync(path)]
      if (!stat.isFile()) throw new Error('Runtime input is not a file: ' + name)
      return [name, 'file', sha256(readFileSync(path))]
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return [name, 'deleted']
    }
  })
  return sourceState(git, inputs)
}

export async function runtimeSourceParallel(cwd = process.cwd()) {
  const git = gitIn(cwd), names = inputNames(git), inputs = []
  // Preserve the canonical ordering and digest. Bound open files and wait for
  // the group to finish before propagating an unreadable input.
  for (let first = 0; first < names.length; first += 8) {
    const group = await Promise.allSettled(names.slice(first, first + 8).map(async name => {
      const path = resolve(cwd, name)
      try {
        const stat = await lstat(path)
        if (stat.isSymbolicLink()) return [name, 'symlink', await readlink(path)]
        if (!stat.isFile()) throw new Error('Runtime input is not a file: ' + name)
        return [name, 'file', sha256(await readFile(path))]
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        return [name, 'deleted']
      }
    }))
    for (const result of group) {
      if (result.status === 'rejected') throw result.reason
      inputs.push(result.value)
    }
  }
  return sourceState(git, inputs)
}
