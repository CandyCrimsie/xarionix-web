/** Protocol V1. Only a dedicated port can carry results. No authentication material. */
export interface Client {
  readonly locale: 'ru' | 'en';
  readonly theme: 'light' | 'dark';
  readonly operations: readonly string[];
  invoke<T>(operation: string, body: Record<string, unknown>): Promise<T>;
  close(): void;
}
function json(value: unknown) {
  let nodes = 0;
  function check(item: unknown, depth: number) {
    if (++nodes > 10000 || depth > 16) throw Error('payload_limit');
    if (
      item === null ||
      typeof item === 'boolean' ||
      typeof item === 'string' ||
      Number.isFinite(item)
    )
      return;
    if (
      typeof item !== 'object' ||
      (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype)
    )
      throw Error('invalid_json');
    for (const [key, child] of Object.entries(item)) {
      if (['constructor', 'prototype', '__proto__'].includes(key)) throw Error('invalid_json');
      check(child, depth + 1);
    }
  }
  check(value, 0);
  const encoded = JSON.stringify(value);
  if (new TextEncoder().encode(encoded).length > 65536) throw Error('payload_limit');
  return JSON.parse(encoded);
}
export function connect(): Promise<Client> {
  return new Promise((resolve, reject) => {
    let nonce = '',
      port: MessagePort | undefined,
      closed = false,
      ready = false;
    let pending:
      { id: string; resolve: (v: unknown) => void; reject: (reason: Error) => void } | undefined;
    const error = new Error('channel_closed');
    let timer = window.setTimeout(close, 12000);
    function close() {
      clearTimeout(timer);
      closed = true;
      window.removeEventListener('message', hello);
      port?.close();
      pending?.reject(error);
      pending = undefined;
      reject(error);
    }
    function hello(event: MessageEvent) {
      if (event.source !== parent || parent === window || closed) return;
      const d = event.data;
      if (
        !d ||
        d.v !== 1 ||
        typeof d.nonce !== 'string' ||
        Object.keys(d).sort().join() !== 'nonce,type,v'
      )
        return close();
      if (d.type === 'challenge' && !nonce && event.ports.length === 0) {
        nonce = d.nonce;
        parent.postMessage({ type: 'ready', v: 1, nonce }, event.origin);
        return;
      }
      if (d.type !== 'port' || !nonce || nonce !== d.nonce || event.ports.length !== 1 || port)
        return close();
      port = event.ports[0];
      port.onmessageerror = close;
      port.onmessage = (e) => {
        try {
          const data = json(e.data);
          if (data.v !== 1 || e.ports.length) return close();
          if (!ready) {
            if (
              data.type !== 'context' ||
              Object.keys(data).sort().join() !== 'locale,operations,theme,type,v' ||
              !['ru', 'en'].includes(data.locale) ||
              !['dark', 'light'].includes(data.theme) ||
              !Array.isArray(data.operations) ||
              data.operations.length > 16 ||
              data.operations.some(
                (op: unknown) => typeof op !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(op),
              )
            )
              return close();
            ready = true;
            clearTimeout(timer);
            const operations = Object.freeze(data.operations);
            resolve({
              locale: data.locale,
              theme: data.theme,
              operations,
              close,
              invoke<T>(operation: string, body: Record<string, unknown>) {
                return new Promise<T>((ok, no) => {
                  if (closed || pending || !operations.includes(operation)) return no(error);
                  const id = crypto.randomUUID();
                  const message = json({ v: 1, type: 'invoke', id, operation, body });
                  pending = { id, resolve: (v) => ok(v as T), reject: no };
                  timer = window.setTimeout(close, 60000);
                  port!.postMessage(message);
                });
              },
            });
            return;
          }
          if (
            !pending ||
            data.type !== 'result' ||
            data.id !== pending.id ||
            Object.keys(data).sort().join() !== 'id,result,type,v'
          )
            return close();
          clearTimeout(timer);
          const request = pending;
          pending = undefined;
          if (data.result?.cancelled === true) request.reject(new Error('cancelled'));
          else request.resolve(data.result);
        } catch {
          close();
        }
      };
    }
    window.addEventListener('message', hello);
    window.addEventListener('pagehide', close, { once: true });
  });
}
