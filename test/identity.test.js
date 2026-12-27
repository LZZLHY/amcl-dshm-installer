import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { name, version } from '../lib/index.js'
import { skill } from '../lib/agent/skill.js'
import { source } from '../lib/link/source.js'

const read = file => readFileSync(new URL('../' + file, import.meta.url),'utf8').replace(/\r\n/g,'\n')
const manifest = JSON.parse(read('package.json'))
const repo = 'https://github.com/LZZLHY/haplink'

test('haplink keeps the existing DSHM package and provider while using the new public name', () => {
  assert.equal(manifest.name, 'dsh-haplink')
  assert.equal(manifest.displayName, 'haplink')
  assert.equal(name, manifest.name)
  assert.equal(version, manifest.version)
  assert.equal(skill.provider, name)
  assert.equal(skill.name, manifest.displayName)
  assert.ok(skill.content.includes(repo))
  assert.equal(read(manifest.dsh.bundle.patch).trim(), '- insert:\n    - id: dsh-haplink\n      name: dsh-haplink')
  let client
  runInNewContext(read(manifest.exports['./client']), {window:{__ModuleLoader__:{load(c){client=c}}}})
  assert.equal(client.id, name)
  const registrations = new Map()
  const runtime=client.factory(module => {
    assert.equal(module, 'react')
    return {createElement(){}}
  })
  runtime.apply({
    effect: fn => fn(),
    slots: {inject: (_,fn) => fn(), register: meta => registrations.set(meta.name,meta)}
  })
  for(const slot of ['sidebar.panellist','settings.section']) {
    assert.equal(registrations.get(slot).label(), manifest.displayName)
  }
  assert.match(read('lib/manual/entry.js'),/definitionId:'dsh-haplink\/hapdesk'/)
})

test('the signing engine and documentation follow this repository while targets stay independent', () => {
  assert.equal(manifest.repository.url,'git+'+repo+'.git')
  assert.equal(manifest.homepage,repo+'#readme')
  const engineUrl=repo+'/releases/download/engine-v0.3.0-arm64/hap-lab-arm64'
  assert.ok(read('lib/link/source.js').includes(engineUrl))
  assert.ok(read('README.md').includes(repo+'/releases/tag/engine-v0.3.0-arm64'))
  assert.equal(source('AMCL').project,'LZZLHY/amcl')
  assert.equal(source('https://github.com/lindos-ohdev/onionnote').project,'lindos-ohdev/onionnote')
  assert.equal(source('https://github.com/SummerKaze/HMOS-AppBundleNameForShared/releases/tag/V1.2').tag,'V1.2')
})
