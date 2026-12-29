import { isOutputImage } from '../src/lib/output-image.ts'
import { watch } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'
import { canOpenDocument } from './local-files.ts'
import { scopeAction } from './scope.ts'

// Directory watchers don't identify the writing process. If tools overlap,
// only attribute files explicitly declared by the command to its conversation.
const writers = new Map<string, Set<{ shared: boolean }>>()
export function trackWriter(directory: string) {
  const key = process.platform === 'win32' ? directory.toLowerCase() : directory
  const group = writers.get(key) ?? new Set<{ shared: boolean }>()
  for (const other of group) other.shared = true
  const writer = {
    shared: group.size > 0,
    close() {
      if (group.delete(writer) && !group.size) writers.delete(key)
    },
  }
  group.add(writer)
  writers.set(key, group)
  return writer
}

// Observe the working directory only for this invocation. Explicit targets
// cover nested output directories without scanning the project tree.
export async function commandOutputs(roots: string[], cwd: string, targets: unknown) {
  const files = new Set<string>()
  const before = new Map<string, number>()
  if (Array.isArray(targets)) {
    for (const target of targets.slice(0, 32)) {
      if (typeof target !== 'string') continue
      try {
        const scope = scopeAction(roots, 'file_info', { path: target })
        if (scope.external) continue
        const file = scope.paths[0]!
        files.add(file)
        before.set(file, await lstat(file).then(s => s.ctimeMs, () => -1))
      } catch { /* Invalid output hints never affect command execution. */ }
    }
  }
  const writer = trackWriter(cwd)
  const started = Date.now()
  let watcher: ReturnType<typeof watch> | undefined
  try {
    if (await realpath(cwd) === cwd) {
      watcher = watch(cwd, { persistent: false }, (_, name) => {
        if (name && files.size < 64 && name === path.basename(name) && (canOpenDocument(name) || isOutputImage(name)))
          files.add(path.join(cwd, name))
      })
      watcher.on('error', () => watcher?.close())
    }
  } catch { /* Some mounts do not support directory notifications. */ }
  function close() {
    watcher?.close()
    writer.close()
  }
  return {
    close,
    async collect() {
      await new Promise<void>(resolve => setImmediate(resolve))
      close()
      const changed: string[] = []
      for (const file of files) {
        if (writer.shared && !before.has(file)) continue
        if ((!canOpenDocument(file) && !isOutputImage(file)) || path.relative(cwd, file).split(path.sep).some(part => part.startsWith('.') && part !== '..')) continue
        try {
          if (await realpath(file) !== file) continue
          const info = await lstat(file)
          if (info.isFile() && info.nlink === 1 && info.ctimeMs >= started - 5
              && info.ctimeMs !== before.get(file)) changed.push(file)
        } catch { /* Temporary output removed before the command ended. */ }
      }
      return changed
    },
  }
}
