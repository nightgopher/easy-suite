// Run against a local Wrangler dry-run bundle. No upstream calls or AE writes.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { default: worker } = await import(pathToFileURL(process.argv[2]));
const flag = '__Secure-hwj_stats_off=1';
const points = [];
const env = { AE: { writeDataPoint(point) { points.push(point); } } };
globalThis.caches = { default: { match: async () => new Response('v0.57.0') } };
globalThis.fetch = async url => new Response(url.endsWith('install.sh') ? '#!/bin/sh' : '{"version":"v0.57.0"}');
for (const [path, route, code] of [
  ['/dl/easyagent/latest/easyagent-native-darwin-arm64.dmg?ch=site', 'dl', 302],
  ['/dl/easyagent/v0.57.0/easyagent-android.apk', 'dl', 302],
  ['/dl/easyagent/latest/checksums.txt', 'dl', 302],
  ['/dl/easyagent/install.sh', 'install', 200],
  ['/upd/easyagent/release.json', 'upd', 200],
  ['/skill-install/archify', 'skill', 204],
]) {
  let expected;
  for (const [cookie, skip] of [['',false], [flag,true], ['other=x; '+flag+'; other2=y',true],
      ['other='+flag,false], [flag+'0', false], ['__Secure-hwj_stats_off=0',false], ['',false]]) {
    points.length=0;
    const request = new Request('https://dl.hwj123hwj.asia'+path, {
      headers: cookie ? {Cookie: cookie} : {}
    });
    const res = await worker.fetch(request, env, {});
    assert.equal(res.status,code);
    const output=[res.headers.get('Location'),await res.text()];
    expected ??= output;
    assert.deepEqual(output, expected);
    assert.equal(points.length,skip ? 0 : 1);
    if (!skip) assert.equal(points[0].indexes[0],route);
  }
  console.log('OK',path);
}

// 私有技能浏览页：无凭据/错误凭据/无 KV 一律 404，且不产生任何 AE 写入。
{
  const keyEnv = { ...env, PRIVATE_SKILLS_KEY: 'k-test-123' };
  const cases = [
    [new Request('https://dl.hwj123hwj.asia/my-skills'), env],
    [new Request('https://dl.hwj123hwj.asia/my-skills?key=wrong'), keyEnv],
    [new Request('https://dl.hwj123hwj.asia/my-skills', { headers: { Authorization: 'Bearer wrong' } }), keyEnv],
    [new Request('https://dl.hwj123hwj.asia/my-skills?key=k-test-123'), keyEnv],
    [new Request('https://dl.hwj123hwj.asia/my-skills/manifest.json?key=k-test-123'), keyEnv],
    [new Request('https://dl.hwj123hwj.asia/my-skills', { headers: { Authorization: 'Bearer k-test-123' } }), keyEnv],
  ];
  for (const [request, e] of cases) {
    points.length = 0;
    const res = await worker.fetch(request, e, {});
    assert.equal(res.status, 404);
    assert.equal(points.length, 0);
  }
  // POST manifest：凭据有效但 KV 绑定缺失 → 503（与 feedback 存储不可用口径一致）
  points.length = 0;
  const resPost = await worker.fetch(new Request('https://dl.hwj123hwj.asia/my-skills/manifest', {
    method: 'POST', headers: { Authorization: 'Bearer k-test-123' }, body: '{"skills":[]}',
  }), keyEnv, {});
  assert.equal(resPost.status, 503);
  assert.equal(points.length, 0);
  console.log('OK /my-skills auth gates (404 read / 503 write without KV)');
}

// Cookie 会话：首次 ?key= 种 1 年 HttpOnly Cookie；之后纯 Cookie 读；POST 仅 header（防 CSRF）。
{
  const store = new Map();
  const kvEnv = {
    ...env,
    PRIVATE_SKILLS_KEY: 'k-test-123',
    FEEDBACK_KV: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, v) => { store.set(k, String(v)); },
    },
  };
  const base = 'https://dl.hwj123hwj.asia';
  // 先用 Bearer 上传种子 manifest（真实部署里 KV 已有数据，此步对齐状态）
  const seed = await worker.fetch(new Request(base + '/my-skills/manifest', {
    method: 'POST', headers: { Authorization: 'Bearer k-test-123' },
    body: JSON.stringify({ skills: [{ id: 'butler-archive' }, { id: 'x-digest' }, { id: 'x-reply' }] }),
  }), kvEnv, {});
  assert.equal(seed.status, 200);
  const first = await worker.fetch(new Request(base + '/my-skills?key=k-test-123'), kvEnv, {});
  assert.equal(first.status, 200);
  const setCookie = first.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /__Secure-hwj_pskills_key=k-test-123/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(await first.text(), /私有技能/);
  // 纯 Cookie 读：页面 + manifest.json
  const cookieHeader = { Cookie: setCookie.split(';')[0] };
  const page = await worker.fetch(new Request(base + '/my-skills', { headers: cookieHeader }), kvEnv, {});
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('set-cookie'), null);
  const man = await worker.fetch(new Request(base + '/my-skills/manifest.json', { headers: cookieHeader }), kvEnv, {});
  assert.equal(man.status, 200);
  assert.match(await man.text(), /butler-archive|x-digest|x-reply|skills/);
  // POST 仅 Cookie → 404（CSRF 防护：写路由不吃 Cookie）；带 Bearer → 200 且 KV 落值
  points.length = 0;
  const csrf = await worker.fetch(new Request(base + '/my-skills/manifest', {
    method: 'POST', headers: cookieHeader, body: JSON.stringify({ skills: [{ id: 'x-digest' }] }),
  }), kvEnv, {});
  assert.equal(csrf.status, 404);
  const put = await worker.fetch(new Request(base + '/my-skills/manifest', {
    method: 'POST', headers: { Authorization: 'Bearer k-test-123' }, body: JSON.stringify({ skills: [{ id: 'x-digest' }] }),
  }), kvEnv, {});
  assert.equal(put.status, 200);
  assert.match(store.get('pskills:manifest'), /x-digest/);
  assert.equal(points.length, 0);
  console.log('OK /my-skills cookie session (set/reuse/CSRF-guard/write)');
}
