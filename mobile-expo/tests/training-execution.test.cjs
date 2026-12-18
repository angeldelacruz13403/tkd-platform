const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename,
  });
  module._compile(outputText, filename);
};
const { startExecution, beginBlock, closeActiveBlock, sampleExecution, executionTelemetry, resumeExecution, attemptLabel } = require('../training-execution.ts');
const { trainingDocumentHtml } = require('../training-document.ts');
const plan = [
  { id: 'a', title: 'Patadas', durationMinutes: 1 },
  { id: 'b', title: 'Combate', durationMinutes: 2 },
  { id: 'c', title: 'Vuelta a la calma', durationMinutes: 1 },
];
const start = Date.parse('2026-11-10T12:00:00.000Z');

test('la duración NO avanza bloques ni termina sesión, aunque exceda el plan completo', () => {
  let state = startExecution('session', 'Entreno', plan, start);
  state = sampleExecution(state, 150, start + 3600000);
  const live = executionTelemetry(state, plan, start + 3600000);
  assert.equal(live.elapsedSeconds, 3600);
  assert.equal(live.blocks.length, 1);
  assert.equal(live.currentBlock.sourceBlockId, 'a');
  assert.equal(live.currentBlock.elapsedSeconds, 3600);
  assert.equal(live.currentBlock.completed, false);
  assert.equal(live.awaitingBlock, false);
  assert.equal(state.status, undefined);
});

test('selección errónea se cierra solo a sí misma, permite saltar y repetir con IDs independientes', () => {
  let state = startExecution('session', 'Entreno', plan, start);
  state = sampleExecution(state, 120, start + 5000);
  state = closeActiveBlock(state, start + 6000);
  const first = state.attempts[0];
  state = beginBlock(state, plan[2], start + 10000);
  state = sampleExecution(state, 180, start + 11000);
  const wrongId = state.activeAttemptId;
  state = closeActiveBlock(state, start + 12000);
  assert.equal(state.attempts.length, 2);
  assert.equal(state.attempts[1].id, wrongId);
  assert.equal(state.attempts[1].elapsedSeconds, 2);
  assert.equal(state.attempts[1].completed, true);
  assert.deepEqual(state.attempts[0], first);
  assert.equal(executionTelemetry(state, plan, start + 15000).awaitingBlock, true);
  state = beginBlock(state, plan[0], start + 20000);
  state = sampleExecution(state, 90, start + 21000);
  const repeated = state.attempts[2];
  assert.notEqual(repeated.id, first.id);
  assert.equal(repeated.sourceBlockId, 'a');
  assert.equal(repeated.attemptNumber, 2);
  assert.equal(repeated.repeated, true);
  assert.equal(repeated.avgBpm, 90);
  assert.equal(first.avgBpm, 120);
  assert.equal(state.bpmSeries[2].blockId, repeated.id);
  assert.equal(state.bpmSeries[1].blockId, wrongId);
  assert.equal(repeated.startedAt, new Date(start + 20000).toISOString());
});

test('elegir incluso el mismo bloque cierra el anterior y anexa, nunca sobrescribe intentos', () => {
  const first = startExecution('session', 'Entreno', plan, start);
  const id = first.activeAttemptId;
  const next = beginBlock(first, plan[0], start);
  assert.equal(next.attempts.length, 2);
  assert.notEqual(next.activeAttemptId, id);
  assert.equal(next.attempts[0].endedAt, new Date(start).toISOString());
  assert.equal(next.attempts[1].attemptNumber, 2);
  assert.equal(first.attempts[0].completed, false);
});

test('espera entre bloques mantiene PPM de sesión sin atribuirlos al intento cerrado', () => {
  let state = startExecution('session', 'Entreno', plan, start);
  state = sampleExecution(state, 100, start + 1000);
  state = closeActiveBlock(state, start + 2000);
  const closed = state.attempts[0];
  state = sampleExecution(state, 170, start + 3000);
  state = sampleExecution(state, 160, start + 9000);
  assert.deepEqual(state.attempts[0], closed);
  assert.equal(state.bpmSeries[1].blockId, undefined);
  assert.equal(state.bpmSeries[2].blockId, undefined);
  assert.equal(state.bpmSeries[1].bpm, 170);
  state = beginBlock(state, plan[1], start + 10000);
  state = sampleExecution(state, 130, start + 11000);
  assert.equal(state.attempts[1].avgBpm, 130);
  assert.equal(state.attempts[1].elapsedSeconds, 1);
  assert.equal(executionTelemetry(state, plan, start + 11000).elapsedSeconds, 11);
});

