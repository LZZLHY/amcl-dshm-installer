// Offline release boundary. Run via npm so the exact invoking npm CLI is used on all hosts.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync, lstatSync} from 'node:fs'
import {posix} from 'node:path'

const read = path => readFileSync(path, 'utf8')
const manifest = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const required = ['package.json','README.md','LICENSE','NOTICE','THIRD_PARTY_NOTICES.md','cordis.patch.yml']
const tracked = execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
const files = new Set(tracked)
assert.equal(manifest.name,'dsh-haplink')
assert.equal(manifest.private,true)
assert.equal(manifest.license,'Apache-2.0')
assert.match(read('native/Cargo.toml'),/^license = "Apache-2\.0"$/m)
assert.equal(createHash('sha256').update(read('LICENSE').replaceAll('\r\n','\n')).digest('hex'),
  'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30','Unexpected Apache license text')
assert.equal(manifest.main,'lib/index.js')
assert.equal(manifest.dsh.bundle.patch,'./cordis.patch.yml')
assert.match(read('cordis.patch.yml'),/^\s*name:\s*dsh-haplink\s*$/m)
assert.equal(read('lib/index.js').match(/export const version\s*=\s*'([^']+)'/)?.[1],manifest.version)
assert.equal(lock.lockfileVersion,3)
for (const key of ['name','license','version','dependencies','devDependencies','peerDependencies'])
  assert.deepEqual(lock.packages[''][key],manifest[key],key+' is out of sync with the npm lockfile')
for (const [path,record] of Object.entries(lock.packages)) {
  if (!path) continue
  const url=new URL(record.resolved)
  assert.ok(url.origin==='https://registry.npmjs.org'&&!url.username&&!url.password&&!url.search&&!url.hash,path)
  assert.match(record.integrity,/^sha512-[A-Za-z0-9+/]+={0,2}$/,path)
  assert.ok(record.license,'Review the license of '+path)
}

const forbidden = /(?:^|\/)(?:private|node_modules|target|\.env(?:\.[^/]+)?|session-key|wrapped\.json|local\.properties|hap-lab-arm64)(?:\/|$)|\.(?:p12|pfx|p7b|pem|cer|keystore|jks|key|p8|csr|der|crt|hap|hsp|har|app|exe|dll|so|tgz|log|dmp|db|sqlite)$/i
for (const path of tracked) {
  assert.ok(!forbidden.test(path),'Protected material or build output: '+path)
  const st=lstatSync(path)
  assert.ok(st.isFile()&&!st.isSymbolicLink(),'Expected a regular source file: '+path)
  if (!/\.(?:[cm]?js|rs|md|ps1|json|ya?ml|toml|lock|txt)$/.test(path)) continue
  const text=read(path)
  assert.doesNotMatch(text,/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|github_pat_[a-zA-Z0-9_]{40,}|gh[pousr]_[A-Za-z0-9]{36,}/,path)
  if (!path.endsWith('.md')) continue
  const repoURL='https://github.com/LZZLHY/haplink/blob/main/'
  for (const [,link] of text.matchAll(/\[[^\]]*]\(([^)\s]+)\)/g)) {
    const internal=link.startsWith(repoURL)
    const url=internal ? link.slice(repoURL.length) : link
    if (url.startsWith('#')||url.startsWith('https://')||url.startsWith('mailto:')) continue
    const dest=posix.normalize(posix.join(internal ? '.' : posix.dirname(path),url.split('#')[0]))
    assert.ok(files.has(dest)||tracked.some(f=>f.startsWith(dest.replace(/\/$/,'')+'/')),path+' has an unresolved link: '+url)
  }
}
assert.ok(process.env.npm_execpath,'Run npm run check:distribution')
const [pack]=JSON.parse(execFileSync(process.execPath,[process.env.npm_execpath,'pack','--dry-run','--ignore-scripts','--json'],{encoding:'utf8'}))
const expected=[...required,...tracked.filter(f=>f.startsWith('lib/')||f.startsWith('skills/'))].sort()
assert.deepEqual(pack.files.map(f=>f.path).sort(),expected,'Plugin payload changed; review all included files')
assert.ok(expected.includes('skills/haplink/SKILL.md'))
for (const path of expected) assert.ok(files.has(path),'Package depends on untracked file '+path)
console.log('Checked '+files.size+' tracked files and '+pack.entryCount+' plugin files. No app, test fixture or native binary in the npm payload.')
