const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./ui-harness.cjs');
const { defaultAdvancedTabata } = require('../advanced-tabata.ts');

const config = () => ({ ...defaultAdvancedTabata(2, 1, 2, 1, 0, 0), sound: false, cooldownSeconds: 0 });
const props = { visible: true, title: 'Entreno', modeLabel: 'Manual', currentBpm: 142, heartRateConnected: true, elapsedSeconds: 80, onClose() {} };
const button = (app, label) => {
  const node = app.nodes().find((node) => node.props.label === label && typeof node.props.onPress === 'function');
  assert.ok(node, `Control ${label}`);
  node.props.onPress();
};

test('inicio avanzado externo coloca un solo reloj debajo de las pulsaciones y conserva el cronometro', async () => {
  let completed = 0;
  const app = mount('../WorkoutSessionScreen.tsx', props);
  try {
    app.render();
    app.update({ sessionId: 'nueva-sesion', advancedRequest: { config: config(), requestId: 1, onComplete: () => completed++ } });
    const nodes = app.nodes();
    const bpm = nodes.findIndex((node) => node.props.accessibilityLabel === 'Frecuencia cardíaca 142 pulsaciones por minuto');
    const timer = nodes.findIndex((node) => node.props.testID === 'training-advanced-timer');
    assert.ok(bpm >= 0 && timer > bpm);
    const clocks = nodes.filter((node) => node.type === 'AdvancedTabata');
    assert.equal(clocks.length, 1);
    assert.equal(clocks[0].props.embedded, true);
    assert.equal(nodes.filter((node) => node.type === 'Modal').length, 1);
    assert.ok(!app.text().includes('Configura tus rondas'));
    clocks[0].props.onComplete(); await app.flush();
    assert.equal(completed, 1);
    app.update({ visible: false, currentBpm: 155, elapsedSeconds: 90 });
    assert.equal(app.nodes().find((node) => node.type === 'AdvancedTabata').props.key, clocks[0].props.key);
    assert.match(app.text(), /01:30/);
    app.update({ sessionId: 'otra-sesion', advancedRequest: null, visible: true });
    assert.equal(app.nodes().filter((node) => node.type === 'AdvancedTabata').length, 0);
  } finally { app.dispose(); }
});

test('editor del entrenamiento inicia integrado; terminar bloque lo retira sin finalizar el entreno', async () => {
  let blocksFinished = 0;
  let finished = 0;
  const advanced = config();
  const app = mount('../WorkoutSessionScreen.tsx', { ...props, scheduled: true, scheduledAttemptId: 'run-1', blocks: [{ id: 'a', title: 'Patadas', durationMinutes: 2, tabata: { workSeconds: 5, rounds: 2, blocks: 1, preparationSeconds: 0, exerciseRestSeconds: 0, roundRestSeconds: 1, advanced } }], onFinishBlock: () => blocksFinished++, onFinish: () => finished++ });
  try {
    app.render();
    app.pressText('Configuración avanzada'); await app.flush();
    const editor = app.nodes().find((node) => node.type === 'AdvancedTabata');
    assert.ok(!editor.props.embedded);
    editor.props.onStart(advanced); await app.flush();
    const timer = app.nodes().find((node) => node.type === 'AdvancedTabata');
    assert.equal(timer.props.embedded, true);
    timer.props.onComplete(); await app.flush();
    assert.equal(finished, 0);
    assert.equal(blocksFinished, 0);
    app.pressText('Terminar bloque'); await app.flush();
    assert.equal(blocksFinished, 1);
    assert.equal(finished, 0);
    assert.equal(app.nodes().filter((node) => node.type === 'AdvancedTabata').length, 0);
  } finally { app.dispose(); }
});

test('reloj integrado avanza, pausa, reanuda, salta, reinicia y completa sin modal ni cierre automatico', async () => {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  let completed = 0;
  const app = mount('../AdvancedTabata.tsx', { initial: config(), embedded: true, onSave() {}, onClose() { throw new Error('No debe cerrar'); }, onComplete: () => completed++ });
  try {
    app.render();
    assert.equal(app.nodes().filter((node) => node.type === 'Modal').length, 0);
    assert.match(app.text(), /00:02/);
    now += 1100;
    await new Promise((resolve) => setTimeout(resolve, 130)); await app.flush();
    assert.match(app.text(), /00:01/);
    button(app, 'Pausar'); await app.flush();
    const paused = app.text();
    now += 60000;
    await new Promise((resolve) => setTimeout(resolve, 130)); await app.flush();
    assert.equal(app.text(), paused);
    button(app, 'Reanudar'); await app.flush();
    button(app, 'Siguiente'); await app.flush();
    assert.match(app.text(), /Descanso/);
    button(app, 'Reiniciar'); await app.flush();
    assert.match(app.text(), /00:02/);
    now += 10000;
    await new Promise((resolve) => setTimeout(resolve, 130)); await app.flush();
    assert.equal(completed, 1);
    assert.match(app.text(), /RELOJ TERMINADO · ENTRENO ABIERTO/);
  } finally { app.dispose(); Date.now = originalNow; }
});

test('Iniciar entrenamiento en el editor entrega la configuracion a la sesion, sin otro reloj local', async () => {
  let started;
  const app = mount('../AdvancedTabata.tsx', { initial: config(), onClose() {}, onSave() {}, onStart: (value) => { started = value; } });
  try {
    app.render(); button(app, 'Iniciar entrenamiento'); await app.flush();
    assert.deepEqual(started, config());
    assert.ok(!app.nodes().some((node) => node.props.label === 'Pausar'));
  } finally { app.dispose(); }
});

test('la pestaña Tabata enruta el inicio avanzado y el reinicio posterior a la pantalla de entrenamiento', async () => {
  const started = [];
  const app = mount('../TabataTimer.tsx', { onStartAdvanced: (value) => started.push(value) });
  try {
    app.render(); app.pressText('Configuración avanzada'); await app.flush();
    const editor = app.nodes().find((node) => node.type === 'AdvancedTabata');
    editor.props.onSave(config());
    editor.props.onStart(config()); await app.flush();
    assert.deepEqual(started, [config()]);
    assert.ok(!app.nodes().some((node) => node.type === 'AdvancedTabata'));
    app.pressText('Iniciar Tabata'); await app.flush();
    assert.deepEqual(started, [config(), config()]);
  } finally { app.dispose(); }
});
