const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sharedClock, sharedTimerSeconds, serverClockOffset } = require('../synchronized-tabata.ts');
const { mount } = require('./ui-harness.cjs');
const { startExecution, beginBlock, executionTelemetry } = require('../training-execution.ts');
const snapshot = (now = Date.now()) => ({ steps: [{ label: 'Trabajo', seconds: 5, manual: false, block: 0, round: 0, work: true }, { label: 'Descanso manual', seconds: 0, manual: true, block: 0, round: 0, work: false }], clock: { index: 0, phaseMs: 0, elapsedMs: 0, running: true }, updatedAt: new Date(now).toISOString() });
const blocks = [{ id: 'a', title: 'Patadas', durationMinutes: 1 }, { id: 'b', title: 'Combate', durationMinutes: 1 }];
const today = () => new Date().toLocaleDateString('en-CA');

test('descuenta cuatro segundos de trabajo servidor sin desfasar dos segundos el Tabata', () => {
  const sent = Date.parse('2026-11-14T10:00:00Z');
  const offset = serverClockOffset(new Date(sent + 64100).toISOString(), new Date(sent + 60100).toISOString(), sent, sent + 4200);
  assert.equal(offset, 60000);
  assert.equal(sharedClock({ ...snapshot(sent + 63000), serverOffsetMs: offset }, sent + 4200).elapsedMs, 1200);
});

test('reloj remoto recupera segundos, compensa desfase, pausa y conserva fase manual', () => {
  const began = Date.parse('2026-11-14T10:00:00Z');
  const state = snapshot(began);
  assert.equal(sharedTimerSeconds(state, began + 1), 5);
  assert.equal(sharedTimerSeconds(state, began + 1500), 4);
  assert.deepEqual(sharedClock(state, began + 3600000), { index: 1, phaseMs: 3595000, elapsedMs: 3600000, running: true });
  assert.equal(sharedTimerSeconds({ ...state, serverOffsetMs: 60000 }, began - 60000 + 1500), 4);
  assert.deepEqual(sharedClock({ ...state, clock: { ...state.clock, running: false, phaseMs: 2000, elapsedMs: 2000 } }, began + 3600000), { index: 0, phaseMs: 2000, elapsedMs: 2000, running: false });
});

test('autoadopta una sesión del ordenador y aplica el nuevo bloque y Tabata antes de 1,5 s sin abrir otra sesión', async () => {
  const now = Date.now();
  let execution = startExecution('remote', 'Clase', blocks, now - 1000);
  let remote = { ...executionTelemetry(execution, blocks), synchronizedTabata: snapshot(now) };
  let local; let opened = 0; const writes = [];
  const session = { id: 'remote', title: 'Clase', athleteId: 'own', date: today(), status: 'IN_PROGRESS', blocks };
  const app = mount('../UpcomingTrainings.tsx', { athleteId: 'own', visible: true, currentBpm: 145, isConnected: true, finishBlockRequest: 0, selectBlockRequest: null, finishWorkoutRequest: 0, onWorkoutChange: (value) => { if (value) opened++; }, onBlockTelemetryChange: (value) => { local = value; }, onRunningChange() {}, onOpenWorkout() {}, onCompleted() {} }, { api: { fetchApi: async (path, options) => { if (options) writes.push(JSON.parse(options.body)); return { success: true, data: path === 'trainings' ? [session] : [{ athleteId: 'own', blockTelemetry: remote }], timestamp: new Date().toISOString() }; }, streamLiveTelemetryToCloud: async () => ({ ok: true }) } });
  try {
    app.render(); await app.flush();
    assert.equal(opened, 1); assert.equal(local.currentBlock.id, remote.currentBlock.id); assert.equal(local.synchronizedTabata.steps[0].label, 'Trabajo');
    execution = beginBlock(execution, blocks[1], Date.now()); remote = { ...executionTelemetry(execution, blocks), synchronizedTabata: snapshot() };
    const switchedAt = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 1100)); await app.flush();
    assert.equal(local.currentBlock.id, remote.currentBlock.id);
    assert.equal(local.currentBlock.sourceBlockId, 'b');
    assert.equal(opened, 1); assert.equal(writes.length, 0);
    assert.ok(Date.now() - switchedAt < 1500, 'fixture local: detección inferior a 1,5 s');
  } finally { app.dispose(); }
});

test('la pantalla de entreno reduce margen y pulso en móvil pequeño y limita el ancho en tablet', () => {
  for (const [width, height] of [[320, 568], [390, 844], [800, 1280], [1280, 800]]) {
    const app = mount('../WorkoutSessionScreen.tsx', { visible: true, title: 'Entreno', modeLabel: 'Programado', currentBpm: 180, heartRateConnected: true, elapsedSeconds: 80, blocks, scheduled: true, sessionId: 's', scheduledAttemptId: 'attempt', onClose() {} }, { dimensions: { width, height, scale: 1, fontScale: 1 } });
    try {
      app.render();
      const scroll = app.nodes().find((node) => node.type === 'ScrollView');
      assert.equal(scroll.props.contentContainerStyle.width, '100%');
      assert.equal(scroll.props.contentContainerStyle.maxWidth, 1000);
      assert.equal(scroll.props.contentContainerStyle.padding, width < 380 || height < 600 ? 10 : 18);
      const bpm = app.nodes().find((node) => node.props.accessibilityLabel === 'Frecuencia cardíaca 180 pulsaciones por minuto');
      assert.equal(bpm.props.adjustsFontSizeToFit, true);
      assert.equal(bpm.props.style.fontSize, width < 380 || height < 600 ? 52 : 76);
    } finally { app.dispose(); }
  }
});
