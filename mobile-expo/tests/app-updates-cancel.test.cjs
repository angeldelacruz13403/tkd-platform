const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./ui-harness.cjs');
test('una descarga que termina tarde tras cancelar no reactiva Instalar', async () => {
  const info = { channel: 'expo', packageName: 'com.taekwondo.globalhub.trainer', versionName: '2.1.9', versionCode: 20, signerSha256: 'a'.repeat(64) };
  const release = { ...info, id: '11111111-1111-4111-8111-111111111111', versionName: '2.1.10', versionCode: 21, sha256: 'b'.repeat(64), fileSizeBytes: 100, releaseNotes: '' };
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  let installs = 0;
  const app = mount('../AppUpdates.tsx', { safe: true }, { nativeModules: { ApkUpdates: { getInfo: async () => info, download: () => pending, cancel() {}, setTraining() {}, install: async () => { installs++; return 'installer'; } } }, api: { fetchApi: async () => ({ success: true, data: release, downloadUrl: 'https://storage.example.invalid/test' }) } });
  app.render(); await app.flush(); app.pressText('Descargar actualización'); await app.flush();
  app.pressLabel('Cerrar'); app.render(); finish('ready'); await app.flush();
  app.pressText('Actualización disponible'); app.render();
  assert.ok(app.text().includes('Descargar actualización'));
  assert.ok(!app.text().includes('Instalar · confirmar en Android'));
  assert.equal(installs, 0); app.dispose();
});
