const assert = require('node:assert/strict');
const test = require('node:test');
const { patchPodfile } = require('./patch-ios-podfile.cjs');

test('amplía el hook existente sin perder la configuración de React Native', () => {
  const source = "target 'TKDCore' do\n  post_install do |installer|\n    react_native_post_install(installer)\n  end\nend\n";
  const result = patchPodfile(source);
  assert.match(result, /CODE_SIGNING_ALLOWED'\] = 'NO'/);
  assert.match(result, /CODE_SIGNING_REQUIRED'\] = 'NO'/);
  assert.match(result, /CODE_SIGN_IDENTITY'\] = ''/);
  assert.match(result, /resource_bundle_targets/);
  assert.match(result, /react_native_post_install\(installer\)/);
  assert.equal((result.match(/post_install do/g) || []).length, 1);
  assert.equal(patchPodfile(result), result);
});

test('crea el hook si no existe y rechaza hooks no reconocidos', () => {
  assert.match(patchPodfile("target 'TKDCore' do\nend\n"), /post_install do \|installer\|/);
  assert.throws(() => patchPodfile('post_install do |other|\nend\n'), /No se reconoce/);
  assert.throws(() => patchPodfile('post_install do |installer|\nend\npost_install do |installer|\nend\n'), /más de un/);
});
