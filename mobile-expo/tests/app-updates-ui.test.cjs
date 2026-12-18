const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./ui-harness.cjs');
const installed = { channel: 'expo', packageName: 'com.taekwondo.globalhub.trainer', versionName: '2.1.9', versionCode: 20, signerSha256: 'a'.repeat(64) };
const release = { ...installed, id: '11111111-1111-4111-8111-111111111111', versionName: '2.1.10', versionCode: 21, sha256: 'b'.repeat(64), fileSizeBytes: 100, releaseNotes: 'Corrección de entrenamientos' };
function fixture(options = {}) {
  const calls = [];
  let lifecycle;
  let installResult = 'permission';
  const app = mount('../AppUpdates.tsx', { safe: true }, { nativeModules: { ApkUpdates: {
    getInfo: async () => installed, setTraining() {}, cancel: () => calls.push('cancel'),
    download: async data => { calls.push(['download', data]); if (options.failDownload) throw new Error('El SHA-256 no coincide.'); return options.pending || 'ready'; },
    install: async () => { calls.push('install'); return installResult; },
  } }, api: { fetchApi: async path => { calls.push(['api', path]); return { success: true, data: release, downloadUrl: 'https://storage.example.invalid/storage/v1/object/sign/mobile-apk-releases/expo/' + release.id + '.apk?token=test' }; } }, onAppStateListener: listener => { lifecycle = listener; } });
  return { app, calls, lifecycle: state => lifecycle(state), setInstallResult: value => { installResult = value; } };
}
test('popup descarga verificada, permiso explícito y segunda confirmación sin instalar automáticamente', async () => {
  const { app, calls, setInstallResult, lifecycle } = fixture();
  app.render(); await app.flush();
  assert.ok(app.text().includes('Nueva versión · 2.1.10'));
  assert.equal(calls.includes('install'), false);
  app.pressText('Descargar actualización'); await app.flush();
  assert.equal(calls.filter(call => Array.isArray(call) && call[0] === 'download').length, 1);
  assert.equal(calls.includes('install'), false);
  assert.ok(app.text().includes('Instalar · confirmar en Android'));
  app.pressText('Instalar · confirmar en Android'); await app.flush();
  assert.ok(app.text().includes('Autoriza «Instalar apps desconocidas»'));
  lifecycle('background'); app.render();
  assert.equal(app.nodes().find(node => node.type === 'Modal').props.visible, false);
  lifecycle('active'); app.render();
  setInstallResult('installer'); app.pressText('Instalar · confirmar en Android'); await app.flush();
  assert.equal(calls.filter(call => call === 'install').length, 2);
  assert.equal(app.nodes().find(node => node.type === 'Modal').props.visible, false);
  app.dispose();
});
test('hash/error no habilita instalación, y navegar a entrenamiento cancela/oculta sin perder uso de app', async () => {
  const { app, calls } = fixture({ failDownload: true });
  app.render(); await app.flush(); app.pressText('Descargar actualización'); await app.flush();
  assert.ok(app.text().includes('El SHA-256 no coincide.'));
  assert.equal(calls.includes('install'), false);
  assert.ok(!app.text().includes('Instalar · confirmar en Android'));
  app.update({ safe: false });
  assert.equal(app.nodes().find(node => node.type === 'Modal').props.visible, false);
  assert.ok(calls.includes('cancel')); app.dispose();
});
test('Más tarde permite volver a descargar, nunca reusa un estado nativo cancelado', async () => {
  const { app, calls } = fixture();
  app.render(); await app.flush(); app.pressText('Descargar actualización'); await app.flush();
  app.pressLabel('Cerrar'); app.render();
  app.pressText('Actualización disponible'); app.render();
  assert.ok(app.text().includes('Descargar actualización'));
  app.pressText('Descargar actualización'); await app.flush();
  assert.equal(calls.filter(call => Array.isArray(call) && call[0] === 'download').length, 2);
  app.dispose();
});
