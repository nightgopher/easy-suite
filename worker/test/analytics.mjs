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
