import { transformAsync } from '@babel/core';
import linker from '@angular/compiler-cli/linker/babel';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const dir = mkdtempSync(resolve('.sandbox-'));
const out = process.argv[2];
if (!out) throw Error('Specify an empty output directory');
const source = 'examples/hello-custom-ui/';
try {
  mkdirSync(out);
  const write = (name, body) => writeFileSync(dir + '/' + name, body);
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        outDir: 'compiled',
        strict: true,
        module: 'ESNext',
        moduleResolution: 'bundler',
        experimentalDecorators: true,
        skipLibCheck: true,
        types: [],
      },
      angularCompilerOptions: { strictTemplates: true },
      files: ['../examples/hello-custom-ui/main.ts'],
    }),
  );
  execFileSync('node_modules/.bin/ngc', ['-p', dir], { stdio: 'inherit' });
  await build({
    plugins: [
      {
        name: 'angular-linker',
        setup(builder) {
          builder.onLoad({ filter: /@angular.*\.mjs$/ }, async ({ path }) => {
            const source = readFileSync(path, 'utf8');
            if (!source.includes('ɵɵngDeclare')) return;
            const result = await transformAsync(source, {
              filename: path,
              configFile: false,
              babelrc: false,
              plugins: [linker],
            });
            return { contents: result.code, loader: 'js' };
          });
        },
      },
    ],
    entryPoints: [dir + '/compiled/examples/hello-custom-ui/main.js'],
    outdir: out,
    bundle: true,
    format: 'esm',
    splitting: true,
    define: { ngDevMode: 'false', ngJitMode: 'false' },
  });
  copyFileSync(source + 'index.html', out + '/index.html');
  copyFileSync('public/assets/map/GolosText.ttf', out + '/golos.ttf');
  const license = readFileSync('public/assets/map/OFL.txt', 'utf8');
  if (license.includes('*/')) throw Error('Invalid font license text');
  writeFileSync(
    out + '/style.css',
    '/*' + license + '*/\n' + readFileSync(source + 'style.css', 'utf8'),
  );
  writeFileSync(
    out + '/mark.png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
