const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const { mount } = require('./ui-harness.cjs');

const initial = { sleepHours: 6, sleepQuality: 5, rpeDay: 3, stressLevel: 2, trimpDay: null, acwr: null, hrr1Min: null, healthMetrics: { steps: 100 } };
const imported = { ok: true, data: { sleep: { sleepHours: 8, sleepQuality: 9 }, metrics: { steps: 4321 }, sources: [], skipped: [] } };
function setup({ read = async () => imported, failSave = false, status = initial, scores = null } = {}) {
  const writes = [];
  let reads = 0;
  const app = mount('../ReadinessScreen.tsx', {}, {
    exportName: 'AthleteReadiness',
    api: { fetchApi: async (path, options) => {
      if (!options) return { data: { status, scores } };
      writes.push(JSON.parse(options.body));
      if (failSave) throw new Error('No se pudo guardar la prueba.');
      return { data: { status: { ...initial, ...writes.at(-1) }, scores: { readinessScore: 70 } } };
    } },
    healthImport: {
      importHealthData: async () => { reads++; return read(); },
      METRIC_LABELS: { steps: { label: 'Pasos', unit: '' } },
      formatMetric: (key, value) => String(value),
    },
  });
  return { app, writes, reads: () => reads };
}
const modal = (app) => app.nodes().find((node) => node.type === 'Modal');
const field = (app, label) => app.nodes().find((node) => node.props.label === label);

test('abrir Readiness y refrescar no lee Health Connect ni guarda datos manuales', async () => {
  const { app, writes, reads } = setup();
  try {
    app.render(); await app.flush();
    assert.equal(reads(), 0);
    assert.equal(writes.length, 0);
    assert.equal(modal(app).props.visible, false);
    const refresh = app.nodes().find((node) => node.props.accessibilityLabel === 'Actualizar');
    refresh.props.onPress(); await app.flush();
    assert.equal(reads(), 0);
    assert.equal(writes.length, 0);
  } finally { app.dispose(); }
});

test('Importar abre popup, rellena sueño y métricas sin escribir; cancelar descarta el borrador', async () => {
  const { app, writes, reads } = setup();
  try {
    app.render(); await app.flush();
    await app.pressText('Importar datos de salud'); await app.flush();
    assert.equal(modal(app).props.visible, true);
    assert.equal(reads(), 1);
    assert.equal(writes.length, 0);
    assert.equal(field(app, 'Horas de sueño'), undefined);
    assert.equal(field(app, 'Calidad del sueño'), undefined);
    assert.equal(field(app, 'Esfuerzo del día (RPE)'), undefined);
    assert.equal(field(app, 'Estrés percibido'), undefined);
    assert.match(app.text(), /Horas de sueño: 8 h/);
    assert.match(app.text(), /4321/);
    app.pressLabel('Cerrar'); await app.flush();
    assert.equal(modal(app).props.visible, false);
    assert.equal(writes.length, 0);
    app.pressText('Registrar datos manualmente'); await app.flush();
    assert.equal(field(app, 'Horas de sueño'), undefined);
    app.pressLabel('Registrar manualmente: Horas de sueño'); await app.flush();
    assert.equal(field(app, 'Horas de sueño').props.value, 6);
    assert.doesNotMatch(app.text(), /4321/);
    assert.equal(reads(), 1);
  } finally { app.dispose(); }
});

test('confirmar importa solo mediciones leídas, sin calidad estimada, RPE ni estrés manuales', async () => {
  const { app, writes } = setup();
  try {
    app.render(); await app.flush();
    await app.pressText('Importar datos de salud'); await app.flush();
    await app.pressText('Confirmar importación'); await app.flush();
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0], { sleepHours: 8, inputSources: { sleepHours: 'HEALTH_CONNECT' }, healthMetrics: { steps: 4321 }, calculateScores: true });
    assert.equal(modal(app).props.visible, false);
    assert.match(app.text(), /Registro guardado/);
    app.pressText('Registrar datos manualmente'); await app.flush();
    assert.match(app.text(), /Health Connect: 8/);
    const save = app.nodes().find((node) => node.type === 'TouchableOpacity' && node.props.onPress?.name === 'save');
    assert.equal(save.props.disabled, true);
    app.pressLabel('Registrar manualmente: Estrés percibido'); await app.flush();
    await app.pressText('Guardar y calcular'); await app.flush();
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1], { stressLevel: 2, inputSources: { stressLevel: 'MANUAL' }, calculateScores: true });
    assert.equal('healthMetrics' in writes[1], false);
    assert.equal('sleepHours' in writes[1], false);
  } finally { app.dispose(); }
});

