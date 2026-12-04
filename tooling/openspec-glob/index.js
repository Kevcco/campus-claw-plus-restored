import { globSync } from 'glob'

// Private adapter for the two fast-glob.sync calls in pinned OpenSpec 1.13.0.
// File and symlink containment remain enforced by OpenSpec before and after matching.
export default {
  sync(pattern, { cwd, onlyFiles, followSymbolicLinks, deep, absolute }) {
    return globSync(pattern, { cwd, nodir: onlyFiles, follow: followSymbolicLinks, absolute, maxDepth: deep })
  },
}
