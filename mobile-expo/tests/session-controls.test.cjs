const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mount } = require('./ui-harness.cjs');

test('la X accesible conserva el objetivo táctil de 48px y respeta disabled', () => {
  let dismissed = 0;
  const app = mount('../CloseButton.tsx', { onPress: () => dismissed++ });
  app.render();
  const close = app.nodes().find(node => node.props.accessibilityLabel === 'Cerrar');
  assert.equal(close.props.style.width, 48);
  assert.equal(close.props.style.height, 48);
  app.pressLabel('Cerrar');
  assert.equal(dismissed, 1);
  app.update({ disabled: true });
  assert.throws(() => app.pressLabel('Cerrar'), /habilitado/);
  assert.equal(dismissed, 1);
  app.dispose();
});

test('Más funciones ofrece la misma X funcional a todos los roles sin cambiar permisos', () => {
  for (const role of ['ATHLETE', 'COACH', 'CLUB', 'ADMIN', 'EXTERNAL_CLUB']) {
    let dismissed = 0;
    const app = mount('../MoreFunctions.tsx', { visible: true, role, onClose: () => dismissed++, onSelect() {} });
    app.render();
    app.pressLabel('Cerrar');
    assert.equal(dismissed, 1);
    assert.equal(app.text().includes('Panel Coach'), role === 'COACH');
    app.dispose();
  }
});

test('cerrar el perfil opcional no guarda datos', async () => {
  let skipped = 0;
  let saved = 0;
  const app = mount('../ProfileCompletionModal.tsx', { visible: true, onSkip: () => skipped++, onDone() {} }, { api: {
    fetchOwnAthleteProfile: async () => ({ clubId: '', gender: 'M', weightKg: 68, heightCm: 175 }),
    saveOwnAthleteProfile: async () => saved++,
  } });
  app.render(); await app.flush();
  app.pressLabel('Cerrar');
  assert.equal(skipped, 1);
  assert.equal(saved, 0);
  app.dispose();
});

test('logout central bloquea antes de borrar sesión; coach delega sin borrado anticipado', () => {
  const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const app = source('App.tsx');
  const handler = app.slice(app.indexOf('const handleLogout ='), app.indexOf('  if (!authenticatedUser)'));
  assert.match(handler, /isTrainingRunning \|\| scheduledWorkoutRunning \|\| hasActiveTraining\(\)/);
  assert.ok(handler.indexOf('return;') < handler.indexOf("setApiToken('')"));
  assert.match(app, /accessibilityLabel="Cerrar sesión" onPress=\{handleLogout\}/);
  const coach = source('TrainerApp.tsx');
  assert.match(coach, /if \(onLogout\) onLogout\(\);\s*else \{ setUser\(null\); setApiToken\(""\); \}/);
});
