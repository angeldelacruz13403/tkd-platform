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
const { defaultAdvancedTabata } = require('../advanced-tabata.ts');
const { trainingDocumentHtml, tabataDocumentLines, classTrainingReadOnlyText } = require('../training-document.ts');

const basic = { workSeconds: 20, rounds: 8, roundRestSeconds: 10, exerciseRestSeconds: 30, preparationSeconds: 0, blocks: 1 };
function document() {
  const advanced = defaultAdvancedTabata(7, 3, 2, 2, 4, 12);
  advanced.blocks[0].name = 'Técnica <segura>';
  advanced.blocks[0].rounds[0].name = 'Dollyo & giro';
  advanced.blocks[0].rounds[1].enabled = false;
  advanced.blockRestMode = 'stopwatch';
  advanced.cooldownSeconds = 15;
  advanced.finalRoundRest = true;
  advanced.sound = false;
  return { title: '<Entrenamiento>', blocks: [{ title: 'Patadas', durationMinutes: 5, instructions: '<Sin HTML>', tabata: { ...basic, advanced } }] };
}

test('PDF avanzado muestra tiempos reales, todas las series y opciones sin sustituir por básicos', () => {
  const doc = document();
  const before = JSON.stringify(doc);
  const html = trainingDocumentHtml(doc);
  for (const text of ['configuración autoritativa', 'Técnica &lt;segura&gt;', 'Dollyo &amp; giro', 'Trabajo: 7 s', 'Descanso: 3 s', 'Preparación: 4 s', 'Desactivada (no se ejecuta)', 'Cronómetro manual hasta pulsar Siguiente', 'Vuelta a la calma: Cuenta atrás: 15 s', 'Descanso tras la última serie: Sí', 'Avisos sonoros: No', 'Duración automática: 53 s + descansos manuales de duración variable']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.includes('&lt;Entrenamiento&gt;'));
  assert.ok(html.includes('&lt;Sin HTML&gt;'));
  assert.ok(!html.includes('Trabajo: 20 s'));
  assert.ok(!html.includes('Rondas: 8'));
  assert.equal(JSON.stringify(doc), before);
});

test('PDF identifica cronómetro de vuelta a la calma y duración variable', () => {
  const doc = document();
  doc.blocks[0].tabata.advanced.cooldownMode = 'stopwatch';
  const html = trainingDocumentHtml(doc);
  assert.ok(html.includes('Vuelta a la calma: Cronómetro manual hasta pulsar Siguiente'));
  assert.ok(html.includes('duración variable'));
});

test('PDF básico mantiene los seis parámetros y documentos sin bloques siguen válidos', () => {
  const html = trainingDocumentHtml({ blocks: [{ title: 'Legado', durationMinutes: 4, tabata: basic }] });
  for (const text of ['Trabajo: 20 s', 'Rondas: 8', 'Descanso entre rondas: 10 s', 'Descanso entre ejercicios: 30 s', 'Preparación: 0 s', 'Bloques: 1']) assert.ok(html.includes(text));
  assert.ok(trainingDocumentHtml({}).includes('No hay bloques detallados.'));
});

test('advanced inválido bloquea impresión, nunca genera PDF básico engañoso', () => {
  for (const advanced of [null, {}, { ...document().blocks[0].tabata.advanced, sound: 'no' }]) {
    assert.throws(() => trainingDocumentHtml({ blocks: [{ title: 'Error', durationMinutes: 1, tabata: { ...basic, advanced } }] }), /avanzado inválido/);
    assert.throws(() => tabataDocumentLines({ ...basic, advanced }), /avanzado inválido/);
  }
});

test('clases describen avanzado solo lectura, no mutan ni recurren al básico si falla', () => {
  const doc = document();
  const before = JSON.stringify(doc);
  const text = classTrainingReadOnlyText(doc);
  assert.ok(text.includes('Solo lectura'));
  assert.ok(text.includes('no se guardan en entrenamientos individuales'));
  assert.ok(text.includes('Trabajo: 7 s'));
  assert.equal(JSON.stringify(doc), before);
  doc.blocks[0].tabata.advanced = null;
  const invalid = classTrainingReadOnlyText(doc);
  assert.ok(invalid.includes('avanzado inválido'));
  assert.ok(!invalid.includes('Trabajo: 20 s'));
});

test('compartir PDF entrega HTML avanzado al módulo nativo y bloquea impresión inválida', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  let printed = 0;
  let shared = 0;
  Module._load = function (request, parent, isMain) {
    if (request === 'expo-print') return { printToFileAsync: async ({ html }) => {
      printed++;
      assert.ok(html.includes('Trabajo: 7 s'));
      assert.ok(html.includes('Desactivada (no se ejecuta)'));
      return { uri: 'file:///entrenamiento.pdf' };
    } };
    if (request === 'expo-sharing') return { isAvailableAsync: async () => true, shareAsync: async (uri, options) => {
      shared++;
      assert.equal(uri, 'file:///entrenamiento.pdf');
      assert.equal(options.mimeType, 'application/pdf');
    } };
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    const { shareTrainingPdf } = require('../training-pdf.ts');
    await shareTrainingPdf(document());
    assert.equal(printed, 1);
    assert.equal(shared, 1);
    const invalid = document();
    invalid.blocks[0].tabata.advanced = null;
    await assert.rejects(shareTrainingPdf(invalid), /avanzado inválido/);
    assert.equal(printed, 1);
    assert.equal(shared, 1);
  } finally { Module._load = originalLoad; }
});
