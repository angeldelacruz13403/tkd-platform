const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Use the project's TypeScript compiler; no device or additional test tooling.
require.extensions['.ts'] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  });
  module._compile(outputText, filename);
};
const engine = require('../advanced-tabata.ts');
const { isCompleteTabataConfig, validatePlanForPublishing } = require('../ai-workout.ts');
const { readSavedAdvanced, saveAdvancedBlock, assertAdvancedBlocksSaved } = require('../saved-tabata.ts');
const { updateTrainingInApi } = require('../api.ts');

const basic = { workSeconds: 20, rounds: 8, roundRestSeconds: 10, exerciseRestSeconds: 30, preparationSeconds: 0, blocks: 1 };
function advanced() {
  const c = engine.defaultAdvancedTabata(7, 3, 2, 2, 4, 12);
  c.blocks[0].name = 'Técnica';
  c.blocks[0].rounds[0].name = 'Dollyo';
  c.blocks[0].rounds[1].enabled = false;
  c.blockRestMode = 'stopwatch';
  c.cooldownMode = 'stopwatch';
  c.finalRoundRest = true;
  c.sound = false;
  return c;
}

test('programados e IA cargan el mismo advanced exacto, autoritativo y sin alias', () => {
  const timer = JSON.parse(JSON.stringify({ ...basic, advanced: advanced() }));
  const training = { blocks: [{ id: 'b1', tabata: timer }] };
  const plan = { sessions: [{ blocks: [{ exercises: [{ timer }] }] }] };
  const scheduled = readSavedAdvanced(training.blocks[0].tabata);
  const ai = readSavedAdvanced(plan.sessions[0].blocks[0].exercises[0].timer);
  assert.deepEqual(scheduled, timer.advanced);
  assert.deepEqual(ai, timer.advanced);
  assert.equal(engine.buildAdvancedSteps(scheduled).find((s) => s.phase === 'work').seconds, 7);
  scheduled.blocks[0].rounds[0].name = 'Local';
  assert.equal(timer.advanced.blocks[0].rounds[0].name, 'Dollyo');
  assert.equal(ai.blocks[0].rounds[0].name, 'Dollyo');
});

test('legado conserva campos obligatorios y blocks opcional 1..50', () => {
  const { blocks, ...legacy } = basic;
  assert.equal(readSavedAdvanced(legacy), null);
  assert.equal(isCompleteTabataConfig(legacy), true);
  assert.equal(isCompleteTabataConfig({ ...legacy, blocks: 50 }), true);
  for (const invalid of [0, 51, 1.5, '2', null]) assert.equal(isCompleteTabataConfig({ ...legacy, blocks: invalid }), false);
  const { workSeconds, ...missing } = legacy;
  assert.equal(isCompleteTabataConfig({ ...missing, advanced: advanced() }), false);
});

test('advanced mal formado nunca cae al básico ni se descarta', () => {
  for (const bad of [null, {}, [], { ...advanced(), sound: 1 }, { ...advanced(), cooldownMode: 'other' }, { ...advanced(), blocks: [null] }]) {
    assert.throws(() => readSavedAdvanced({ ...basic, advanced: bad }), /avanzado inválido/);
    assert.equal(isCompleteTabataConfig({ ...basic, advanced: bad }), false);
  }
  const c = advanced();
  c.blocks[0].rounds[0].enabled = 'true';
  assert.ok(engine.validateAdvancedTabata(c));
});

test('guardar advanced conserva básico, instrucciones y bloques ajenos sin mutar el origen', () => {
  const original = [{ id: 'b1', title: 'Técnica', instructions: 'Patadas', durationMinutes: 5, tabata: { ...basic } }, { id: 'b2', title: 'Otro', durationMinutes: 2 }];
  const c = advanced();
  const saved = saveAdvancedBlock(original, 'b1', c);
  assert.deepEqual(saved[0].tabata, { ...basic, advanced: c });
  assert.equal(original[0].tabata.advanced, undefined);
  assert.equal(saved[1], original[1]);
  assert.equal(saved[0].instructions, 'Patadas');
  c.blocks[0].name = 'Cambio local posterior';
  assert.equal(saved[0].tabata.advanced.blocks[0].name, 'Técnica');
  assert.throws(() => saveAdvancedBlock(original, 'missing', advanced()));
  assertAdvancedBlocksSaved(saved, JSON.parse(JSON.stringify(saved)));
  assert.throws(() => assertAdvancedBlocksSaved(saved, original), /no ha conservado/);
});

test('rechaza publicar IA si advanced es inválido aunque básico sea válido', () => {
  const plan = { schemaVersion: 2, sessions: [{ blocks: [{ repetitions: 1, instructions: 'Desarrollo detallado del ejercicio y correcciones específicas del entrenador.', exercises: [{ name: 'Patada', timer: { ...basic, advanced: advanced() } }] }] }] };
  assert.deepEqual(validatePlanForPublishing(plan), []);
  plan.sessions[0].blocks[0].exercises[0].timer.advanced.sound = 'no';
  assert.ok(validatePlanForPublishing(plan).length);
});

test('PUT guarda exclusivamente id y bloques, exige advanced en la respuesta y propaga errores', async () => {
  const originalFetch = global.fetch;
  const blocks = saveAdvancedBlock([{ id: 'b1', title: 'Técnica', durationMinutes: 5, tabata: basic }], 'b1', advanced());
  try {
    global.fetch = async (url, options) => {
      assert.match(url, /\/trainings$/);
      assert.equal(options.method, 'PUT');
      assert.deepEqual(JSON.parse(options.body), { id: 's1', blocks });
      return { ok: true, json: async () => ({ success: true, data: { id: 's1', blocks } }) };
    };
    await updateTrainingInApi({ id: 's1', blocks });
    global.fetch = async () => ({ ok: true, json: async () => ({ success: true, data: { blocks: [{ id: 'b1', tabata: basic }] } }) });
    await assert.rejects(updateTrainingInApi({ id: 's1', blocks }), /no ha conservado/);
    global.fetch = async () => ({ ok: false, json: async () => ({ error: 'Sin permisos' }) });
    await assert.rejects(updateTrainingInApi({ id: 's1', blocks }), /Sin permisos/);
    global.fetch = async () => { throw new Error('No debe enviar datos inválidos'); };
    await assert.rejects(updateTrainingInApi({ id: 's1', blocks: [{ ...blocks[0], tabata: { ...basic, advanced: null } }] }), /avanzado inválido/);
    await assert.rejects(updateTrainingInApi({ id: 's1', blocks: [{ ...blocks[0], tabata: { advanced: advanced() } }] }), /básicos obligatorios/);
  } finally { global.fetch = originalFetch; }
});

test('pausa, avance y reinicio del motor no alteran configuración serializada', () => {
  const timer = { ...basic, advanced: advanced() };
  const before = JSON.stringify(timer);
  const steps = engine.buildAdvancedSteps(readSavedAdvanced(timer));
  let clock = engine.advanceAdvancedClock(steps, { ...engine.readyAdvancedClock(), running: true }, 16000);
  clock = engine.skipAdvancedStep(steps, { ...clock, running: false });
  engine.advanceAdvancedClock(steps, clock, 1000);
  engine.readyAdvancedClock();
  assert.equal(JSON.stringify(timer), before);
});
