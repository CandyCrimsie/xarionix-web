import { Config } from '../core/config';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { Subject, of, throwError } from 'rxjs';
import { Auth } from '../core/auth';
import { CoreApi } from '../core/api';
import { CoreError } from '../core/errors';
import { type Company, type Profile, uuid } from '../core/models';
import { Session } from '../core/session';
import { ModulePageHost } from './page';
import { ModuleUIStore } from './store';

const company = uuid('11111111-1111-4111-8111-111111111111');
const other = uuid('22222222-2222-4222-8222-222222222222');
const identity = {
  schema_version: 1,
  module_id: 'new-package',
  namespace: 'example',
  package_sha256: 'a'.repeat(64),
  revision: 'b'.repeat(64),
};
const title = { ru: 'Записи', en: 'Records' };
const read = {
  permission: 'example.items.read',
  title,
  columns: [{ key: 'name', title, type: 'string' }],
  fields: [],
  actions: [],
  details_page: null,
};
const list = { ...read, id: 'list', type: 'table', source: 'items-read', details_page: 'record' };
const details = { ...read, id: 'record', type: 'details', source: 'item-read' };
const command = {
  id: 'save',
  title,
  operation: 'save-item',
  permission: 'example.items.create',
  confirmation: 'none',
  on_success: 'stay',
};
const create = {
  id: 'form',
  title,
  type: 'form',
  source: null,
  columns: [],
  permission: command.permission,
  details_page: null,
  actions: [command],
  fields: [
    { key: 'name', title, type: 'text', required: true, options: [], max_length: 40 },
    {
      key: 'count',
      title,
      type: 'number',
      required: true,
      options: [],
      max_length: null,
      minimum: 1,
      maximum: 5,
      initial: 2,
    },
    {
      key: 'open',
      title,
      type: 'boolean',
      required: false,
      options: [],
      max_length: null,
      initial: true,
    },
    {
      key: 'mode',
      title,
      type: 'select',
      required: true,
      options: ['Day', 'Night'],
      max_length: null,
      initial: 'Day',
    },
  ],
};
const envelope = (data: unknown) => ({ request_id: other, body: data });
const modulePath = '/modules/new-package/pages/';