test('lectura pendiente bloquea guardar y errores de permisos o red no guardan ni cierran el popup', async () => {
  let resolve;
  const { app, writes } = setup({ read: () => new Promise((done) => { resolve = done; }) });
  try {
    app.render(); await app.flush();
    const reading = app.pressText('Importar datos de salud'); await app.flush();
    assert.equal(modal(app).props.visible, true);
    const save = app.nodes().find((node) => node.type === 'TouchableOpacity' && node.props.onPress?.name === 'save');
    assert.equal(save.props.disabled, true);
    await save.props.onPress();
    assert.equal(writes.length, 0);
    resolve({ ok: false, reason: 'DENIED', message: 'Permiso de salud denegado.' });
    await reading; await app.flush();
    assert.match(app.text(), /Permiso de salud denegado/);
    assert.equal(writes.length, 0);
    assert.equal(modal(app).props.visible, true);
    modal(app).props.onRequestClose(); await app.flush();
    assert.equal(modal(app).props.visible, false);
  } finally { app.dispose(); }
  const failed = setup({ failSave: true });
  try {
    failed.app.render(); await failed.app.flush();
    await failed.app.pressText('Importar datos de salud'); await failed.app.flush();
    await failed.app.pressText('Confirmar importación'); await failed.app.flush();
    assert.equal(modal(failed.app).props.visible, true);
    assert.match(failed.app.text(), /No se pudo guardar la prueba/);
    assert.match(failed.app.text(), /Horas de sueño: 8 h/);
  } finally { failed.app.dispose(); }
});

test('sin sueño importa solo métricas; lectura vacía o denegada no permite confirmar', async () => {
  for (const metrics of [{ steps: 43 }, {}]) {
    const { app, writes } = setup({ read: async () => ({ ok: true, data: { sleep: null, metrics, skipped: [], sources: [] } }) });
    try {
      app.render(); await app.flush();
      await app.pressText('Importar datos de salud'); await app.flush();
      assert.equal(field(app, 'Horas de sueño'), undefined);
      const save = app.nodes().find((node) => node.type === 'TouchableOpacity' && node.props.onPress?.name === 'save');
      assert.equal(save.props.disabled, Object.keys(metrics).length === 0);
      await save.props.onPress(); await app.flush();
      assert.equal(writes.length, Object.keys(metrics).length ? 1 : 0);
      if (writes.length) assert.deepEqual(writes[0], { healthMetrics: metrics, calculateScores: true });
      else assert.match(app.text(), /No hay datos/);
    } finally { app.dispose(); }
  }
});

test('sueño importado no se pide de nuevo; solo faltan calidad y estrés y ningún valor se guarda por defecto', async () => {
  const { app, writes } = setup({ status: { ...initial, sleepHours: 8, sleepQuality: null, stressLevel: null, inputSources: { sleepHours: 'HEALTH_CONNECT' } }, scores: { readinessScore: 70, inputsEstimated: true } });
  try {
    app.render(); await app.flush();
    assert.match(app.text(), /Falta registrar: calidad del sueño, estrés percibido/);
    assert.doesNotMatch(app.text(), /registra tu sueño y tu estrés/);
    app.pressText('Registrar datos manualmente'); await app.flush();
    assert.match(app.text(), /Health Connect: 8/);
    const boxes = app.nodes().filter((node) => node.props.accessibilityRole === 'checkbox');
    assert.equal(boxes.length, 4);
    assert.ok(boxes.every((node) => node.props.accessibilityState.checked === false));
    const save = app.nodes().find((node) => node.type === 'TouchableOpacity' && node.props.onPress?.name === 'save');
    await save.props.onPress(); await app.flush();
    assert.equal(writes.length, 0);
    assert.match(app.text(), /Selecciona los campos/);
    app.pressLabel('Registrar manualmente: Calidad del sueño'); await app.flush();
    app.pressLabel('Registrar manualmente: Estrés percibido'); await app.flush();
    app.pressLabel('Registrar manualmente: Calidad del sueño'); await app.flush();
    await app.pressText('Guardar y calcular'); await app.flush();
    assert.deepEqual(writes[0], { stressLevel: 4, inputSources: { stressLevel: 'MANUAL' }, calculateScores: true });
  } finally { app.dispose(); }
});