test('reanudación JSON conserva IDs, métricas, repeticiones, BPM y reloj absoluto', () => {
  let state = startExecution('session', 'Entreno', plan, start);
  state = sampleExecution(state, 123, start + 1000);
  state = beginBlock(state, plan[0], start + 2000);
  state = sampleExecution(state, 145, start + 3000);
  const saved = JSON.parse(JSON.stringify(executionTelemetry(state, plan, start + 4000)));
  const resumed = resumeExecution('session', 'Entreno', plan, saved, [], [], start + 10000);
  const live = executionTelemetry(resumed, plan, start + 11000);
  assert.equal(live.currentBlock.elapsedSeconds, 9);
  assert.equal(live.elapsedSeconds, 11);
  assert.equal(live.currentBlock.id, saved.currentBlock.id);
  assert.equal(live.currentBlock.attemptNumber, 2);
  assert.deepEqual(live.bpmSeries, saved.bpmSeries);
  assert.deepEqual(live.blocks[0], saved.blocks[0]);
  const closed = closeActiveBlock(resumed, start + 12000);
  const awaiting = executionTelemetry(closed, plan, start + 12000);
  const waitingResume = resumeExecution('session', 'Entreno', plan, awaiting, [], [], start + 20000);
  assert.equal(waitingResume.activeAttemptId, null);
  assert.deepEqual(waitingResume.attempts, awaiting.blocks);
  assert.equal(beginBlock(waitingResume, plan[0], start + 21000).attempts[2].attemptNumber, 3);
});

test('legacy sin campos de intento preserva datos e IDs del historial y curva', () => {
  const old = plan.map((block, index) => ({ ...block, elapsedSeconds: index === 0 ? 60 : index === 1 ? 15 : 0, avgBpm: index < 2 ? 140 : 0, maxBpm: 160, sampleCount: index < 2 ? 10 : 0, completed: index === 0 }));
  const samples = [{ time: 4, bpm: 130, blockId: 'a' }, { time: 65, bpm: 150, blockId: 'b' }];
  const saved = { sessionId: 'session', startedAt: new Date(start).toISOString(), elapsedSeconds: 75, trainingMode: 'Entreno', blocks: old, currentBlock: { ...old[1], index: 1 }, bpmSeries: samples };
  const resumed = resumeExecution('session', 'Entreno', plan, saved, [], [], start + 75000);
  assert.equal(resumed.activeAttemptId, 'b');
  assert.equal(resumed.attempts.length, 2);
  assert.deepEqual(resumed.attempts[0], old[0]);
  assert.deepEqual(resumed.bpmSeries, samples);
  const repeated = beginBlock(resumed, plan[0], start + 80000);
  assert.equal(repeated.attempts[2].attemptNumber, 2);
  assert.equal(repeated.attempts[2].sourceBlockId, 'a');
  assert.equal(repeated.attempts[0].id, 'a');
  assert.equal(attemptLabel(old[0]), 'Patadas');
});

test('guarda todos los segundos, deduplica refrescos y produce métricas enteras válidas para la API', () => {
  let state = startExecution('samples', 'Entreno', plan, start);
  for (const [second, bpm] of [[1, 120], [2, 121], [3, 123], [4, 150]]) {
    state = sampleExecution(state, bpm, start + second * 1000);
    state = sampleExecution(state, bpm, start + second * 1000 + 500);
  }
  assert.deepEqual(state.bpmSeries.map((point) => point.bpm), [120, 121, 123, 150]);
  assert.equal(state.attempts[0].sampleCount, 4);
  assert.equal(state.attempts[0].avgBpm, 129);
  const { normalizeBlockTelemetry } = require('../../admin-panel/lib/training-attempts.ts');
  assert.ok(normalizeBlockTelemetry(executionTelemetry(state, plan, start + 4000)), 'El servidor acepta las métricas producidas por Expo');
  for (const bpm of [0, 29, 251, 123.5, NaN]) assert.deepEqual(sampleExecution(state, bpm, start + 5000).bpmSeries, state.bpmSeries);
  const remote = executionTelemetry(state, plan, start + 4000);
  remote.bpmSeries = state.bpmSeries.slice(0, 2);
  const resumed = resumeExecution('samples', 'Entreno', plan, remote, [], state.bpmSeries, start + 5000);
  assert.deepEqual(resumed.bpmSeries, state.bpmSeries);
});

test('PDF distingue cada intento, IDs, tiempos reales y conserva legacy escapando HTML', () => {
  let state = startExecution('session', 'Entreno', plan, start);
  state = beginBlock(state, plan[0], start + 2000);
  state = closeActiveBlock(state, start + 5000);
  const html = trainingDocumentHtml({ title: '<Entreno>', blocks: plan, blockMetrics: state.attempts });
  for (const text of ['Intento 1', 'Intento 2 (repetido)', 'Resumen de ejecuciones y repeticiones', 'Tiempo real: 2 s', 'Tiempo real: 3 s', 'ID de ejecución:', state.attempts[0].id, state.attempts[1].id, '&lt;Entreno&gt;']) assert.ok(html.includes(text), text);
  assert.ok(trainingDocumentHtml({ blockMetrics: [{ ...state.attempts[0], sourceBlockId: undefined, attemptNumber: undefined, repeated: undefined }] }).includes('Patadas'));
});