describe('authorized generic page and Angular route reuse', () => {
  let session: Session;
  let harness: RouterTestingHarness;
  let store: ModuleUIStore;
  let pages: (typeof list | typeof details | typeof create)[];
  let revision: string;
  const api = { get: vi.fn(), postModuleUI: vi.fn() };
  const auth = { authenticated: signal(true) };
  const choose = (companyId: typeof company) => {
    session.scope.invalidate();
    session.company.set({ id: companyId, name: 'Company' } as Company);
    session.permissions.set({
      company_id: companyId,
      membership_id: other,
      permissions: ['example.items.read'],
      owner: false,
    });
  };
  const navigate = async (route: string) => {
    const page = await harness.navigateByUrl(modulePath + route, ModulePageHost);
    await harness.fixture.whenStable();
    return page;
  };
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: Config, useValue: { value: { development: true } } },
        provideSpartanHlm(),
        provideRouter([{ path: 'modules/:moduleId/pages/:pageId', component: ModulePageHost }]),
        { provide: Auth, useValue: auth },
        { provide: CoreApi, useValue: api },
      ],
    });
    auth.authenticated.set(true);
    pages = [list, details, create];
    revision = identity.revision;
    api.get.mockReset().mockImplementation((path: string) => {
      const company_id = path.split('/')[2];
      const current = { ...identity, revision };
      if (path.endsWith('/isolated')) return throwError(() => new Error('offline'));
      if (path.endsWith('/navigation'))
        return of({
          company_id,
          modules: [{ ...current, groups: [], navigation: [], slots: [], pages }],
        });
      if (path.endsWith('/me/permissions'))
        return of({ company_id, membership_id: other, permissions: [], owner: false });
      if (path === '/companies/' + company_id) return of({ id: company_id, name: 'Verified' });
      return of({ company_id, ...current, page: pages.find((p) => path.endsWith('/' + p.id)) });
    });
    api.postModuleUI.mockReset().mockReturnValue(of(envelope({ items: [] })));
    session = TestBed.inject(Session);
    session.profile.set({ user_id: company, principal_type: 'human', status: 'active' } as Profile);
    choose(company);
    store = TestBed.inject(ModuleUIStore);
    harness = await RouterTestingHarness.create();
  });
  it('keeps declarative pages when isolated discovery fails', () => {
    Object.assign(TestBed.inject(Config).value, {
      customAssetOrigin: 'https://assets.example.test',
    });
    store.refresh();
    expect(api.get).toHaveBeenCalledWith('/companies/' + company + '/ui/isolated');
    expect(store.module(identity.module_id)?.pages.map((p) => p.id)).toEqual([
      'list',
      'record',
      'form',
    ]);
  });
  it('submits the rendered form through its visible Spartan button', async () => {
    pages = [{ ...create, fields: [create.fields[0]] }, list, details];
    const page = await navigate('form');
    const root = harness.routeNativeElement!;
    const input = root.querySelector<HTMLInputElement>('#module-field-name')!;
    input.value = 'Visible input';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    expect(page.form()['name']).toBe('Visible input');
    expect(root.querySelector<HTMLFormElement>('form')!.checkValidity()).toBe(true);
    const button = root.querySelector<HTMLButtonElement>('form button[type="button"]')!;
    expect(button.disabled).toBe(false);
    button.click();
    await harness.fixture.whenStable();
    expect(page.page()).toBeTruthy();
    expect(api.postModuleUI).toHaveBeenCalledWith(
      '/companies/' + company + '/modules/new-package/operations/save-item',
      { name: 'Visible input' },
      revision,
    );
  });
  it('renders bounded rows as plain text with local pagination and an authorized details link', async () => {
    api.postModuleUI.mockReturnValue(
      of(
        envelope({
          company_id: company,
          items: Array.from({ length: 21 }, (_, i) => ({
            id: String(i),
            name: i === 0 ? '<img src=x>' : String(i),
          })),
        }),
      ),
    );
    await navigate('list');
    const root = harness.routeNativeElement!;
    expect(root.querySelectorAll('tbody tr')).toHaveLength(20);
    expect(root.querySelector('tbody')?.textContent).toContain('<img src=x>');
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('tbody a')?.getAttribute('href')).toBe(
      modulePath + 'record?id=0&company=' + company,
    );
    root.querySelector<HTMLButtonElement>('[aria-label="Следующая страница"]')!.click();
    await harness.fixture.whenStable();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(api.postModuleUI).toHaveBeenCalledOnce();
  });
  it('restores a deep link through Core and rejects a late read when query params change', async () => {
    session.company.set(null);
    session.permissions.set(null);
    const late = new Subject<unknown>();
    api.postModuleUI
      .mockReturnValueOnce(late)
      .mockReturnValueOnce(of(envelope({ item: { id: 'two', name: 'B' } })));
    const page = await navigate('record?id=one&company=' + company);
    expect(api.get).toHaveBeenCalledWith('/companies/' + company);
    expect(late.observed).toBe(true);
    await navigate('record?id=two&company=' + company);
    expect(late.observed).toBe(false);
    late.next(envelope({ item: { id: 'one', name: 'A' } }));
    expect(page.selected()?.['name']).toBe('B');
    expect(api.postModuleUI).toHaveBeenLastCalledWith(
      '/companies/' + company + '/modules/new-package/operations/item-read',
      { id: 'two' },
      revision,
    );
    await navigate('record?id=one&id=two');
    expect(page.selected()).toBeNull();
    expect(api.postModuleUI).toHaveBeenCalledTimes(2);
  });
  it('rejects invalid parameters and links to a foreign company before dispatch', async () => {
    await navigate('record?id=..%2Frepeat');
    await navigate('list?company=' + other);
    await navigate('missing');
    expect(api.postModuleUI).not.toHaveBeenCalled();
  });
  it('validates typed form inputs, avoids duplicate writes and never retries on uncertain completion', async () => {
    const page = await navigate('form');
    const save = page.page()!.actions[0];
    page.perform(save);
    expect(page.fieldErrors()['name']).toBeTruthy();
    page.set('name', 'A');
    page.set('count', '8');
    page.set('mode', 'unsupported');
    page.perform(save);
    expect(Object.keys(page.fieldErrors())).toEqual(['count', 'mode']);
    expect(api.postModuleUI).not.toHaveBeenCalled();
    const pending = new Subject<unknown>();
    api.postModuleUI.mockReturnValue(pending);
    page.set('count', '4');
    page.set('mode', 'Night');
    page.perform(save);
    page.perform(save);
    expect(api.postModuleUI).toHaveBeenCalledWith(
      '/companies/' + company + '/modules/new-package/operations/save-item',
      { name: 'A', count: 4, mode: 'Night', open: true },
      revision,
    );
    pending.error(new CoreError(504, 'gateway_timeout_outcome_unknown', 'Timeout', 'request-id'));
    store.refresh();
    await harness.fixture.whenStable();
    expect(page.error()?.code).toBe('module_ui_write_uncertain');
    expect(page.error()?.requestId).toBe('request-id');
    expect(page.form()['name']).toBe('A');
    expect(api.postModuleUI).toHaveBeenCalledOnce();
  });
  it('drops a confirmation and form immediately on revoked access even without a new revision', async () => {
    pages = [{ ...create, actions: [{ ...command, confirmation: 'required' }] }, list, details];
    const page = await navigate('form');
    page.set('name', 'Private');
    const action = page.page()!.actions[0];
    page.perform(action);
    await harness.fixture.whenStable();
    expect(document.querySelector('[role="alertdialog"]')).toBeTruthy();
    pages = [list, details];
    store.refresh();
    page.confirm();
    await harness.fixture.whenStable();
    expect(page.page()).toBeFalsy();
    expect(page.form()).toEqual({});
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(api.postModuleUI).not.toHaveBeenCalled();
  });
  it('clears stale draft and action closures on revision change, company switch and logout', async () => {
    const page = await navigate('form');
    const old = page.page()!.actions[0];
    page.set('name', 'unsaved');
    revision = 'c'.repeat(64);
    store.refresh();
    await harness.fixture.whenStable();
    expect(page.form()['name']).toBe('');
    page.set('name', 'new');
    page.perform(old);
    expect(api.postModuleUI).not.toHaveBeenCalled();
    choose(other);
    expect(page.form()).toEqual({});
    await harness.fixture.whenStable();
    expect(page.form()['name']).toBe('');
    page.set('name', 'other');
    page.perform(page.page()!.actions[0]);
    expect(api.postModuleUI).toHaveBeenCalledWith(
      '/companies/' + other + '/modules/new-package/operations/save-item',
      expect.objectContaining({ name: 'other' }),
      revision,
    );
    auth.authenticated.set(false);
    await harness.fixture.whenStable();
    expect(page.form()).toEqual({});
    expect(store.catalog()).toBeNull();
  });
  it('prevents stale writes when the server rejects an outdated UI', async () => {
    const page = await navigate('form');
    api.postModuleUI.mockReturnValue(
      throwError(() => new CoreError(409, 'module_ui_revision_changed', 'Изменено')),
    );
    page.set('name', 'one');
    page.perform(page.page()!.actions[0]);
    expect(page.page()).toBeFalsy();
    expect(page.error()?.status).toBe(409);
    expect(api.postModuleUI).toHaveBeenCalledOnce();
  });
  it('redacts malformed rows and clears data on discovery outage', async () => {
    api.postModuleUI.mockReturnValue(
      of(
        envelope({
          items: [
            { id: 'one', name: 'A' },
            { id: 'two', name: 5 },
          ],
        }),
      ),
    );
    const page = await navigate('list');
    expect(page.records()).toEqual([]);
    expect(page.error()?.code).toBe('module_ui_response_invalid');
    api.get.mockReturnValue(throwError(() => new Error('offline')));
    store.refresh();
    await harness.fixture.whenStable();
    expect(page.page()).toBeFalsy();
    expect(store.error()).toBe(true);
  });
});
