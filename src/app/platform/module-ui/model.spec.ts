import { describe, expect, it } from 'vitest';
import { navigationGroups, parseCatalog, workspaceSlots } from './model';
import { actionResponse, detail, gatewayBody, rows } from './response';

const company = '11111111-1111-4111-8111-111111111111';
function catalog() {
  return {
    company_id: company,
    modules: [
      {
        schema_version: 1,
        module_id: 'new-module',
        namespace: 'newspace',
        package_sha256: 'a'.repeat(64),
        revision: 'b'.repeat(64),
        groups: [{ id: 'newspace.business', title: { ru: 'Бизнес', en: 'Business' }, order: 600 }],
        navigation: [
          {
            id: 'infrastructure',
            group: 'infrastructure',
            title: { ru: 'Оборудование', en: 'Equipment' },
            icon: 'lucideNetwork',
            order: 200,
            page: 'list',
            permission: 'newspace.items.read',
          },
          {
            id: 'business',
            group: 'newspace.business',
            title: { ru: 'Записи', en: 'Records' },
            icon: 'lucideFileText',
            order: 200,
            page: 'list',
            permission: 'newspace.items.read',
          },
          {
            id: 'alone',
            group: null,
            title: { ru: 'Отдельно', en: 'Alone' },
            icon: 'lucideActivity',
            order: 350,
            page: 'list',
            permission: 'newspace.items.read',
          },
        ],
        slots: [
          {
            id: 'quick',
            slot: 'core.module-workspace.actions',
            title: { ru: 'Открыть', en: 'Open' },
            icon: 'lucideFileText',
            page: 'list',
            permission: 'newspace.items.read',
            order: 200,
          },
        ],
        pages: [
          {
            id: 'list',
            title: { ru: 'Записи', en: 'Records' },
            permission: 'newspace.items.read',
            type: 'table',
            source: 'items-read',
            columns: [{ key: 'name', title: { ru: 'Имя', en: 'Name' }, type: 'string' }],
            fields: [],
            actions: [],
            details_page: null,
          },
        ],
      },
    ],
  };
}
describe('declarative module UI', () => {
  it('merges own, built-in and unlabeled navigation deterministically', () => {
    const parsed = parseCatalog(catalog());
    const groups = navigationGroups(parsed);
    expect(groups.map((group) => group.id)).toEqual([
      'infrastructure',
      'standalone:new-module:alone',
      'newspace.business',
    ]);
    expect(groups[1].title).toBeNull();
    expect(groups[0].items[0].path).toBe('/modules/new-module/pages/list');
    expect(workspaceSlots(parsed)[0].path).toBe('/modules/new-module/pages/list');
  });
  it('allows hidden pages and API-only modules without fake links', () => {
    const data = catalog();
    data.modules[0].navigation = [];
    expect(navigationGroups(parseCatalog(data))).toEqual([]);
    data.modules[0].pages = [];
    data.modules[0].slots = [];
    expect(navigationGroups(parseCatalog(data))).toEqual([]);
  });
  it('rejects untrusted icon, invalid page link and oversized declaration', () => {
    const data = catalog();
    data.modules[0].navigation[0].icon = 'lucideExternalLink';
    expect(() => parseCatalog(data)).toThrow();
    data.modules[0].navigation[0].icon = 'lucideNetwork';
    data.modules[0].navigation[0].page = 'missing';
    expect(() => parseCatalog(data)).toThrow();
    data.modules[0].navigation[0].page = 'list';
    data.modules[0].navigation = Array.from({ length: 49 }, (_, index) => ({
      ...data.modules[0].navigation[0],
      id: `item-${index}`,
    }));
    expect(() => parseCatalog(data)).toThrow();
  });
  it('rejects cross-company, unsafe and oversized backend response', () => {
    expect(gatewayBody({ request_id: company, body: { items: [] } })).toEqual({ items: [] });
    expect(() => gatewayBody({ items: [] })).toThrow();
    expect(
      rows({ company_id: company, items: [{ id: '1', name: 'Тест' }] }, company)[0]['name'],
    ).toBe('Тест');
    expect(() => rows({ company_id: 'other', items: [] }, company)).toThrow();
    expect(() =>
      rows({ items: [{ name: '<script>', nested: { html: true } }] }, company),
    ).toThrow();
    expect(() => rows({ items: Array.from({ length: 101 }, () => ({})) }, company)).toThrow();
    expect(() => detail({ item: { id: 'x', name: 'ok' } }, company)).not.toThrow();
    expect(() =>
      actionResponse({ company_id: company, items: [{ name: 'ok' }] }, company),
    ).not.toThrow();
    expect(() => actionResponse({ company_id: 'other' }, company)).toThrow();
  });
});
