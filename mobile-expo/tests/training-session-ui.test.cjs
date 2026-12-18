const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { mount } = require('./ui-harness.cjs');

const plan = [{ id: 'a', title: 'Patadas', durationMinutes: 1 }, { id: 'b', title: 'Combate', durationMinutes: 1 }];
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };

test('Upcoming: reloj real supera duración, terminar solo bloque, repetir, completar únicamente por petición explícita', async () => {
  const base = Date.now();
  const originalNow = Date.now;
  let advance = 0;
  Date.now = () => originalNow() + advance;
  const session = { id: 's', athleteId: 'athlete', title: 'Sesión', date: today(), durationMinutes: 2, status: 'SCHEDULED', type: 'TRAINING', blocks: plan };
  const writes = [];
  let latest;
  let running = false;
  let completed = 0;
  const api = { fetchApi: async (path, options) => {
    if (options) { const body = JSON.parse(options.body); writes.push(body); Object.assign(session, body); return { data: session }; }
    return { data: path === 'trainings' ? [session] : [] };
  }, streamLiveTelemetryToCloud: async () => ({ ok: true }) };
  const app = mount('../UpcomingTrainings.tsx', {
    athleteId: 'athlete', currentBpm: 120, isConnected: true, visible: true,
    finishBlockRequest: 0, selectBlockRequest: null, finishWorkoutRequest: 0,
    onRunningChange: (value) => { running = value; }, onBlockTelemetryChange: (value) => { latest = value; },
    onWorkoutChange() {}, onOpenWorkout() {}, onCompleted: () => { completed++; },
  }, { api });
  try {
    app.render(); await app.flush(); app.pressText('Iniciar entrenamiento de hoy'); await app.flush();
    assert.equal(running, true);
    assert.equal(latest.blocks.length, 1);
    const firstId = latest.currentBlock.id;
    // El callback real del sampler usa Date.now, no un contador de ticks.
    advance = 3600000;
    await new Promise((resolve) => setTimeout(resolve, 1100)); await app.flush();
    assert.ok(latest.elapsedSeconds >= 3600);
    assert.match(app.text(), /60:0[0-9]/);
    assert.match(app.text(), /transcurridos/);
    assert.equal(latest.currentBlock.id, firstId);
    assert.equal(latest.currentBlock.completed, false);
    assert.equal(writes.filter((body) => body.status === 'COMPLETED').length, 0);
    app.update({ selectBlockRequest: { index: 1, requestId: 1 } }); await app.flush();
    const wrongId = latest.currentBlock.id;
    app.update({ finishBlockRequest: 1 }); await app.flush();
    assert.equal(latest.awaitingBlock, true);
    assert.equal(latest.blocks.length, 2);
    assert.equal(latest.blocks[1].id, wrongId);
    assert.equal(latest.blocks[1].completed, true);
    assert.equal(running, true);
    assert.equal(completed, 0);
    app.update({ selectBlockRequest: { index: 0, requestId: 2 } }); await app.flush();
    assert.equal(latest.blocks.length, 3);
    assert.equal(latest.currentBlock.attemptNumber, 2);
    assert.notEqual(latest.currentBlock.id, firstId);
    assert.equal(latest.currentBlock.repeated, true);
    app.update({ finishWorkoutRequest: 1 }); await app.flush();
    assert.equal(completed, 1);
    assert.equal(running, false);
    const saved = writes.find((body) => body.status === 'COMPLETED');
    assert.equal(saved.blockMetrics.length, 3);
    assert.equal(saved.blockMetrics[2].completed, true);
    assert.ok(saved.blockMetrics[2].endedAt);
    assert.ok(Date.now() >= base);
  } finally { app.dispose(); Date.now = originalNow; }
});

