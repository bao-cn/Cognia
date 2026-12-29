// Native release builders extract an unmodified TDF distribution, including
// its Python, pyuno, import/export filters, licenses and notices.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')

const version = '26.8.3'
// Pinned from each official artifact's .mirrorlist SHA-256 entry.
const digests = {
  'linux-x64': 'e7cd3538e85818ff9dd9bb65386769fde927011242aace5a144989f4000dcabf',
  'linux-arm64': '378a0766e4a815a5a96fb7473f346d072e23e3cc28606bdc8cd6f834cfaa14db',
  'win32-x64': '0e6918c273eabbdbbd800ee0dacbbf130a14c13c2e4cec861b06dd59e015bf94',
  'win32-arm64': '8ee2ef81ca4103d3eeb06ca9f4ef0b5cbb83357d21d14a449f767bfb29183158',
  'darwin-x64': 'b9d0061af6f447c2aa3a866a11a77d66e56fe1b7cbd7020442ade7a92a3a6f6b',
  'darwin-arm64': '66524a2350123ab7dfd48c76be86f3e8e371fb2e2acb606cd0e734e9aa455454',
}

const root = path.resolve(__dirname, '..', '.office-runtime')
const run = (file, args, opts = {}) => execFileSync(file, args, { stdio: 'inherit', ...opts })
const copy = (src, dest) => fs.cpSync(src, dest, { recursive: true, verbatimSymlinks: true })
async function verify(file, expected) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== expected) throw new Error('LibreOffice archive checksum mismatch: ' + file)
}

function unpack(platform, archive, stage) {
  const extracted = path.join(stage, 'extracted')
  fs.mkdirSync(extracted)
  if (platform === 'linux') {
    run('tar', ['-xzf', archive, '-C', extracted, '--strip-components=2'])
    const debs = fs.readdirSync(extracted).filter(file => file.endsWith('.deb'))
    for (const file of debs) run('dpkg-deb', ['-x', path.join(extracted, file), stage])
    return path.join(stage, 'opt', 'libreoffice26.8')
  }
  if (platform === 'win32') {
    run('msiexec.exe', ['/a', archive, '/qn', 'TARGETDIR=' + extracted])
    const folders = [extracted, ...fs.readdirSync(extracted).map(file => path.join(extracted, file))]
    const office = folders.find(folder => fs.existsSync(path.join(folder, 'program', 'soffice.exe')))
    if (!office) throw new Error('LibreOffice MSI extraction failed')
    if (office === extracted) fs.rmSync(path.join(extracted, path.basename(archive)), { force: true })
    return office
  }
  const mount = path.join(stage, 'mount')
  run('hdiutil', ['attach', archive, '-nobrowse', '-readonly', '-mountpoint', mount])
  try {
    run('ditto', [path.join(mount, 'LibreOffice.app'), path.join(extracted, 'LibreOffice.app')])
  } finally { run('hdiutil', ['detach', mount]) }
  return extracted
}

async function prepare(platform, arch) {
  const key = platform + '-' + arch
  if (platform !== process.platform || !digests[key]) throw new Error('Unsupported LibreOffice build host/target: ' + key)
  const target = path.join(root, key)
  const cpu = arch === 'x64' ? 'x86-64' : 'aarch64'
  const [dir, name, ext] = { linux: ['deb', 'Linux', '_deb.tar.gz'], darwin: ['mac', 'MacOS', '.dmg'],
    win32: ['win', 'Win', '.msi'] }[platform]
  const filename = 'LibreOffice_' + version + '_' + name + '_' + cpu + ext
  const relative = dir + '/' + cpu.replace('-', '_') + '/' + filename
  const archive = path.join(root, filename)
  fs.mkdirSync(root, { recursive: true })
  const stage = fs.mkdtempSync(path.join(root, 'stage-'))
  try {
    if (!fs.existsSync(archive)) {
      const download = path.join(stage, filename)
      const source = process.env.COGNIA_OFFICE_ARCHIVE
      if (source) fs.copyFileSync(source, download)
      else {
        const curl = platform === 'win32' ? 'curl.exe' : 'curl'
        const options = ['-fL', '--proto', '=https', '--proto-redir', '=https', '--retry', '2', '-o', download]
        try {
          run(curl, [...options, 'https://download.documentfoundation.org/libreoffice/stable/' + version + '/' + relative])
        } catch {
          run(curl, [...options, 'https://downloadarchive.documentfoundation.org/libreoffice/old/' + version + '.1/' + relative])
        }
      }
      await verify(download, digests[key])
      fs.renameSync(download, archive)
    } else await verify(archive, digests[key])
    const office = unpack(platform, archive, stage)
    const program = platform === 'darwin' ? path.join(office, 'LibreOffice.app/Contents/MacOS') : path.join(office, 'program')
    for (const file of ['python', 'soffice']) {
      const exe = path.join(program, file + (platform === 'win32' ? '.exe' : ''))
      fs.accessSync(exe, fs.constants.X_OK)
    }
    fs.rmSync(target, { recursive: true, force: true })
    fs.renameSync(office, target)
    return target
  } finally { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 3 }) }
}

module.exports = async function afterPack(context) {
  const platform = context.electronPlatformName
  // electron-builder Arch.x64 and Arch.arm64
  const arch = { 1: 'x64', 3: 'arm64' }[context.arch]
  const office = await prepare(platform, arch)
  const resources = platform === 'darwin'
    ? path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app/Contents/Resources')
    : path.join(context.appOutDir, 'resources')
  copy(office, path.join(resources, 'office-runtime'))
  const program = platform === 'darwin' ? 'LibreOffice.app/Contents/MacOS' : 'program'
  const python = path.join(resources, 'office-runtime', program, platform === 'win32' ? 'python.exe' : 'python')
  // Fail the package if its relocated interpreter cannot load UNO.
  if (arch === process.arch) run(python, ['-s', '-B', '-c',
    'import sys, uno, unohelper; assert sys.version_info.major == 3 and uno.getComponentContext() is not None'])
  require('./retain-release.cjs').unpacked.add(path.resolve(context.appOutDir))
  if (process.env.COGNIA_TEST_BUNDLED_OFFICE === '1') {
    run(process.execPath, ['tests/office.test.mjs'], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, COGNIA_TEST_OFFICE_SCRIPT: path.resolve(resources, 'office.py') },
    })
  }
}

if (require.main === module) prepare(process.platform, process.arch).then(console.log).catch(error => {
  console.error(error)
  process.exitCode = 1
})
