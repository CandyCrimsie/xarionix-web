import type { FrameOperation } from './model';

export function bounded(value: unknown) {
  let count = 0;
  const seen = new Set<object>();
  function visit(v: unknown, depth: number) {
    if (depth > 16 || ++count > 10000) throw Error();
    if (
      v === null ||
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v))
    )
      return;
    if (
      !v ||
      typeof v !== 'object' ||
      seen.has(v) ||
      (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype)
    )
      throw Error();
    seen.add(v);
    if (Array.isArray(v) && v.length !== Object.keys(v).length) throw Error();
    for (const [key, item] of Object.entries(v)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error();
      visit(item, depth + 1);
    }
  }
  visit(value, 0);
  if (new TextEncoder().encode(JSON.stringify(value)).length > 65536) throw Error();
}
function exact(v: unknown, keys: string): v is Record<string, unknown> {
  return (
    !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === keys
  );
}

export function bridge(
  frame: HTMLIFrameElement,
  operations: FrameOperation[],
  invoke: (op: FrameOperation, id: string, body: Record<string, unknown>) => Promise<unknown>,
  failed: () => void,
) {
  const nonce = crypto.randomUUID();
  const channel = new MessageChannel();
  const seen = new Set<string>();
  let loaded = false,
    ready = false,
    closed = false,
    busy = false;
  const timer = setTimeout(stop, 12000);
  function close() {
    closed = true;
    clearTimeout(timer);
    window.removeEventListener('message', hello);
    frame.removeEventListener('load', load);
    channel.port1.close();
    frame.remove();
  }
  function stop() {
    if (!closed) {
      close();
      failed();
    }
  }
  function load() {
    if (loaded) return stop();
    loaded = true;
    frame.contentWindow?.postMessage({ v: 1, type: 'challenge', nonce }, '*');
  }
  function hello(event: MessageEvent) {
    if (event.source !== frame.contentWindow) return;
    const data = event.data;
    if (
      ready ||
      !loaded ||
      event.origin !== 'null' ||
      event.ports.length ||
      !exact(data, 'nonce,type,v') ||
      data['nonce'] !== nonce ||
      data['type'] !== 'ready' ||
      data['v'] !== 1
    )
      return stop();
    ready = true;
    clearTimeout(timer);
    frame.contentWindow?.postMessage({ v: 1, type: 'port', nonce }, '*', [channel.port2]);
    channel.port1.postMessage({
      v: 1,
      type: 'context',
      locale: navigator.language.startsWith('en') ? 'en' : 'ru',
      theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      operations: operations.map((o) => o.id),
    });
  }
  channel.port1.onmessageerror = stop;
  channel.port1.onmessage = async (event) => {
    try {
      const data = event.data;
      bounded(data);
      if (
        !ready ||
        closed ||
        busy ||
        event.ports.length ||
        !exact(data, 'body,id,operation,type,v') ||
        data['v'] !== 1 ||
        data['type'] !== 'invoke'
      )
        return stop();
      const id = data['id'],
        body = data['body'],
        op = operations.find((o) => o.id === data['operation']);
      if (
        !op ||
        typeof id !== 'string' ||
        !/^[a-z0-9-]{36}$/.test(id) ||
        seen.has(id) ||
        seen.size >= 256 ||
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body)
      )
        return stop();
      seen.add(id);
      busy = true;
      const result = await invoke(op, id, body as Record<string, unknown>);
      bounded(result);
      if (!closed) channel.port1.postMessage({ v: 1, type: 'result', id, result });
      busy = false;
    } catch {
      stop();
    }
  };
  window.addEventListener('message', hello);
  frame.addEventListener('load', load);
  return close;
}
