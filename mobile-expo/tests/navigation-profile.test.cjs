const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { mount } = require('./ui-harness.cjs');

test('Más abre antes de auth/session, evita solicitudes duplicadas y muestra errores', async () => {
  const source = fs.readFileSync(require.resolve('../App.tsx'), 'utf8');
  const handler = source.match(/const openMoreFunctions = async \(\) => \{[\s\S]*?\n  \};/)[0];
  const js = ts.transpileModule(handler + '; return openMoreFunctions;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let rejectRefresh;
  let calls = 0;
  let visible = false;
  let refreshing = false;
  let error = '';
  const inflight = { current: false };
  const open = new Function('refreshApiSession', 'authenticatedUser', 'setAuthenticatedUser', 'setClubAccessError', 'setMoreVisible', 'setMoreRefreshing', 'setMoreError', 'moreRefreshInFlight', js)(
    () => { calls++; return new Promise((_, reject) => { rejectRefresh = reject; }); },
    { id: 'own-user', role: 'ATHLETE' }, () => {}, () => {},
    (value) => { visible = value; }, (value) => { refreshing = value; }, (value) => { error = value; }, inflight,
  );
  const request = open();
  assert.equal(visible, true);
  assert.equal(refreshing, true);
  assert.equal(calls, 1);
  visible = false;
  await open();
  assert.equal(visible, true);
  assert.equal(calls, 1);
  const menu = mount('../MoreFunctions.tsx', { visible, role: 'ATHLETE', refreshing, error, onClose() {}, onSelect() {} });
  try {
    menu.render();
    assert.equal(menu.nodes().find((node) => node.type === 'Modal').props.visible, true);
    assert.match(menu.text(), /Actualizando permisos/);
    rejectRefresh(new Error('sin conexión'));
    await request;
    menu.update({ refreshing, error });
    assert.match(menu.text(), /No se pudieron actualizar los permisos: sin conexión/);
    assert.doesNotMatch(menu.text(), /Actualizando permisos/);
  } finally { menu.dispose(); }
});

test('una respuesta de permisos tardía no restaura el token tras cerrar sesión', async () => {
  const api = require('../api.ts');
  const originalFetch = global.fetch;
  let finish;
  api.setApiToken('old-token');
  global.fetch = () => new Promise((resolve) => { finish = resolve; });
  try {
    const request = api.refreshApiSession('own-user');
    api.setApiToken('');
    finish(Response.json({ success: true, token: 'stale-token', user: { id: 'own-user', role: 'COACH' }, profile: {} }));
    await assert.rejects(request, /sesión cambió/);
    assert.equal(api.getApiToken(), '');
  } finally { global.fetch = originalFetch; api.setApiToken(''); }
});

test('más funciones se presenta en tarjetas con icono y Panel Coach solo para COACH', async () => {
  for (const role of ['ATHLETE', 'COACH', 'ADMIN', 'CLUB', 'EXTERNAL_CLUB', undefined]) {
    let selected;
    const app = mount('../MoreFunctions.tsx', { visible: true, role, onClose() {}, onSelect: (value) => { selected = value; } });
    try {
      app.render();
      assert.equal(app.text().includes('Panel Coach'), role === 'COACH');
      assert.equal(app.text().includes('Mi club'), false);
      const cards = app.nodes().filter((node) => node.type === 'TouchableOpacity' && node.props.style?.width === '47%');
      const internal = ['ATHLETE', 'COACH', 'ADMIN', 'CLUB'].includes(role);
      assert.equal(cards.length, 2 + Number(role === 'COACH') + Number(internal));
      assert.equal(app.text().includes('Gamificación de mi familia'), internal);
      assert.ok(cards.every((node) => node.props.children.some((child) => child?.type === 'Icon')));
      await app.pressText('Táctica IA');
      assert.equal(selected, 'ai');
      if (internal) { await app.pressText('Gamificación de mi familia'); assert.equal(selected, 'family'); }
      if (role === 'COACH') { await app.pressText('Panel Coach'); assert.equal(selected, 'coach'); }
    } finally { app.dispose(); }
  }
});

test('perfil hidrata datos previos, permite club externo opcional y no envía afiliación', async () => {
  for (const clubId of ['', 'registered-club']) {
    const writes = [];
    const app = mount('../ProfileCompletionModal.tsx', { visible: true, onDone() {}, onSkip() {} }, { api: {
      fetchOwnAthleteProfile: async () => ({ id: 'own', clubId, declaredClubName: 'Club candidato', gender: 'F', category: 'SENIOR_F_57', beltRank: 'Negro', weightKg: 57, heightCm: 170 }),
      saveOwnAthleteProfile: async (values) => { writes.push(values); },
    } });
    try {
      app.render(); await app.flush();
      const field = app.nodes().find((node) => node.props.accessibilityLabel === 'Club de procedencia');
      assert.equal(!!field, !clubId);
      if (field) { assert.equal(field.props.value, 'Club candidato'); field.props.onChangeText('Nuevo club'); app.render(); }
      await app.pressText('Guardar mi ficha'); await app.flush();
      assert.equal(writes[0].weightKg, 57);
      assert.equal(writes[0].heightCm, 170);
      assert.equal(writes[0].gender, 'F');
      assert.equal(writes[0].declaredClubName, clubId ? undefined : 'Nuevo club');
      assert.equal('clubId' in writes[0], false);
    } finally { app.dispose(); }
  }
});

test('si falla la carga no guarda datos por defecto y permite reintentar', async () => {
  let attempts = 0;
  const writes = [];
  const app = mount('../ProfileCompletionModal.tsx', { visible: true, onDone() {}, onSkip() {} }, { api: {
    fetchOwnAthleteProfile: async () => {
      if (++attempts === 1) throw new Error('No se pudo cargar tu ficha.');
      return { clubId: '', gender: 'F', weightKg: 57, heightCm: 170, category: 'SENIOR_F_57' };
    },
    saveOwnAthleteProfile: async (values) => writes.push(values),
  } });
  try {
    app.render(); await app.flush();
    assert.ok(app.text().includes('No se pudo cargar tu ficha.'));
    const save = app.nodes().find((node) => node.type === 'TouchableOpacity' && node.props.disabled);
    assert.ok(save);
    await save.props.onPress(); await app.flush();
    assert.equal(writes.length, 0);
    await app.pressText('Reintentar carga'); await app.flush();
    await app.pressText('Guardar mi ficha'); await app.flush();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].weightKg, 57);
  } finally { app.dispose(); }
});

