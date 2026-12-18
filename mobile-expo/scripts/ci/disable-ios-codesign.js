#!/usr/bin/env node
/**
 * Parchea ios/Podfile tras `expo prebuild` para desactivar la firma de código
 * en todos los targets de Pods y en los resource bundles. Si ya existe un bloque
 * `post_install`, lo amplía; si no, lo crea. Es idempotente.
 *
 * Uso: node scripts/ci/disable-ios-codesign.js [ruta/al/Podfile]
 */
const fs = require('fs');
const path = require('path');

const podfilePath = path.resolve(process.argv[2] || path.join('ios', 'Podfile'));
const MARKER = '# [ci] disable-ios-codesign';

if (!fs.existsSync(podfilePath)) {
  console.error(`No se encontró el Podfile en ${podfilePath}. Ejecuta primero "npx expo prebuild --platform ios".`);
  process.exit(1);
}

let source = fs.readFileSync(podfilePath, 'utf8');

if (source.includes(MARKER)) {
  console.log('Podfile ya parcheado; no se hacen cambios.');
  process.exit(0);
}

function snippet(indent) {
  const lines = [
    `${MARKER}`,
    `settings = {`,
    `  'CODE_SIGNING_ALLOWED' => 'NO',`,
    `  'CODE_SIGNING_REQUIRED' => 'NO',`,
    `  'CODE_SIGN_IDENTITY' => '',`,
    `}`,
    `installer.pods_project.targets.each do |target|`,
    `  target.build_configurations.each do |config|`,
    `    config.build_settings.merge!(settings)`,
    `  end`,
    `end`,
    `installer.target_installation_results.pod_target_installation_results.each do |_, result|`,
    `  result.resource_bundle_targets.each do |bundle_target|`,
    `    bundle_target.build_configurations.each do |config|`,
    `      config.build_settings.merge!(settings)`,
    `    end`,
    `  end`,
    `end`,
  ];
  return lines.map((l) => indent + l).join('\n') + '\n';
}

const lines = source.split('\n');
const openIdx = lines.findIndex((l) => /^\s*post_install\s+do\s*\|\s*installer\s*\|/.test(l));

if (openIdx === -1) {
  if (!source.endsWith('\n')) source += '\n';
  source += `\npost_install do |installer|\n${snippet('  ')}end\n`;
  fs.writeFileSync(podfilePath, source);
  console.log('Bloque post_install creado con la firma de código desactivada.');
  process.exit(0);
}

const baseIndent = lines[openIdx].match(/^\s*/)[0];
const closeIdx = lines.findIndex((l, i) => i > openIdx && l === `${baseIndent}end`);

if (closeIdx === -1) {
  console.error('No se pudo localizar el cierre del bloque post_install existente.');
  process.exit(1);
}

lines.splice(closeIdx, 0, snippet(baseIndent + '  ').replace(/\n$/, ''));
fs.writeFileSync(podfilePath, lines.join('\n'));
console.log('Bloque post_install existente ampliado con la firma de código desactivada.');
