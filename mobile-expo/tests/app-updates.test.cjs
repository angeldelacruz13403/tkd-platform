const test = require('node:test');
const assert = require('node:assert/strict');
require('./register-typescript.cjs');
const { compatibleUpdate, mayUpdate } = require('../update-policy.ts');
const installed = { channel: 'expo', packageName: 'com.taekwondo.globalhub.trainer', versionName: '2.1.9', versionCode: 20, signerSha256: 'a'.repeat(64) };
const release = { ...installed, id: '11111111-1111-4111-8111-111111111111', versionName: '2.1.10', versionCode: 21, sha256: 'b'.repeat(64), fileSizeBytes: 100, releaseNotes: 'Nueva versión' };
test('solo ofrece códigos superiores, mismo canal, paquete y firma, sin basarse en orden de textos', () => {
  assert.equal(compatibleUpdate(release, installed), true);
  for (const patch of [{ versionCode: 20 }, { versionCode: 19 }, { versionCode: 21.5 }, { versionCode: 2100000001 }, { channel: 'flutter' }, { packageName: 'otro.paquete' }, { signerSha256: 'c'.repeat(64) }, { sha256: 'incorrecto' }, { fileSizeBytes: 0 }, { fileSizeBytes: 209715201 }, { id: '../otro' }, { versionName: '' }]) assert.equal(compatibleUpdate({ ...release, ...patch }, installed), false, JSON.stringify(patch));
  assert.equal(compatibleUpdate(null, installed), false);
});
test('no muestra popup ni permite iniciar descarga/instalación en entreno, transición o background', () => {
  for (const [safe, training, foreground] of [[false, false, true], [true, true, true], [true, false, false]]) assert.equal(mayUpdate(safe, training, foreground), false);
  assert.equal(mayUpdate(true, false, true), true);
});
