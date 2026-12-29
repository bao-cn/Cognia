const fs = require('node:fs/promises')
const path = require('node:path')

// Keep every format and architecture produced together. Only remove unpacked
// directories registered by afterPack in this process, never arbitrary folders.
const unpacked = new Set()
const installer = /^Cognia-\d+\.\d+\.\d+(?:[-+][\w.+-]+)?-(?:linux|mac|win)-[\w-]+\.(?:AppImage|deb|rpm|dmg|zip|exe)$/

module.exports = async function retainRelease({ outDir, artifactPaths }) {
  const root = path.resolve(__dirname, '../release')
  if (path.resolve(outDir) !== root || (await fs.lstat(root)).isSymbolicLink()) return
  const keep = new Set(artifactPaths.map(file => path.resolve(file)))
  const built = [...keep].filter(file => path.dirname(file) === root && installer.test(path.basename(file)))
  if (!built.length) return // --dir has no installer
  for (const file of built) {
    const stat = await fs.lstat(file)
    if (!stat.isFile() || !stat.size) return
  }
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name)
    if (keep.has(file)) continue
    if (entry.isDirectory() && unpacked.has(file)) {
      await fs.rm(file, { recursive: true, force: true, maxRetries: 3 })
    } else if (entry.isFile() && installer.test(entry.name.replace(/\.blockmap$/, ''))) {
      await fs.unlink(file)
    }
  }
  unpacked.clear()
}
module.exports.unpacked = unpacked
