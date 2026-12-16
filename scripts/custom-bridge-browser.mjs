// Transport-only adversarial browser tests. Native tests exercise the real Gateway.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { strict as assert } from 'node:assert';
async function bundle(entry) {
  return (
    await build({
      entryPoints: [entry],
      write: false,
      bundle: true,
      format: 'iife',
      globalName: 'transport',
    })
  ).outputFiles[0].text;
}
const host = await bundle('src/app/platform/module-ui/bridge.ts');
const client = await bundle('sdk/typescript/index.ts');
const server = createServer((req, res) => {
  if (req.url === '/child') {
    res.setHeader('content-type', 'text/html');
    res.end(`<script>${client}</script><script>
    if(location.hash.startsWith('#raw-')){
      const mode=location.hash.slice(5);
      window.addEventListener('message',event=>{
        if(event.data.type==='challenge'){
          parent.postMessage({type:'ready',v:mode==='version'?2:1,nonce:mode==='nonce'?'wrong':event.data.nonce},'*');
        }else if(event.data.type==='port'){
          const port=event.ports[0];
          const msg={type:'invoke',v:1,id:crypto.randomUUID(),operation:'read',body:{}};
          if(mode==='url')msg.url='/api/v1/me';
          if(mode==='operation')msg.operation='other';
          if(mode==='binary')msg.body.data=new ArrayBuffer(16);
          if(mode==='cycle')msg.body.child=msg.body;
          if(mode==='size')msg.body.payload='a'.repeat(67000);
          if(mode==='prototype')msg.body=JSON.parse('{"__proto__":{"unsafe":true}}');
          if(mode==='deep')for(let i=0;i<20;i++)msg.body={nested:msg.body};
          if(mode==='type')msg.type='result';
          if(mode==='port')port.postMessage(msg,[new MessageChannel().port1]);
          else port.postMessage(msg);
        }
      });
    }else transport.connect().then(async api=>{
      if(location.hash==='#reload'){location.reload();return}
      if(location.hash==='#duplicate'){parent.postMessage({type:'ready'},'*');return}
      if(location.hash==='#forbidden'){await api.invoke('unknown',{}).catch(()=>parent.postMessage({type:'closed'},'*'));return}
      await api.invoke('read',{});
    });</script>`);
  } else {
    res.setHeader('content-type', 'text/html');
    res.end(`<body><script>${host}</script></body>`);
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch();
try {
  for (const mode of [
    'reload',
    'duplicate',
    'forbidden',
    'raw-version',
    'raw-nonce',
    'raw-url',
    'raw-operation',
    'raw-binary',
    'raw-cycle',
    'raw-size',
    'raw-type',
    'raw-port',
    'raw-prototype',
    'raw-deep',
    'sibling',
    'read',
  ]) {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const result = await page.evaluate(
      (mode) =>
        new Promise((resolve) => {
          let calls = 0;
          const frame = document.createElement('iframe');
          frame.sandbox = 'allow-scripts';
          const finish = () => resolve(calls);
          transport.bridge(
            frame,
            [{ id: 'read', effect: 'read' }],
            async () => {
              calls++;
              finish();
              throw Error('No business endpoint in transport test');
            },
            finish,
          );
          if (mode === 'sibling') {
            const sibling = document.createElement('iframe');
            sibling.sandbox = 'allow-scripts';
            sibling.srcdoc = `<script>parent.postMessage({type:'ready',v:1,nonce:'untrusted'},'*')</script>`;
            sibling.onload = () => {
              frame.src = '/child#read';
              document.body.append(frame);
            };
            document.body.append(sibling);
            return;
          }
          frame.src = '/child#' + mode;
          document.body.append(frame);
          setTimeout(() => resolve(-1), 4000);
        }),
      mode,
    );
    assert.equal(result, mode === 'read' || mode === 'sibling' ? 1 : 0, mode);
    await page.close();
  }
  console.log('Chromium: production bridge and SDK protocol checks passed');
} finally {
  await browser.close();
  server.close();
}
