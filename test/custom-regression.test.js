import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createServer } from 'vite'

const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
}
Object.defineProperty(globalThis, 'navigator', {
  configurable: true, value: { language: 'en', languages: ['en'] }
})
globalThis.window = {
  location: { origin: 'http://localhost:8787', protocol: 'http:', host: 'localhost:8787', pathname: '/' },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
}

test('C01: enabled probes only, no cap or disabled padding, zero hides panel', async () => {
  const vite = await createServer({ configFile: false, logLevel: 'error',
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true } })
  try {
    const { useServerCardData } = await vite.ssrLoadModule('/src/frontend/composables/useServerCardData.js')
    const keys = ['ct', 'cu', 'cm', 'bd', 'node_1', 'node_2', 'node_3', 'node_4']
    const card = (enabled, count = 3, overrides = {}) => {
      const server = { id: 'synthetic', name: 'Test', ping: [], loss: [] }
      for (const key of keys) {
        server['ping_' + key] = enabled.includes(key) ? 42 : false
        server['loss_' + key] = enabled.includes(key) ? 0 : false
      }
      return useServerCardData({ server: { ...server, ...overrides }, sysConfig: {
        show_three_net_details: true, theme_options: { three_net_panel_count: count },
        latency_window: { points: 3, hours: 1 }
      } })
    }
    const visible = c => c.threeNetDetails.value.map(row => row.key)
    const dmit = ['ct', 'cu', 'cm', 'node_1', 'node_2']
    assert.deepEqual(visible(card(dmit)), dmit)
    for (const name of ['AaITR', 'Blossom']) {
      assert.deepEqual(visible(card(['node_3'], 8, { name })), ['node_3'])
    }
    assert.deepEqual(visible(card(keys, 1)), keys)
    assert.deepEqual(visible(card(dmit, 0)), [])
    assert.equal(card(dmit, 0).hasThreeNetDetails.value, false)
    assert.deepEqual(visible(card([], 8)), [])
    assert.equal(card([], 8).hasThreeNetDetails.value, false)
    assert.deepEqual(visible(card(['ct'], 3, { loss_ct: 'false' })), [])
    assert.deepEqual(visible(card(['ct'], 3, { loss_ct: null, loss: [{ ts: 1, ct: false }] })), [])
    assert.deepEqual(visible(card(['ct'], 3, { loss_ct: 0, loss: [{ ts: 1, ct: false }] })), ['ct'])
    assert.deepEqual(visible(card(['ct'], 3, { ping_ct: null, loss_ct: null })), ['ct'])
  } finally { await vite.close() }
})

test('C02: main server-card flex container remains top-aligned', () => {
  const css = readFileSync(new URL('../src/frontend/styles/main.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...css.matchAll(/(?:^|[}\s])\.server-card\s*\{([^{}]*)\}/g)]
  const values = rules.flatMap(rule =>
    [...rule[1].matchAll(/(?:^|;)\s*justify-content\s*:\s*([^;]+)(?:;|$)/g)].map(m => m[1].trim()))
  assert.ok(values.length && values.every(v => v === 'flex-start'))
  assert.ok(rules.some(r => /(?:^|;)\s*display\s*:\s*flex\s*;/.test(r[1])))
  assert.ok(rules.some(r => /(?:^|;)\s*flex-direction\s*:\s*column\s*;/.test(r[1])))
})

test('Production Wrangler config', () => {
  const config = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')
  const p = JSON.parse(execFileSync('python3', ['-c',
    'import json,sys,tomllib; print(json.dumps(tomllib.loads(sys.stdin.read())))'
  ], { input: config, encoding: 'utf8' }))
  assert.equal(p.name, 'cf-server-monitor')
  assert.equal(p.main, 'src/index.js')
  assert.equal(p.workers_dev, false)
  assert.equal(p.preview_urls, false)
  assert.equal(p.keep_vars, true)
  assert.ok(p.compatibility_flags.includes('nodejs_compat'))
  assert.deepEqual([...p.triggers.crons].sort(), ['*/1 * * * *', '0 * * * *'].sort())
  assert.deepEqual(p.assets, { directory: './dist', binding: 'ASSETS' })
  assert.equal(p.d1_databases.length, 1)
  assert.equal(p.d1_databases[0].binding, 'DB')
  assert.equal(p.d1_databases[0].database_name, 'server-monitor-db')
  assert.match(p.d1_databases[0].database_id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)
  assert.deepEqual(p.durable_objects.bindings, [{ name: 'METRICS_BROADCASTER', class_name: 'MetricsBroadcaster' }])
  assert.deepEqual(p.migrations, [{ tag: 'v1', new_sqlite_classes: ['MetricsBroadcaster'] }])
  assert.equal(Object.hasOwn(p.vars ?? {}, 'API_SECRET'), false)
})
