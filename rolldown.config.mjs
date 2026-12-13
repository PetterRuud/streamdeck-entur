import { exec } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'rolldown';

const sdPlugin = 'com.petter.entur.sdPlugin';

const NODE_MODULES = '/node_modules/';
const RULE = '-'.repeat(72);

/**
 * Minifying drops the license headers of the npm packages bundled into
 * plugin.js. This writes their license texts to bin/THIRD_PARTY_NOTICES.txt,
 * so the packaged plugin still carries them.
 */
function thirdPartyNotices() {
  return {
    name: 'third-party-notices',
    generateBundle(_options, bundle) {
      const roots = new Set();
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        for (const id of Object.keys(file.modules)) {
          const path = id.replaceAll('\\', '/');
          const at = path.lastIndexOf(NODE_MODULES);
          if (at === -1) continue;
          const [first, second] = path.slice(at + NODE_MODULES.length).split('/');
          const name = first.startsWith('@') ? `${first}/${second}` : first;
          roots.add(path.slice(0, at + NODE_MODULES.length) + name);
        }
      }

      const packages = [...roots]
        .map((root) => {
          const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
          const licenseFile = readdirSync(root).find((file) => /^(licen[cs]e|copying)(\.|$)/i.test(file));
          if (!licenseFile) this.error(`No license file found for ${pkg.name} in ${root}`);
          return {
            title: `${pkg.name} ${pkg.version} (${pkg.license ?? 'see license text'})`,
            text: readFileSync(join(root, licenseFile), 'utf8').replace(/\r\n?/g, '\n').trim(),
          };
        })
        .sort((a, b) => a.title.localeCompare(b.title));

      const source = [
        'Third-party notices for Entur for Stream Deck',
        '',
        "The plugin's own code is MIT licensed:",
        'https://github.com/PetterRuud/streamdeck-entur/blob/main/LICENSE',
        '',
        'bin/plugin.js includes these npm packages. Their license texts follow.',
        '',
        ...packages.map(({ title }) => `- ${title}`),
        ...packages.flatMap(({ title, text }) => ['', RULE, title, RULE, '', text]),
        '',
      ].join('\n');

      this.emitFile({ fileName: 'THIRD_PARTY_NOTICES.txt', source, type: 'asset' });
    },
  };
}

export default defineConfig({
  input: 'src/plugin.ts',
  platform: 'node',
  output: {
    file: `${sdPlugin}/bin/plugin.js`,
    format: 'esm',
    sourcemap: true,
    minify: true,
  },
  plugins: [
    {
      name: 'watch-externals',
      buildStart() {
        this.addWatchFile(`${sdPlugin}/manifest.json`);
      },
    },
    {
      name: 'emit-module-package-file',
      generateBundle() {
        this.emitFile({
          fileName: 'package.json',
          source: '{ "type": "module" }',
          type: 'asset',
        });
      },
    },
    thirdPartyNotices(),
    {
      name: 'restart-plugin-when-watching',
      writeBundle() {
        if (this.meta.watchMode) {
          exec('streamdeck restart com.petter.entur', (error) => {
            if (error) console.error(error.message);
          });
        }
      },
    },
  ],
});
