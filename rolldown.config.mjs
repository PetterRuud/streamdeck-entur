import { exec } from 'node:child_process';
import { defineConfig } from 'rolldown';

const sdPlugin = 'com.petter.entur.sdPlugin';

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
