const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./ui-harness.cjs');

for (const contracted of [true, false]) {
  for (const admin of [true, false]) {
    test(`historia separada de puntos: contrato=${contracted}, ADMIN=${admin}`, async () => {
      const writes = [];
      const data = { clubId: 'club', canManage: true, canContractStory: admin, story: { contracted, enabled: true, title: 'Aventura', content: 'Contenido privado' }, reward: 'Medalla', participants: [], groups: [], ranking: [], ledger: [], messages: [], guardianLinks: [] };
      const app = mount('../GamificationProgram.tsx', {}, { api: { fetchApi: async (path, options) => {
        if (options) writes.push(options);
        return path === 'gamification/family' ? { children: [] } : data;
      } } });
      try {
        app.render(); await app.flush();
        const tabs = () => app.nodes().filter(node => typeof node.props.accessibilityState?.expanded === 'boolean');
        assert.equal(tabs().length, 2);
        assert.equal(tabs()[0].props.accessibilityState.expanded, false);
        assert.ok(!app.text().includes('Ranking'));
        app.pressLabel('Puntos / clasificaciones'); await app.flush();
        assert.ok(app.text().includes('Ranking'));
        app.pressLabel('Puntos / clasificaciones'); await app.flush();
        assert.ok(!app.text().includes('Ranking'));
        app.pressLabel('Puntos / clasificaciones'); await app.flush();
        assert.ok(!app.text().includes('Contenido privado'));
        assert.ok(!app.text().includes('Contratación de historia (ADMIN)'));
        {
          app.pressText('Modo historia'); await app.flush();
          assert.equal(tabs()[1].props.accessibilityState.expanded, true);
          assert.equal(tabs()[0].props.accessibilityState.expanded, false);
          assert.ok(!app.text().includes('Ranking'));
          assert.equal(app.text().includes('Contenido privado'), contracted);
          assert.equal(app.text().includes('Contratación de historia (ADMIN)'), admin);
          if (!contracted) assert.ok(app.text().includes('no está contratado'));
          app.pressLabel('Modo historia'); await app.flush();
          assert.ok(!app.text().includes('Contenido privado'));
          assert.equal(tabs()[1].props.accessibilityState.expanded, false);
          app.pressText('Puntos / clasificaciones'); await app.flush();
          assert.ok(app.text().includes('Ranking'));
          assert.ok(!app.text().includes('Contenido privado'));
        }
        assert.equal(writes.length, 0);
      } finally { app.dispose(); }
    });
  }
}
