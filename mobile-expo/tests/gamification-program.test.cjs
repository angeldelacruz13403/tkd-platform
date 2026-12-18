require('./register-typescript.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { gamificationPath, manualPoints, guardianToken, gamificationRequestId } = require('../gamification-program.ts');

test('mes y alumno se envían explícitamente sin mezclar XP/entrenamiento', () => {
  assert.equal(gamificationPath('2026-12', 'niño & 1', 'club a'), 'gamification/program?month=2026-12&athleteId=ni%C3%B1o%20%26%201&clubId=club%20a');
  assert.throws(() => gamificationPath('2026-13'), /Mes no válido/);
  assert.equal(gamificationPath('2026-11'), 'gamification/program?month=2026-11');
});
test('el maestro concede/resta únicamente 1..10 enteros con motivo al restar', () => {
  assert.deepEqual(manualPoints('10', false, '', false), { points: 10, reason: '', notifyGuardians: false });
  assert.deepEqual(manualPoints('1', true, '  Respeta turnos  ', true), { points: -1, reason: 'Respeta turnos', notifyGuardians: true });
  for (const count of ['0', '11', '-1', '1.5', 'texto']) assert.throws(() => manualPoints(count, false, '', false), /1 y 10/);
  assert.throws(() => manualPoints('2', true, ' ', true), /motivo/);
  assert.throws(() => manualPoints('2', false, 'a'.repeat(1001), false), /1000/);
});
test('aviso es solo una opción para pérdida de puntos, no envío automático', () => {
  assert.equal(manualPoints('2', true, 'Motivo', false).notifyGuardians, false);
  assert.equal(manualPoints('2', false, 'Motivo', true).notifyGuardians, false);
});
test('vínculo familiar requiere token explícito, nunca email solo', () => {
  assert.equal(guardianToken(`https://tkdcore.vercel.app/guardian-consent?token=${'a'.repeat(64)}`), 'a'.repeat(64));
  assert.equal(guardianToken('b'.repeat(64)), 'b'.repeat(64));
  assert.throws(() => guardianToken('tutor@test.es'), /no válido/);
});
test('IDs de idempotencia tienen formato UUID y son diferentes entre movimientos', () => {
  const ids = Array.from({ length: 100 }, gamificationRequestId);
  assert.equal(new Set(ids).size, 100);
  assert.ok(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)));
});
test('ClubHub conserva su interfaz e integra componente independiente y estado servidor', () => {
  const hub = fs.readFileSync(require.resolve('../ClubHub.tsx'), 'utf8');
  const ui = fs.readFileSync(require.resolve('../GamificationProgram.tsx'), 'utf8');
  assert.match(hub, /<GamificationProgram athleteId=/);
  for (const value of ['data.canManage', 'data.family', 'batch-points', 'requestId', 'data.story.contracted', 'set-group-enabled', 'confirmConsent: confirmed', 'read-message', 'revoke-guardian']) assert.ok(ui.includes(value), value);
  assert.ok(!ui.includes('PARENT'));
});

test('lote móvil ofrece selección, límites, resumen y reintento con el mismo identificador',()=>{
 const ui=fs.readFileSync(require.resolve('../GamificationBatch.tsx'),'utf8');
 for(const value of ['selected','new Set','length:10','points<0&&!reason.trim()','Revisar resumen','Confirmar lote','pending.current','200','<CloseButton','Se sumarán']) assert.ok(ui.includes(value),value);
 assert.ok(!ui.includes('move-points'));
});
