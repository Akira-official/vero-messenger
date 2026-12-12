import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, parseManifest, versionCode } from '../src/features/updates/version';

test('compareVersions orders semver numerically', () => {
  assert.equal(compareVersions('1.2.10', '1.2.9'), 1);
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0', '1.0.1'), -1);
  assert.equal(compareVersions('2.0.0-rc.1', '1.9.9'), 1);
});

test('versionCode grows with every release', () => {
  assert.equal(versionCode('1.0.0'), 10000);
  assert.equal(versionCode('v1.2.3'), 10203);
  assert.ok(versionCode('1.10.0') > versionCode('1.9.99'));
});

test('parseManifest accepts only GitHub release APK URLs', () => {
  const ok = parseManifest({ version: 'v1.1.0', notes: 'x', android: { url: 'https://github.com/o/r/releases/download/v1.1.0/Vero-v1.1.0.apk', sha256: 'A'.repeat(64), size: 10 } });
  assert.equal(ok?.version, '1.1.0');
  assert.equal(ok?.android?.sha256, 'a'.repeat(64));
  assert.equal(parseManifest({ version: '1.1.0', android: { url: 'https://evil.example/x.apk' } })?.android, undefined);
  assert.equal(parseManifest({ version: 'latest' }), null);
  const own = ['https://atherhost.online/downloads/'];
  assert.equal(parseManifest({ version: '1.1.0', android: { url: 'https://atherhost.online/downloads/Vero-1.1.0.apk' } }, own)?.android?.url, 'https://atherhost.online/downloads/Vero-1.1.0.apk');
  assert.equal(parseManifest({ version: '1.1.0', android: { url: 'https://atherhost.online/downloads/Vero-1.1.0.apk' } })?.android, undefined);
  assert.equal(parseManifest({ version: '1.1.0', android: { url: 'https://atherhost.online.evil.example/downloads/x.apk' } }, own)?.android, undefined);
  assert.equal(parseManifest({ version: '1.1.0', android: { url: 'https://atherhost.online/downloads/../x.apk' } }, own)?.android, undefined);
  assert.equal(parseManifest({ version: '1.1.0', android: { url: 'http://atherhost.online/downloads/x.apk' } }, ['http://atherhost.online/downloads/'])?.android, undefined);
  assert.equal(parseManifest(null), null);
});

test('split APKs: the phone gets its own ABI, the universal APK is the fallback', async () => {
  const { parseManifest, pickApk } = await import('../src/features/updates/version');
  const base = 'https://atherhost.online/downloads/';
  const m = parseManifest(
    {
      version: '1.4.0',
      android: { url: `${base}Vero-1.4.0.apk`, size: 200 },
      apks: {
        'arm64-v8a': { url: `${base}Vero-1.4.0-arm64-v8a.apk`, size: 60 },
        'armeabi-v7a': { url: `${base}Vero-1.4.0-armeabi-v7a.apk`, size: 55 },
        mips: { url: `${base}x.apk` },
        x86: { url: 'https://evil.example/x86.apk' },
      },
    },
    [base]
  )!;
  assert.deepEqual(Object.keys(m.apks ?? {}).sort(), ['arm64-v8a', 'armeabi-v7a']);
  assert.equal(pickApk(m, ['arm64-v8a', 'armeabi-v7a'])?.size, 60);
  assert.equal(pickApk(m, ['armeabi-v7a'])?.size, 55);
  assert.equal(pickApk(m, ['x86_64'])?.size, 200);
  assert.equal(pickApk(m, null)?.size, 200);
});
