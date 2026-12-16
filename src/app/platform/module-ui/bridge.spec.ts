import { describe, expect, it } from 'vitest';
import { bounded } from './bridge';
describe('Изолированные сообщения V1', () => {
  it('передаёт вложенные бизнес-данные', () =>
    expect(() => bounded({ items: [{ value: true, series: [1, 2, null] }] })).not.toThrow());
  it('отказывает циклам, прототипам, бинарным объектам и переполнению', () => {
    const loop: unknown[] = [];
    loop.push(loop);
    let deep: unknown = {};
    for (let i = 0; i < 20; i++) deep = [deep];
    for (const value of [
      deep,
      loop,
      new ArrayBuffer(16),
      new Map(),
      { constructor: 1 },
      JSON.parse('{"__proto__":{}}'),
      Infinity,
      NaN,
      'я'.repeat(33000),
    ])
      expect(() => bounded(value)).toThrow();
  });
});
