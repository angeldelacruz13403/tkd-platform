const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
for (const extension of ['.ts', '.tsx']) require.extensions[extension] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true }, fileName: filename,
  });
  module._compile(outputText, filename);
};

// Ejecuta hooks y handlers reales sin cargar el puente nativo.
function mount(file, props, dependencies = {}) {
  const slots = [];
  let cursor = 0;
  let dirty = true;
  let tree;
  let effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    createElement: (type, props, ...children) => typeof type === 'function' && type.name === 'CloseButton' ? type(props) : ({ type, props: { ...props, children: children.flat(Infinity) } }),
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (value) => {
        const next = typeof value === 'function' ? value(slots[index].value) : value;
        if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; }
      }];
    },
    useRef(initial) { const index = cursor++; if (!slots[index]) slots[index] = { current: initial }; return slots[index]; },
    useMemo(fn, deps) { const index = cursor++; if (!slots[index] || !same(slots[index].deps, deps)) slots[index] = { value: fn(), deps }; return slots[index].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const index = cursor++; if (!slots[index] || !same(slots[index].deps, deps)) {
      const old = slots[index]; slots[index] = { deps }; effects.push(() => { old?.cleanup?.(); slots[index].cleanup = fn(); });
    } },
  };
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'react') return react;
    if (request === 'react-native') return {
      AppState: { currentState: dependencies.currentAppState || 'active', addEventListener: (event, listener) => { dependencies.onAppStateListener?.(listener); return { remove() {} }; } },
      NativeModules: dependencies.nativeModules || {},
      Platform: { OS: 'android' }, StyleSheet: { create: (styles) => styles },
      useWindowDimensions: () => dependencies.dimensions || { width: 390, height: 844, scale: 1, fontScale: 1 },
      View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: 'ScrollView', Modal: 'Modal', SafeAreaView: 'SafeAreaView', Image: 'Image', Switch: 'Switch',
      TouchableOpacity: 'TouchableOpacity', ActivityIndicator: 'ActivityIndicator', Alert: { alert: (...args) => dependencies.alert?.(...args) },
    };
    if (request === '@expo/vector-icons') return { Ionicons: 'Icon' };
    if (request === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView' };
    if (request === 'expo-speech') return { stop: async () => {}, speak() {} };
    if (request === './api') return dependencies.api;
    if (request === './healthImport' && dependencies.healthImport) return dependencies.healthImport;
    if (request === './training-pdf') return { shareTrainingPdf: async () => {} };
    if (request === './useTabataRoundSound') return { __esModule: true, default: () => () => {} };
    if (request === './AdvancedTabata') return { __esModule: true, default: 'AdvancedTabata' };
    return original.call(this, request, parent, isMain);
  };
  let Component;
  try { delete require.cache[require.resolve(file)]; Component = require(file)[dependencies.exportName || 'default']; } finally { Module._load = original; }
  const render = () => {
    let loops = 0;
    do {
      assert.ok(++loops < 50, 'El componente no debe entrar en un bucle de renders');
      dirty = false; cursor = 0; effects = [];
      tree = Component(props);
      effects.forEach((effect) => effect());
    } while (dirty);
    return tree;
  };
  const hidden = (node) => [node?.props?.style].flat(Infinity).some(style => style?.display === 'none');
  const all = (node) => !node || typeof node !== 'object' || hidden(node) ? [] : [node, ...(node.props?.children || []).flatMap((child) => all(child))];
  const content = (node) => node == null || typeof node === 'boolean' || hidden(node) ? '' : typeof node !== 'object' ? String(node) : (node.props?.children || []).map(content).join('');
  return {
    render,
    async flush() { for (let i = 0; i < 8; i++) { await Promise.resolve(); if (dirty) render(); } return tree; },
    update(next) { props = { ...props, ...next }; dirty = true; return render(); },
    nodes: () => all(tree),
    text: () => content(tree),
    pressLabel(label) {
      const node = all(tree).find((node) => node.type === 'TouchableOpacity' && node.props.accessibilityLabel === label);
      assert.ok(node, `Botón ${label}`); assert.ok(!node.props.disabled, `Botón habilitado ${label}`); return node.props.onPress();
    },
    pressText(text) {
      const node = all(tree).find((node) => node.type === 'TouchableOpacity' && content(node).includes(text));
      assert.ok(node, `Botón ${text}`); assert.ok(!node.props.disabled, `Botón habilitado ${text}`); return node.props.onPress();
    },
    dispose() { slots.forEach((slot) => slot?.cleanup?.()); },
  };
}
module.exports = { mount };
