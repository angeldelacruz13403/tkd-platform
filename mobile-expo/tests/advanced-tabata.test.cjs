const { test } = require('node:test');
const assert = require('node:assert/strict');
const { defaultAdvancedTabata, validateAdvancedTabata, buildAdvancedSteps, readyAdvancedClock, advanceAdvancedClock, skipAdvancedStep } = require('../advanced-tabata.ts');

function config() {
  const c = defaultAdvancedTabata(2, 1, 2, 2, 1, 3);
  c.cooldownSeconds = 2;
  return c;
}

test('preparación por Tabata, series, descanso entre Tabatas y vuelta a la calma', () => {
  const steps = buildAdvancedSteps(config());
  assert.deepEqual(steps.map((s) => s.phase), ['preparation', 'work', 'rest', 'work', 'block-rest', 'preparation', 'work', 'rest', 'work', 'cooldown']);
  assert.equal(steps.reduce((n, s) => n + s.seconds, 0), 17);
  const done = advanceAdvancedClock(steps, { ...readyAdvancedClock(), running: true }, 20000);
  assert.equal(done.index, steps.length);
  assert.equal(done.elapsedMs, 17000);
  assert.equal(done.running, false);
});

test('cada serie conserva sus tiempos, nombre y estado de activación', () => {
  const c = config();
  c.blocks[0].rounds[0] = { name: 'Dollyo', workSeconds: 7, restSeconds: 4, enabled: true };
  c.blocks[0].rounds[1].enabled = false;
  const works = buildAdvancedSteps(c).filter((s) => s.phase === 'work');
  assert.equal(works.length, 3);
  assert.equal(works[0].label, 'Dollyo');
  assert.equal(works[0].seconds, 7);
});

test('cronómetros manuales no avanzan solos y pausa no consume tiempo', () => {
  const c = defaultAdvancedTabata(1, 0, 1, 2, 0, 0);
  c.blockRestMode = 'stopwatch';
  c.cooldownMode = 'stopwatch';
  const steps = buildAdvancedSteps(c);
  let clock = advanceAdvancedClock(steps, { ...readyAdvancedClock(), running: true }, 5000);
  assert.equal(steps[clock.index].phase, 'block-rest');
  assert.equal(clock.phaseElapsedMs, 4000);
  clock = { ...clock, running: false };
  assert.deepEqual(advanceAdvancedClock(steps, clock, 9000), clock);
  clock = skipAdvancedStep(steps, clock);
  assert.equal(clock.running, false);
  clock = advanceAdvancedClock(steps, { ...clock, running: true }, 2000);
  assert.equal(steps[clock.index].phase, 'cooldown');
  assert.equal(clock.phaseElapsedMs, 1000);
  assert.equal(skipAdvancedStep(steps, clock).running, false);
});

test('descansos cero se omiten y descanso final es opcional', () => {
  const c = defaultAdvancedTabata(1, 0, 2, 1, 0, 0);
  assert.equal(buildAdvancedSteps(c).length, 2);
  c.finalRoundRest = true;
  c.blocks[0].rounds[1].restSeconds = 3;
  assert.equal(buildAdvancedSteps(c).at(-1).phase, 'rest');
});

test('rechaza valores fuera de rango y bloques sin series activas', () => {
  const c = config();
  c.blocks[0].rounds[0].workSeconds = NaN;
  assert.ok(validateAdvancedTabata(c));
  c.blocks[0].rounds[0].workSeconds = 3601;
  assert.throws(() => buildAdvancedSteps(c));
  c.blocks[0].rounds[0].workSeconds = 1;
  c.blocks[0].rounds.forEach((s) => s.enabled = false);
  assert.ok(validateAdvancedTabata(c));
});
