const fs = require('node:fs');

const marker = '# TKDCore: desactivar firma de CocoaPods';

function patchPodfile(source) {
  if (source.includes(marker)) return source;

  const hooks = [...source.matchAll(/^\s*post_install\b[^\n]*$/gm)];
  if (hooks.length > 1) {
    throw new Error('El Podfile contiene más de un post_install.');
  }

  const settings = `  ${marker}
  unsigned_targets = installer.pods_project.targets + installer.target_installation_results.pod_target_installation_results.values.flat_map(&:resource_bundle_targets)
  unsigned_targets.uniq.each do |target|
    target.build_configurations.each do |config|
      config.build_settings['CODE_SIGNING_ALLOWED'] = 'NO'
      config.build_settings['CODE_SIGNING_REQUIRED'] = 'NO'
      config.build_settings['CODE_SIGN_IDENTITY'] = ''
    end
  end
`;

  if (hooks.length === 0) {
    return `${source.trimEnd()}\n\npost_install do |installer|\n${settings}end\n`;
  }

  const hook = hooks[0];
  if (!/^\s*post_install\s+do\s*\|installer\|\s*$/.test(hook[0])) {
    throw new Error('No se reconoce la estructura post_install del Podfile.');
  }
  const end = hook.index + hook[0].length;
  return `${source.slice(0, end)}\n${settings}${source.slice(end)}`;
}

if (require.main === module) {
  const path = process.argv[2];
  if (!path) throw new Error('Indica la ruta del Podfile.');
  fs.writeFileSync(path, patchPodfile(fs.readFileSync(path, 'utf8')));
}

module.exports = { patchPodfile };
