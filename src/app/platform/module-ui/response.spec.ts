import { describe, expect, it } from 'vitest';
import { actionResponse, detail, gatewayBody, rows } from './response';

const company = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';

describe('module response boundary', () => {
  it('accepts only a valid Gateway envelope and bounded company rows', () => {
    expect(
      rows(
        gatewayBody({
          request_id: requestId,
          body: { company_id: company, items: [{ id: 'a1', name: 'Запись' }] },
        }),
        company,
      ),
    ).toEqual([{ id: 'a1', name: 'Запись' }]);
    expect(() => gatewayBody({ body: { items: [] } })).toThrow();
    expect(() => gatewayBody({ request_id: requestId, body: null, extra: true })).toThrow();
  });

  it('rejects another company and prototype keys before rendering', () => {
    expect(() =>
      rows({ company_id: '33333333-3333-4333-8333-333333333333', items: [] }, company),
    ).toThrow();
    expect(() => detail({ item: JSON.parse('{"__proto__":"bad"}') }, company)).toThrow();
    expect(() => actionResponse(JSON.parse('{"constructor": {}}'), company)).toThrow();
  });

  it('rejects oversized and nested module data', () => {
    expect(() =>
      rows({ items: Array.from({ length: 101 }, (_, index) => ({ id: index })) }, company),
    ).toThrow();
    expect(() => rows({ items: [{ name: 'x'.repeat(4097) }] }, company)).toThrow();
    let nested: unknown = true;
    for (let depth = 0; depth < 18; depth++) nested = { child: nested };
    expect(() => actionResponse({ result: nested }, company)).toThrow();
  });
});