test('pantalla: elegir realmente notifica selección; terminar no arranca siguiente; finalizar está disponible programado', async () => {
  const selected = [];
  let stops = 0;
  let finishes = 0;
  let confirm;
  const app = mount('../WorkoutSessionScreen.tsx', {
    visible: true, title: 'Entreno', modeLabel: 'Programado', currentBpm: 150, heartRateConnected: true, elapsedSeconds: 30,
    blocks: plan, scheduled: true, scheduledBlockIndex: 0, scheduledBlockCompleted: false, scheduledAwaitingBlock: false, scheduledAttemptId: 'attempt-a',
    onClose() {}, onSelectBlock: (index) => selected.push(index), onFinishBlock: () => stops++, onFinish: () => finishes++,
  }, { alert: (...args) => { confirm = args[2]; } });
  try {
    app.render();
    assert.equal(app.nodes().find((node) => node.props.accessibilityLabel === 'Tiempo de entrenamiento transcurrido').props.children.join(''), '00:30');
    app.update({ elapsedSeconds: 145 });
    assert.equal(app.nodes().find((node) => node.props.accessibilityLabel === 'Tiempo de entrenamiento transcurrido').props.children.join(''), '02:25');
    app.pressText('2. '); assert.deepEqual(selected, [1]);
    app.update({ scheduledBlockIndex: 1, scheduledAttemptId: 'attempt-b' });
    app.pressText('Terminar bloque'); await app.flush();
    assert.equal(stops, 1);
    assert.deepEqual(selected, [1]);
    app.update({ scheduledAwaitingBlock: true, scheduledBlockCompleted: true });
    app.pressText('Reactivar / repetir bloque'); await app.flush();
    assert.deepEqual(selected, [1, 1]);
    assert.equal(finishes, 0);
    app.pressText('Finalizar entreno');
    confirm.find((button) => button.text === 'Finalizar').onPress();
    assert.equal(finishes, 1);
  } finally { app.dispose(); }
});

