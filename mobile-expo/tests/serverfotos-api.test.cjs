require('./register-typescript.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_API_URL, setApiUrl, setApiToken, loginToApi, fetchApi, askCopilot } = require('../api.ts');

test('login, entrenamientos, Copilot y actualizaciones usan el backend de TKDCore PC', async (t) => {
  const originalFetch = global.fetch;
  const requests = [];
  t.after(() => { global.fetch = originalFetch; setApiToken(''); setApiUrl(DEFAULT_API_URL); });
  global.fetch = async (url, options) => {
    requests.push({ url: new URL(url), options });
    return { ok: true, json: async () => ({ success: true, token: 'test-session', user: { id: 'test' }, profile: {}, answer: 'Respuesta de prueba' }) };
  };
  await loginToApi('prueba', 'no-real');
  setApiToken('test-session');
  await fetchApi('trainings');
  await askCopilot('Consulta sin datos personales');
  await fetchApi('mobile-releases?channel=expo');
  assert.deepEqual(requests.map(({ url }) => url.origin),
    Array(4).fill('https://tkdcore.eu'));
  assert.deepEqual(requests.map(({ url }) => url.pathname),
    ['/api/v1/auth', '/api/v1/trainings', '/api/v1/ai/copilot', '/api/v1/mobile-releases']);
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.Authorization, undefined);
  for (const { options } of requests.slice(1)) assert.equal(options.headers.Authorization, 'Bearer test-session');
  assert.deepEqual(JSON.parse(requests[2].options.body), { prompt: 'Consulta sin datos personales', history: [] });
});

test('restaurar el destino predeterminado deja de usar una API personalizada', async (t) => {
  const originalFetch = global.fetch;
  const urls = [];
  t.after(() => { global.fetch = originalFetch; setApiUrl(DEFAULT_API_URL); });
  global.fetch = async (url) => { urls.push(url); return { ok: true, json: async () => ({ success: true }) }; };
  setApiUrl('https://pruebas.example/api/v1/');
  await fetchApi('trainings');
  setApiUrl(DEFAULT_API_URL);
  await fetchApi('trainings');
  assert.deepEqual(urls, [
    'https://pruebas.example/api/v1/trainings',
    'https://tkdcore.eu/api/v1/trainings',
  ]);
});
