// Host-only integration check. Generate the unsigned fixture in a private temp directory.
import {spawnSync} from 'node:child_process'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {testZip} from './unsigned.mjs'

const exe = process.platform === 'win32' ? 'hap-lab.exe' : 'hap-lab'
const binary = resolve(process.argv[2] || join(process.env.CARGO_TARGET_DIR || 'native/target', 'release', exe))
const script = fileURLToPath(new URL('./native-check.mjs', import.meta.url))
// Use the host build directory, which is writable by the developer and excluded from Git.
const root = await mkdtemp(join(dirname(binary), 'haplink-smoke-'))
try {
  const hap = join(root, 'fixture.hap')
  await writeFile(hap, testZip([], 'org.example.haplink.fixture'), {flag: 'wx', mode: 0o600})
  const child = spawnSync(process.execPath, ['--jitless', script, binary, hap, root], {
    timeout: 180000, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  })
  // Do not echo raw output from a signing process or a failed key-material assertion into CI.
  if (child.error) throw child.error
  if (child.status !== 0) {
    const stage = child.stdout.includes('Single P12') ? 'P12 binding and export'
      : child.stdout.includes('Validated signed copy') ? 'Python cryptography / P12'
      : child.stdout.includes('Independent CMS') ? 'native signing and verification'
      : 'fixture generation (check host binary and host-fixtures feature)'
    throw Error('Host check failed during ' + stage)
  }
  console.log('Synthetic HAP passed CMS, signing, P12 binding, export and negative checks. No installation.')
} finally {
  await rm(root, {recursive: true, force: true})
}