test('integración App enruta Finalizar programado y selección a Upcoming, sin iniciar un entreno manual', () => {
  const source = fs.readFileSync(require.resolve('../App.tsx'), 'utf8');
  assert.match(source, /onFinish=\{scheduledWorkout \? \(\) => setFinishScheduledWorkoutRequest/);
  assert.match(source, /onSelectBlock=\{scheduledWorkout \? \(index\) => setSelectScheduledBlockRequest/);
  assert.match(source, /finishWorkoutRequest=\{finishScheduledWorkoutRequest\}/);
  assert.match(source, /scheduledAwaitingBlock=\{scheduledAwaitingBlock\}/);
});


test('fin del reloj Tabata no cierra bloque ni sesion persistida', async () => {
  const originalNow = Date.now;
  let advance = 0;
  Date.now = () => originalNow() + advance;
  let stops = 0;
  let finishes = 0;
  const blocks = [{ ...plan[0], tabata: { workSeconds: 5, rounds: 1, blocks: 1, roundRestSeconds: 0, exerciseRestSeconds: 0, preparationSeconds: 0 } }];
  const app = mount('../WorkoutSessionScreen.tsx', {
    visible: true, title: 'Entreno', modeLabel: 'Programado', currentBpm: 120, heartRateConnected: true, elapsedSeconds: 0,
    blocks, scheduled: true, scheduledAttemptId: 'live-attempt', onClose() {}, onFinish: () => finishes++, onFinishBlock: () => stops++,
  });
  try {
    app.render(); app.pressText('Iniciar Tabata'); await app.flush();
    advance = 6000;
    await new Promise((resolve) => setTimeout(resolve, 250)); await app.flush();
    assert.equal(stops, 0); assert.equal(finishes, 0);
    assert.ok(app.nodes().some((node) => node.type === 'Text' && node.props.children.includes('TEMPORIZADOR TERMINADO')));
    app.pressText('Terminar bloque'); await app.flush(); assert.equal(stops, 1); assert.equal(finishes, 0);
  } finally { app.dispose(); Date.now = originalNow; }
});

test('runner coach no finaliza por reloj, repite sin sobrescribir y persiste solo al finalizar', async () => {
  const originalNow = Date.now;
  let advance = 0;
  Date.now = () => originalNow() + advance;
  const session = { id: 'coach-session', athleteId: 'athlete', title: 'Entreno coach', date: today(), durationMinutes: 2, status: 'SCHEDULED', blocks: plan };
  const writes = [];
  const snapshots = [];
  let confirmation;
  const api = {
    fetchApi: async (path, options) => {
      if (options) { const body = JSON.parse(options.body); writes.push(body); if (body.blockTelemetry) snapshots.push({ blockTelemetry: body.blockTelemetry }); Object.assign(session, body); return { data: session }; }
      return { data: path === 'trainings' ? [session] : [] };
    },
    streamLiveTelemetryToCloud: async (body) => { snapshots.push(body); return { ok: true }; },
  };
  const app = mount('../TrainingRunner.tsx', { sessions: [session], onChanged() {} }, { api, alert: (...args) => { confirmation = args[2]; } });
  try {
    app.render(); app.pressText('Iniciar entreno'); await app.flush();
    assert.ok(snapshots.some((sample) => sample.blockTelemetry?.blocks.length === 1));
    advance = 3600000;
    await new Promise((resolve) => setTimeout(resolve, 1100)); await app.flush();
    assert.equal(writes.filter((body) => body.status === 'COMPLETED').length, 0);
    app.pressText('Terminar bloque'); await app.flush();
    assert.equal(snapshots.at(-1).blockTelemetry.awaitingBlock, true);
    app.pressText('1. Patadas'); await app.flush();
    assert.equal(snapshots.at(-1).blockTelemetry.blocks.length, 2);
    assert.equal(snapshots.at(-1).blockTelemetry.currentBlock.attemptNumber, 2);
    app.pressText('Finalizar entreno');
    await confirmation.find((button) => button.text === 'Finalizar').onPress(); await app.flush();
    const saved = writes.find((body) => body.status === 'COMPLETED');
    assert.equal(saved.blockMetrics.length, 2);
    assert.ok(saved.blockMetrics.every((block) => block.completed));
    assert.notEqual(saved.blockMetrics[0].id, saved.blockMetrics[1].id);
    assert.equal(snapshots.at(-1).blockTelemetry, null);
  } finally { app.dispose(); Date.now = originalNow; }
});

test('coach observa estado atleta y finaliza con el ultimo snapshot sin perder intentos o PPM', async () => {
  const { startExecution, beginBlock, sampleExecution, executionTelemetry } = require('../training-execution.ts');
  const start = Date.now() - 15000;
  let state = startExecution('observed', 'Entreno atleta', plan, start);
  state = sampleExecution(state, 120, start + 1000);
  let live = executionTelemetry(state, plan);
  const session = { id: 'observed', athleteId: 'athlete', title: 'Entreno atleta', status: 'IN_PROGRESS', date: today(), blocks: plan };
  const writes = [];
  let confirmation;
  const api = {
    fetchApi: async (path, options) => {
      if (options) { const body = JSON.parse(options.body); writes.push(body); Object.assign(session, body); return { data: session }; }
      return { data: path === 'trainings' ? [session] : [{ athleteId: 'athlete', blockTelemetry: live }] };
    },
    streamLiveTelemetryToCloud: async () => ({ ok: true }),
  };
  const app = mount('../TrainingRunner.tsx', { sessions: [session], onChanged() {} }, { api, alert: (...args) => { confirmation = args[2]; } });
  try {
    app.render(); app.pressText('Reanudar'); await app.flush();
    assert.equal(writes.length, 0, 'Reanudar no reinicia ni escribe estado IN_PROGRESS');
    state = beginBlock(state, plan[0], start + 5000);
    state = sampleExecution(state, 175, start + 10000);
    live = executionTelemetry(state, plan);
    app.pressText('Finalizar entreno');
    await confirmation.find((button) => button.text === 'Finalizar').onPress(); await app.flush();
    assert.equal(writes[0].blockMetrics.length, 2);
    assert.equal(writes[0].blockMetrics[1].avgBpm, 175);
    assert.equal(writes[0].blockMetrics[1].attemptNumber, 2);
    assert.deepEqual(writes[0].bpmSeries, live.bpmSeries);
  } finally { app.dispose(); }
});


test('retorno de segundo plano: catch-up conserva activo/awaiting sin autosave completed', async () => {
  const { startExecution, closeActiveBlock, executionTelemetry } = require('../training-execution.ts');
  const originalNow = Date.now;
  let advance = 0;
  Date.now = () => originalNow() + advance;
  const began = Date.now() - 15000;
  const session = { id: 'foreground', athleteId: 'athlete', title: 'Retour', date: today(), durationMinutes: 2, status: 'IN_PROGRESS', blocks: plan };
  let saved = executionTelemetry(startExecution(session.id, session.title, plan, began), plan);
  let live;
  let onState;
  let running = false;
  let completed = 0;
  const writes = [];
  const api = { fetchApi: async (path, options) => {
    if (options) { const body = JSON.parse(options.body); writes.push(body); if (body.blockTelemetry) saved = body.blockTelemetry; return { data: session }; }
    return { data: path === 'trainings' ? [session] : [{ athleteId: 'athlete', blockTelemetry: saved }] };
  }, streamLiveTelemetryToCloud: async () => ({ ok: true }) };
  const app = mount('../UpcomingTrainings.tsx', {
    athleteId: 'athlete', currentBpm: 120, isConnected: true, visible: true,
    finishBlockRequest: 0, selectBlockRequest: null, finishWorkoutRequest: 0,
    onRunningChange: (value) => { running = value; }, onBlockTelemetryChange: (value) => { live = value; },
    onWorkoutChange() {}, onOpenWorkout() {}, onCompleted: () => completed++,
  }, { api, onAppStateListener: (listener) => { onState = listener; } });
  try {
    app.render(); await app.flush();
    const firstId = live.currentBlock.id;
    onState('background'); app.update({ visible: false }); await app.flush();
    advance = 7200000;
    onState('active'); await app.flush();
    assert.ok(live.elapsedSeconds >= 7215);
    assert.equal(live.currentBlock.id, firstId);
    assert.equal(live.currentBlock.completed, false);
    assert.equal(completed, 0); assert.equal(writes.length, 0); assert.equal(running, true);
    app.update({ finishBlockRequest: 1 }); await app.flush();
    const closed = JSON.stringify(live.blocks[0]);
    onState('background'); advance = 10800000; onState('active'); await app.flush();
    assert.equal(live.awaitingBlock, true);
    assert.equal(JSON.stringify(live.blocks[0]), closed);
    assert.equal(live.bpmSeries.at(-1).blockId, undefined);
    assert.equal(live.bpmSeries.at(-1).bpm, 120);
    app.update({ selectBlockRequest: { index: 0, requestId: 1 } }); await app.flush();
    assert.equal(live.blocks.length, 2);
    assert.equal(live.currentBlock.repeated, true);
    assert.equal(live.currentBlock.attemptNumber, 2);
    assert.equal(JSON.stringify(live.blocks[0]), closed);
    assert.equal(writes.filter((body) => body.status === 'COMPLETED').length, 0);
    assert.equal(writes.filter((body) => body.status === 'IN_PROGRESS').length, 2);
    // Un cierre remoto comprobado al volver no emite COMPLETED ni resucita la sesi?n local.
    session.status = 'COMPLETED'; onState('active'); await app.flush();
    assert.equal(live, null); assert.equal(running, false); assert.equal(completed, 1);
    session.status = 'IN_PROGRESS'; // Una respuesta antigua no puede rehidratar una sesion ya cerrada.
    onState('active'); await app.flush();
    assert.equal(live, null); assert.equal(writes.length, 3);
    const finalSamples = writes.at(-1);
    assert.equal(finalSamples.operation, 'final-samples');
    assert.equal(finalSamples.id, session.id);
    assert.ok(finalSamples.bpmSeries.length > 0);
    assert.equal(finalSamples.status, undefined);
  } finally { app.dispose(); Date.now = originalNow; }
});


test('cierre remoto reintenta las últimas PPM antes de descartar el estado, en alumno y coach', async () => {
  const { startExecution, executionTelemetry } = require('../training-execution.ts');
  for (const coach of [false, true]) {
    const session = { id: `closed-${coach}`, athleteId: 'athlete', title: 'Remoto', date: today(), durationMinutes: 2, status: 'IN_PROGRESS', blocks: plan };
    const initial = startExecution(session.id, session.title, plan);
    initial.bpmSeries.push({ time: 0, bpm: 137, blockId: initial.activeAttemptId });
    const saved = executionTelemetry(initial, plan);
    let fail = true; let changes = 0; let onState; let latest;
    const writes = [];
    const api = {
      fetchApi: async (path, options) => {
        if (!options) return { data: path === 'trainings' ? [session] : [{ athleteId: 'athlete', blockTelemetry: saved }] };
        const body = JSON.parse(options.body); writes.push(body);
        assert.equal(body.operation, 'final-samples');
        if (fail) throw new Error('Error guardando las últimas PPM');
        return { data: session };
      },
      streamLiveTelemetryToCloud: async () => ({ ok: true }),
    };
    const app = coach ? mount('../TrainingRunner.tsx', { sessions: [session], onChanged: () => changes++ }, { api }) : mount('../UpcomingTrainings.tsx', {
      athleteId: 'athlete', currentBpm: 120, isConnected: true, visible: true,
      finishBlockRequest: 0, selectBlockRequest: null, finishWorkoutRequest: 0,
      onRunningChange() {}, onBlockTelemetryChange: (value) => { latest = value; }, onWorkoutChange() {}, onOpenWorkout() {}, onCompleted: () => changes++,
    }, { api, onAppStateListener: (listener) => { onState = listener; } });
    try {
      app.render(); await app.flush();
      if (coach) { app.pressText('Reanudar'); await app.flush(); changes = 0; }
      session.status = 'COMPLETED';
      if (coach) await new Promise((resolve) => setTimeout(resolve, 1100)); else onState('active');
      await app.flush();
      assert.equal(changes, 0);
      assert.match(app.text(), /Error guardando las últimas PPM/);
      assert.ok(writes[0].bpmSeries.some((point) => point.bpm === 137));
      if (!coach) assert.notEqual(latest, null);
      fail = false;
      if (coach) await new Promise((resolve) => setTimeout(resolve, 1100)); else onState('active');
      await app.flush();
      assert.equal(changes, 1);
      assert.equal(writes.at(-1).id, session.id);
      assert.equal(writes.at(-1).status, undefined);
      assert.ok(writes.at(-1).bpmSeries.some((point) => point.bpm === 137));
      if (!coach) assert.equal(latest, null);
    } finally { app.dispose(); }
  }
});

test('inicio adopta primer intento backend sin duplicarlo en atleta ni coach', async () => {
  const { startExecution, executionTelemetry } = require('../training-execution.ts');
  for (const coach of [false, true]) {
    const session = { id: `server-start-${coach}`, athleteId: 'athlete', title: 'Inicio servidor', date: today(), durationMinutes: 2, status: 'SCHEDULED', blocks: plan };
    let saved;
    let latest;
    const published = [];
    const api = {
      fetchApi: async (path, options) => {
        if (options) {
          const body = JSON.parse(options.body);
          Object.assign(session, body);
          if (body.blockTelemetry) { published.push({ blockTelemetry: body.blockTelemetry }); saved = body.blockTelemetry; }
          else { saved = executionTelemetry(startExecution(session.id, session.title, plan), plan); saved.blocks[0].id = 'backend-uuid'; saved.currentBlock.id = 'backend-uuid'; }
          return { data: session };
        }
        return { data: path === 'trainings' ? [session] : saved ? [{ athleteId: 'athlete', blockTelemetry: saved }] : [] };
      },
      streamLiveTelemetryToCloud: async (sample) => { published.push(sample); return { ok: true }; },
    };
    const app = coach ? mount('../TrainingRunner.tsx', { sessions: [session], onChanged() {} }, { api }) : mount('../UpcomingTrainings.tsx', {
      athleteId: 'athlete', currentBpm: 120, isConnected: true, visible: true,
      finishBlockRequest: 0, selectBlockRequest: null, finishWorkoutRequest: 0,
      onRunningChange() {}, onBlockTelemetryChange: (value) => { latest = value; }, onWorkoutChange() {}, onOpenWorkout() {}, onCompleted() {},
    }, { api });
    try {
      app.render(); await app.flush(); app.pressText(coach ? 'Iniciar entreno' : 'Iniciar entrenamiento de hoy'); await app.flush();
      const live = coach ? published.at(-1).blockTelemetry : latest;
      assert.equal(live.blocks.length, 1);
      assert.equal(live.currentBlock.id, 'backend-uuid');
      assert.equal(live.currentBlock.attemptNumber, 1);
      assert.equal(live.currentBlock.repeated, false);
    } finally { app.dispose(); }
  }
});