test('refrescar sesión convierte el menú del alumno promovido en COACH sin cambiar de atleta', async () => {
  const api = require('../api.ts');
  const originalFetch = global.fetch;
  api.setApiToken('previous-token');
  global.fetch = async (url, options) => {
    assert.ok(url.endsWith('/auth/session'));
    assert.equal(options.headers.Authorization, 'Bearer previous-token');
    return Response.json({ success: true, token: 'coach-token', user: { id: 'own-user', role: 'COACH' }, profile: { athleteId: 'own-athlete', coachId: 'own-coach' } });
  };
  try {
    const session = await api.refreshApiSession('own-user');
    assert.equal(api.getApiToken(), 'coach-token');
    assert.equal(session.profile.athleteId, 'own-athlete');
    let selected;
    const app = mount('../MoreFunctions.tsx', { visible: true, role: session.user.role, onClose() {}, onSelect: (destination) => { selected = destination; } });
    try { app.render(); await app.pressText('Panel Coach'); assert.equal(selected, 'coach'); } finally { app.dispose(); }
    for (const payload of [
      { success: false, error: 'No se pudieron actualizar tus permisos.' },
      { success: true, token: 'other-token', user: { id: 'other-user', role: 'COACH' }, profile: {} },
    ]) {
      global.fetch = async () => Response.json(payload);
      await assert.rejects(api.refreshApiSession('own-user'));
      assert.equal(api.getApiToken(), 'coach-token');
    }
  } finally { global.fetch = originalFetch; api.setApiToken(''); }
});
