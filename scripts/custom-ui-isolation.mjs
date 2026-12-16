// Disposable browser proof only. No package code or credentials in the fixture.
import { chromium } from '@playwright/test';
import { transformAsync } from '@babel/core';
import linker from '@angular/compiler-cli/linker/babel';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync(resolve('.sandbox-'));
const servers = [];
let browser;
async function serve(handler) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  return 'http://127.0.0.1:' + server.address().port;
}
try {
  const write = (name, body) => writeFileSync(dir + '/' + name, body);
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        experimentalDecorators: true,
        skipLibCheck: true,
        types: [],
      },
      angularCompilerOptions: { strictTemplates: true },
      files: ['main.ts'],
    }),
  );
  write('lazy.ts', "export const message='Angular sandbox';");
  write(
    'main.ts',
    `
import {Component} from '@angular/core';
import {bootstrapApplication} from '@angular/platform-browser';
@Component({selector:'demo-root',template:'<h1>{{label}}</h1>'})
class Demo { label='Angular sandbox'; }
async function start(){
 await bootstrapApplication(Demo);
 const lazy=await import('./lazy');
 await document.fonts.load('16px Fixture');
 await document.querySelector('img')!.decode();
 const denied=(fn:()=>unknown)=>{try{fn();return false}catch{return true}};
 const result=[self.origin==='null',denied(()=>parent.document),denied(()=>localStorage.length),denied(()=>document.cookie),
 document.querySelector('h1')?.textContent===lazy.message,getComputedStyle(document.body).color==='rgb(1, 2, 3)',
 document.fonts.check('16px Fixture'),window.open('about:blank')===null,
 await fetch('/blocked').then(()=>false,()=>true)];
 const external=document.body.dataset.host!+'/blocked';
 const violations=new Set<string>();
 document.addEventListener('securitypolicyviolation',e=>violations.add(e.effectiveDirective));
 for(const tag of ['img','script','iframe'] as const){
 const node=document.createElement(tag);node.src=external;document.body.appendChild(node);
 }
 const blockedWorker=await new Promise<boolean>(resolve=>{
 try {
 const worker=new Worker(URL.createObjectURL(new Blob(['postMessage(1)'],{type:'text/javascript'})));
 worker.onmessage=()=>{worker.terminate();resolve(false)};
 worker.onerror=(e)=>{e.preventDefault();worker.terminate();resolve(true)};
 } catch {resolve(true)}
 });
 result.push(blockedWorker);
 const form=document.createElement('form');form.action=external;document.body.appendChild(form);form.submit();
 result.push(denied(()=>{window.top!.location.href=external}),denied(()=>sessionStorage.length));
 await new Promise<void>(resolve=>{
 const ws=new WebSocket(external.replace('http:', 'ws:'));
 ws.onerror=()=>resolve();
 });
 await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
 result.push(...['img-src','script-src-elem','frame-src','connect-src'].map(name=>violations.has(name)));
 const channel=new MessageChannel();
 channel.port1.onmessage=e=>{if(e.data==='probe')channel.port1.postMessage(result)};
 parent.postMessage('ready',document.body.dataset.host!,[channel.port2]);
}
void start();`,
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
    entryPoints: [dir + '/main.js'],
    outdir: dir + '/out',
    bundle: true,
    format: 'esm',
    splitting: true,
    define: { ngDevMode: 'false', ngJitMode: 'false' },
  });
  const files = new Map();
  for (const name of readdirSync(dir + '/out'))
    files.set('/' + name, ['text/javascript', readFileSync(dir + '/out/' + name)]);
  const fonts = 'node_modules/playwright-core/lib/vite/traceViewer/';
  files.set('/font.ttf', [
    'font/ttf',
    readFileSync(fonts + readdirSync(fonts).find((n) => n.endsWith('.ttf'))),
  ]);
  files.set('/style.css', [
    'text/css',
    '@font-face{font-family:Fixture;src:url(font.ttf)} body{color:rgb(1,2,3)}',
  ]);
  files.set('/image.png', [
    'image/png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  ]);
  let blocked = 0;
  const asset = await serve((req, res) => {
    if (req.url === '/blocked') blocked++;
    const file = files.get(req.url);
    if (!file) return res.writeHead(404).end();
    res
      .writeHead(200, {
        'Content-Type': file[0],
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': 'null',
        'Content-Security-Policy':
          "default-src 'none'; script-src " +
          asset +
          '; style-src ' +
          asset +
          '; font-src ' +
          asset +
          '; img-src ' +
          asset +
          '; frame-ancestors ' +
          host +
          "; base-uri 'none'; form-action 'none'; connect-src 'none'; worker-src 'none'",
      })
      .end(file[1]);
  });
  const host = await serve((req, res) => {
    if (req.url.startsWith('/blocked')) blocked++;
    res
      .writeHead(200, {
        'Content-Type': 'text/html',
        'Content-Security-Policy': "default-src 'none'; frame-src " + asset,
      })
      .end('<iframe sandbox="allow-scripts"></iframe>');
  });
  files.set('/', [
    'text/html',
    '<!doctype html><link rel="stylesheet" href="style.css"><body data-host="' +
      host +
      '"><demo-root></demo-root><img src="image.png"><script type="module" src="main.js"></script>',
  ]);
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto(host);
  const checks = await page.evaluate(
    (url) =>
      new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(Error('Handshake timeout')), 8000);
        const frame = document.querySelector('iframe');
        window.addEventListener(
          'message',
          (e) => {
            if (
              e.source !== frame.contentWindow ||
              e.origin !== 'null' ||
              e.data !== 'ready' ||
              e.ports.length !== 1
            )
              return;
            const port = e.ports[0];
            port.onmessage = (event) => {
              clearTimeout(timer);
              port.close();
              ok(event.data);
            };
            port.postMessage('probe');
          },
          { once: true },
        );
        frame.src = url;
      }),
    asset,
  );
  assert.deepEqual(checks, Array(16).fill(true));
  assert.equal(page.url(), host + '/');
  assert.equal(page.context().pages().length, 1);
  assert.equal(blocked, 0);
  console.log(
    'PASS Angular AOT, lazy JS, CSS, font, image, opaque sandbox, DOM/storage, popup, worker, fetch, MessageChannel',
  );
} finally {
  await browser?.close();
  for (const server of servers) server.close();
  rmSync(dir, { recursive: true, force: true });
}