test('equipo muestra pendientes sin desplegar y enumera solo los datos faltantes de registros parciales', async () => {
  const app = mount('../ReadinessScreen.tsx', { role: 'COACH', clubId: 'club' }, {
    exportName: 'CoachReadiness', healthImport: {},
    api: { fetchApi: async () => ({ data: {
      date: '2026-11-17', averageReadiness: 70, summary: { GREEN: 1, YELLOW: 0, RED: 0, NO_DATA: 1 }, squadRecommendation: 'Revisa los registros',
      athletes: [
        { athleteId: 'pending', name: 'Pendiente', readinessScore: null, trafficLight: 'NO_DATA', scores: null, dataRecorded: false },
        { athleteId: 'partial', name: 'Con sueño', readinessScore: 70, trafficLight: 'GREEN', scores: { readinessScore: 70, inputsEstimated: true }, dataRecorded: true, missingInputs: ['stressLevel'] },
      ],
    } }) },
  });
  try {
    app.render(); await app.flush();
    assert.match(app.text(), /Aún no importado ni registrado/);
    await app.pressText('Pendiente'); await app.flush();
    assert.match(app.text(), /Aún no se han importado ni registrado datos para este día/);
    await app.pressText('Con sueño'); await app.flush();
    assert.match(app.text(), /Falta registrar: estrés percibido/);
    assert.doesNotMatch(app.text(), /no ha registrado sueño ni estrés/);
  } finally { app.dispose(); }
});

test('cálculo del cron sin entradas reales no se muestra como readiness registrado', async () => {
  const { app } = setup({ status: { ...initial, dataRecorded: false }, scores: { readinessScore: 99 } });
  try {
    app.render(); await app.flush();
    assert.match(app.text(), /Aún no importado/);
    assert.doesNotMatch(app.text(), /99/);
  } finally { app.dispose(); }
});

test('tarea legacy no importa ni usa token; limpieza desregistra la tarea anterior', async () => {
  const calls = [];
  let task;
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'react-native') return { Platform: { OS: 'android' } };
    if (request === 'expo-secure-store') return { deleteItemAsync: async (key) => calls.push(['delete', key]) };
    if (request === 'expo-task-manager') return {
      isTaskDefined: () => false,
      defineTask: (key, callback) => { task = callback; },
      isTaskRegisteredAsync: async () => true,
    };
    if (request === 'expo-background-task') return {
      BackgroundTaskResult: { Success: 'success' },
      unregisterTaskAsync: async (key) => calls.push(['unregister', key]),
    };
    if (request === './api' || request === './healthImport') throw new Error('La tarea no debe cargar salud ni API.');
    return original.call(this, request, parent, isMain);
  };
  let sync;
  try { delete require.cache[require.resolve('../healthSync.ts')]; sync = require('../healthSync.ts'); }
  finally { Module._load = original; }
  assert.equal(await task(), 'success');
  assert.equal(calls.length, 0);
  await sync.clearHealthSession();
  await sync.unregisterHealthBackgroundSync();
  assert.equal(calls.filter(([kind]) => kind === 'delete').length, 2);
  assert.deepEqual(calls.at(-1), ['unregister', sync.HEALTH_SYNC_TASK]);
  const appSource = fs.readFileSync(require.resolve('../App.tsx'), 'utf8');
  assert.doesNotMatch(appSource, /\b(?:importHealthData|syncHealthData|registerHealthBackgroundSync)\b/);
});