test('reloj real: stop manual congela un intento; repetir NO completa el entrenamiento', async () => {
  let state = startExecution('real-session', 'Entreno', [{ ...plan[0], durationMinutes: 0.0001 }]);
  await new Promise((resolve) => setTimeout(resolve, 25));
  state = sampleExecution(state, 110);
  assert.equal(state.attempts[0].completed, false);
  state = closeActiveBlock(state);
  const first = JSON.stringify(state.attempts[0]);
  await new Promise((resolve) => setTimeout(resolve, 25));
  state = beginBlock(state, plan[0]);
  state = sampleExecution(state, 190);
  assert.equal(state.attempts.length, 2);
  assert.equal(JSON.stringify(state.attempts[0]), first);
  assert.equal(state.attempts[1].avgBpm, 190);
  assert.equal(state.attempts[1].completed, false);
  assert.equal(state.status, undefined);
});


test('cliente API transmite contrato vivo sin quitar IDs, repeticiones, awaitingBlock ni muestras sin bloque', async () => {
  const { streamLiveTelemetryToCloud } = require('../api.ts');
  const originalFetch = global.fetch;
  const sent = [];
  global.fetch = async (url, options) => { sent.push({ url, body: JSON.parse(options.body) }); return { ok: true, status: 200, json: async () => ({ success: true }) }; };
  try {
    let state = startExecution('session', 'Entreno', plan, start);
    state = beginBlock(state, plan[0], start + 1000);
    state = closeActiveBlock(state, start + 2000);
    state = sampleExecution(state, 150, start + 3000);
    const live = executionTelemetry(state, plan, start + 4000);
    assert.equal((await streamLiveTelemetryToCloud({ athleteId: 'athlete', currentBpm: 0, isTrainingRunning: true, blockTelemetry: live })).ok, true);
    assert.deepEqual(sent[0].body.blockTelemetry, live);
    assert.equal(sent[0].body.blockTelemetry.blocks.length, 2);
    assert.equal(sent[0].body.blockTelemetry.blocks[1].repeated, true);
    assert.equal(sent[0].body.blockTelemetry.awaitingBlock, true);
    assert.equal(sent[0].body.blockTelemetry.bpmSeries[0].blockId, undefined);
    await streamLiveTelemetryToCloud({ athleteId: 'athlete', currentBpm: 0, isTrainingRunning: false, blockTelemetry: null });
    assert.equal(sent[1].body.blockTelemetry, null);
  } finally { global.fetch = originalFetch; }
});


test('IDs nuevos nunca son IDs del plan y cada bloque numera sus propios intentos, incluido el accidental', () => {
  let state = startExecution('attempt-identities', 'Entreno', plan, start);
  state = closeActiveBlock(state, start + 500);
  state = beginBlock(state, plan[1], start + 1000);
  state = closeActiveBlock(state, start + 1500);
  state = beginBlock(state, plan[0], start + 2000);
  state = closeActiveBlock(state, start + 2500);
  assert.deepEqual(state.attempts.map((metric) => metric.sourceBlockId), ['a', 'b', 'a']);
  assert.deepEqual(state.attempts.map((metric) => metric.attemptNumber), [1, 1, 2]);
  assert.deepEqual(state.attempts.map((metric) => metric.repeated), [false, false, true]);
  assert.equal(new Set(state.attempts.map((metric) => metric.id)).size, 3);
  for (const metric of state.attempts) assert.ok(!plan.some((block) => block.id === metric.id));
  assert.equal(state.attempts[0].elapsedSeconds, 0, 'El intento accidental inicial se conserva incluso con cero segundos');
  assert.equal(state.attempts.length, 3, 'No se inventan ejecuciones para futuros bloques');
});


test('indice de intento A,B,A no consecutivo se conserva al reanudar; seleccion del plan resuelve A', () => {
  const { sourceBlockIndex } = require('../training-execution.ts');
  let state = startExecution('indices', 'Entreno', plan, start);
  state = sampleExecution(state, 110, start + 1000);
  state = beginBlock(state, plan[1], start + 2000);
  state = sampleExecution(state, 150, start + 3000);
  state = beginBlock(state, plan[0], start + 4000);
  state = sampleExecution(state, 130, start + 5000);
  const saved = JSON.parse(JSON.stringify(executionTelemetry(state, plan, start + 6000)));
  assert.equal(saved.currentBlock.index, 2);
  assert.equal(saved.blocks[saved.currentBlock.index].id, saved.currentBlock.id);
  assert.equal(sourceBlockIndex(saved.currentBlock, plan), 0);
  assert.equal(saved.currentBlock.attemptNumber, 2);
  assert.equal(saved.currentBlock.repeated, true);
  const resumed = resumeExecution('indices', 'Entreno', plan, saved, [], [], start + 10000);
  const live = executionTelemetry(resumed, plan, start + 11000);
  assert.equal(live.currentBlock.index, 2);
  assert.equal(live.blocks[2].id, saved.currentBlock.id);
  assert.equal(sourceBlockIndex(live.currentBlock, plan), 0);
  assert.equal(live.currentBlock.elapsedSeconds, 7);
  assert.deepEqual(live.blocks.slice(0, 2), saved.blocks.slice(0, 2));
  assert.deepEqual(live.bpmSeries, saved.bpmSeries);
});
