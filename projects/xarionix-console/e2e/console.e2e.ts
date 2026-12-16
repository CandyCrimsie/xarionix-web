import { expect, test, Page, APIResponse } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac, randomUUID } from 'node:crypto';

interface State {
  erp: { company_id: number; user_id: number } | null;
  baseUrl: string;
  coreUrl: string;
  issuer: string;
  users: Record<string, { password: string; otp: string; subject: string; user_id: string }>;
  package: string;
  packageSha: string;
  publicKey: string;
  publisher: string;
  namespace: string;
  operatorDirectory: string;
  platform: string;
  nativeRuntime: boolean;
  moduleUI?: {
    suffix: string;
    publisher: string;
    publicKey: string;
    hash: string;
    packages: Record<
      string,
      {
        path: string;
        id: string;
        namespace: string;
        sha: string;
        permissions: string[];
      }
    >;
    gateway: { issuer: string; subject: string; client_id: string };
  };
  deployment: {
    id: string;
    name: string;
    issuer: string;
    subject: string;
    client_id: string;
    engine_id: string;
    platform: string;
  };
}
const state = JSON.parse(fs.readFileSync(process.env['CONSOLE_E2E_STATE']!, 'utf8')) as State;
async function otp(name: string): Promise<string> {
  // The disposable Keycloak credential's secretData is raw UTF-8 (TimeBasedOTP).
  const previous = Math.floor(Date.now() / 30000);
  await expect
    .poll(() => Math.floor(Date.now() / 30000), { timeout: 35000, intervals: [250] })
    .not.toBe(previous);
  const counter = Math.floor(Date.now() / 30000);
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', state.users[name].otp).update(bytes).digest(),
    offset = digest[19] & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}
async function login(page: Page, name = 'admin') {
  await page.goto('/login');
  const authorization = page.waitForRequest((r) =>
    r.url().startsWith(state.issuer + '/protocol/openid-connect/auth'),
  );
  await page.getByRole('button', { name: 'Войти через Keycloak' }).click();
  const request = await authorization,
    url = new URL(request.url());
  expect(url.searchParams.get('response_type')).toBe('code');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('state')).toBeTruthy();
  await page.locator('#username').fill(name);
  await page.locator('#password').fill(state.users[name].password);
  await page.locator('#kc-login').click();
  await page.locator('#otp').fill(await otp(name));
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId('unified-shell')).toHaveCount(1);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Обзор платформы' })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
}
async function select(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function response(
  page: Page,
  method: string,
  pathname: string,
  action: () => Promise<unknown>,
) {
  const pending = page.waitForResponse(
    (r) => r.request().method() === method && new URL(r.url()).pathname.endsWith(pathname),
  );
  await action();
  const result = await pending;
  expect(result.ok(), `HTTP ${result.status()} for ${method} ${pathname}`).toBeTruthy();
  return result;
}
async function dialogSave(page: Page, label = 'Сохранить') {
  await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
}

test('smoke: genuine Keycloak PKCE + OTP, profile, themes, no persisted JWT, logout', async ({
  page,
}) => {
  await login(page);
  const credentials = await page.evaluate(() => ({
    local: Object.values(localStorage),
    session: Object.values(sessionStorage),
  }));
  for (const value of [...credentials.local, ...credentials.session])
    expect(value).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  await page.getByRole('button', { name: 'Меню профиля' }).click();
  await page.getByRole('menuitem', { name: 'Профиль', exact: true }).click();
  await page.getByRole('button', { name: 'Изменить имя' }).click();
  await page.getByLabel('Имя', { exact: true }).fill('Администратор Console');
  await response(page, 'PATCH', '/api/v1/me', () => dialogSave(page));
  await expect(
    page.getByRole('heading', { name: 'Администратор Console', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Светлая тема', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  fs.mkdirSync('reports/console-screenshots', { recursive: true });
  await page.screenshot({
    path: 'reports/console-screenshots/profile-light.png',
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Тёмная тема', exact: true }).click();
  await page.screenshot({
    path: 'reports/console-screenshots/profile-dark.png',
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Открыть навигацию' }).click();
  await expect(page.locator('[data-mobile="true"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-mobile="true"]')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Открыть навигацию' })).toBeFocused();
  await page.screenshot({
    path: 'reports/console-screenshots/profile-mobile.png',
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Меню профиля' }).click();
  await page.getByRole('menuitem', { name: 'Выйти' }).click();
  // Keycloak may ask for its supported RP logout confirmation when no id_token_hint is sent.
  const logout = page.locator('#kc-logout');
  if (await logout.isVisible({ timeout: 1500 }).catch(() => false)) await logout.click();
  await expect(page).toHaveURL(/\/auth\/logged-out$/);
  await page.goto('/platform/packages');
  await expect(page).toHaveURL(/\/login/);
});

test('native module UI uses a signed unknown package and a real private runtime', async ({
  page,
}) => {
  test.skip(!state.moduleUI, 'Run the isolated native module UI scenario');
  test.setTimeout(1_200_000);
  const fixture = state.moduleUI!;
  let token = '';
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/core-api/api/v1/'))
      token = request.headers()['authorization'] ?? token;
  });
  await login(page);
  expect(token.startsWith('Bearer ')).toBe(true);
  const api = async (method: string, route: string, data?: unknown) => {
    const result = await page.request.fetch(state.coreUrl + '/api/v1' + route, {
      method,
      headers: {
        Authorization: token,
        ...(Buffer.isBuffer(data) ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      ...(data === undefined ? {} : Buffer.isBuffer(data) ? { data } : { data }),
    });
    expect(result.ok(), `${method} ${route} returned HTTP ${result.status()}`).toBe(true);
    return result.status() === 204 ? {} : result.json();
  };
  const signal = async (value: Record<string, unknown>, timeout = 90_000) => {
    const file = path.join(state.operatorDirectory, randomUUID() + '.request.json');
    fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
    await expect
      .poll(() => fs.existsSync(file.replace(/\.json$/, '.done')), { timeout })
      .toBe(true);
  };
  const publisher = await api('POST', '/platform/package-publishers', {
    publisher_id: fixture.publisher,
    display_name: 'Подписанные примеры UI',
  });
  await api('POST', `/platform/package-publishers/${publisher.id}/keys`, {
    key_id: 'test-key',
    public_key: fixture.publicKey,
  });
  const business = fixture.packages['business'];
  const infrastructure = fixture.packages['infrastructure'];
  const apiOnly = fixture.packages['api-only'];
  await api('PUT', `/platform/package-publishers/${publisher.id}/namespaces`, {
    namespaces: [business.namespace, infrastructure.namespace, apiOnly.namespace],
  });
  const uploaded = await api('POST', '/platform/packages', fs.readFileSync(business.path));
  expect(uploaded.package_sha256).toBe(business.sha);
  const company = await api('POST', '/companies', {
    name: 'Браузерный тест UI',
    slug: 'signed-ui-' + fixture.suffix,
  });
  const prepare = async (action: string, generation: number, packageId = uploaded.id) =>
    api('POST', '/platform/module-install-plans', {
      action,
      package_id: packageId,
      expected_generation: generation,
    });
  const apply = async (plan: {
    id: string;
    digest: string;
    plan: { custom_ui?: { sha256: string | null } };
  }) => {
    await api('POST', `/platform/module-install-plans/${plan.id}/approve`, {
      digest: plan.digest,
      custom_ui_sha256: plan.plan.custom_ui?.sha256,
    });
    await signal({ plan_id: plan.id, digest: plan.digest });
  };
  const installation = async (moduleId = business.id) => {
    const result = await api('GET', '/platform/module-installations?limit=100');
    return result.items.find((item: { module_id: string }) => item.module_id === moduleId);
  };
  const planned = await prepare('install', 0);
  expect(planned.plan.ready).toBe(true);
  expect(planned.plan.module_ui.sha256).toBeTruthy();
  await apply(planned);
  let current = await installation();
  expect(current).toBeTruthy();
  await api('POST', '/platform/deployment-hosts', state.deployment);
  await api(
    'POST',
    `/platform/deployment-hosts/${state.deployment.id}/gateway-identity`,
    fixture.gateway,
  );
  await signal({ operation: 'start-agent' });
  await expect
    .poll(
      async () => {
        const hosts = await api('GET', '/platform/deployment-hosts?limit=100');
        return hosts.items.find((item: { id: string }) => item.id === state.deployment.id)
          ?.last_seen;
      },
      { timeout: 60_000 },
    )
    .toBeTruthy();
  const deploy = async (operation: string, target = current) => {
    const list = await api('GET', '/platform/runtime-deployments?limit=100');
    const runtime = list.items.find(
      (item: { installation_id: string }) => item.installation_id === target.id,
    );
    const plan = await api('POST', '/platform/deployment-plans', {
      idempotency_key: randomUUID(),
      installation_id: target.id,
      host_id: state.deployment.id,
      operation,
      profile: 'module-api-postgres-v1',
      expected_installation_generation: target.generation,
      expected_deployment_generation: runtime?.generation ?? 0,
    });
    const job = await api('POST', `/platform/deployment-plans/${plan.id}/approve`, {
      digest: plan.digest,
    });
    await expect
      .poll(
        async () => {
          const jobs = await api('GET', `/platform/runtime-deployments/${target.id}/jobs`);
          return jobs.items.find((item: { id: string }) => item.id === job.job_id)?.state;
        },
        { timeout: 120_000 },
      )
      .toBe('succeeded');
  };
  await deploy('provision');
  await deploy('start');
  const enabled = await prepare('enable', current.generation);
  expect(enabled.plan.ready).toBe(true);
  await apply(enabled);
  current = await installation();
  await deploy('start');
  const grantCompany = async (companyId: string, permissions = business.permissions) => {
    const members = await api('GET', `/companies/${companyId}/members`);
    const member = members.items.find(
      (item: { user_id: string }) => item.user_id === state.users.admin.user_id,
    );
    expect(member).toBeTruthy();
    const role = await api('POST', `/companies/${companyId}/roles`, {
      name: 'Оператор UI',
      code: 'ui_' + randomUUID().slice(0, 10),
      permissions,
    });
    await api('POST', `/companies/${companyId}/members/${member.id}/roles`, { role_id: role.id });
    return { member, role };
  };
  // The platform administrator owns this company but has no business grant yet.
  const ungranted = await api('GET', `/companies/${company.id}/ui/isolated`);
  expect(ungranted.modules).toEqual([]);
  let grant = await grantCompany(company.id);
  const companyGrants = [grant.role.id];
  const catalog = await api('GET', `/companies/${company.id}/ui/navigation`);
  expect(
    catalog.modules.some((item: { module_id: string }) => item.module_id === business.id),
  ).toBe(true);
  await page.getByRole('link', { name: 'Компании', exact: true }).first().click();
  await page.getByRole('link', { name: company.name, exact: true }).click();
  const isolated = await api('GET', `/companies/${company.id}/ui/isolated`);
  expect(isolated.modules[0]?.pages[0]?.id).toBe('journal');
  const journal = async (name: string) => {
    await page.getByRole('link', { name: 'Company journal', exact: true }).click();
    const frame = page.frameLocator('app-isolated-page iframe');
    await expect(frame.getByRole('button', { name: 'Создать' })).toBeEnabled();
    expect(
      await frame
        .locator('header')
        .evaluate(async () =>
          (await document.fonts.load('15px Golos')).some((font) => font.status === 'loaded'),
        ),
    ).toBe(true);
    await frame.getByLabel('Название').fill(name);
    await frame.getByRole('button', { name: 'Создать' }).click();
    await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    await expect(frame.getByText(name, { exact: true })).toBeVisible();
  };
  await journal('Журнал A');
  fs.mkdirSync('reports/console-screenshots', { recursive: true });
  await page.locator('app-isolated-page iframe').screenshot({
    path: 'reports/console-screenshots/custom-journal.png',
    animations: 'disabled',
  });
  await page.getByRole('link', { name: 'New record', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New record' })).toBeVisible();
  await page.locator('#module-field-name').fill('Проверка сохранения');
  await response(
    page,
    'POST',
    `/api/v1/companies/${company.id}/modules/${business.id}/operations/items-create`,
    () => page.getByRole('button', { name: 'Create', exact: true }).click(),
  );
  await page.getByRole('link', { name: 'Records', exact: true }).click();
  await expect(page.getByText('Проверка сохранения')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Открыть' }).first()).toBeVisible();
  await page
    .getByRole('row')
    .filter({ hasText: 'Проверка сохранения' })
    .getByRole('link', { name: 'Открыть' })
    .click();
  await expect(page.getByText('Проверка сохранения')).toBeVisible();
  const companyB = await api('POST', '/companies', {
    name: 'Вторая компания UI',
    slug: 'signed-b-' + fixture.suffix,
  });
  await grantCompany(companyB.id);
  const secondCatalog = await api('GET', `/companies/${companyB.id}/ui/navigation`);
  expect(
    secondCatalog.modules.some((item: { module_id: string }) => item.module_id === business.id),
  ).toBe(true);
  await page.getByRole('link', { name: 'Компании', exact: true }).first().click();
  await page.getByRole('link', { name: companyB.name, exact: true }).click();
  await expect(page.getByRole('heading', { name: companyB.name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New record', exact: true })).toHaveAttribute(
    'href',
    new RegExp(`company=${companyB.id}$`),
  );
  await journal('Журнал B');
  await expect(page.frameLocator('app-isolated-page iframe').getByText('Журнал A')).toHaveCount(0);
  await page.getByRole('link', { name: 'New record', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New record' })).toBeVisible();
  await page.locator('#module-field-name').fill('Изолированная запись B');
  await response(
    page,
    'POST',
    `/api/v1/companies/${companyB.id}/modules/${business.id}/operations/items-create`,
    () => page.getByRole('button', { name: 'Create', exact: true }).click(),
  );
  await page.getByRole('link', { name: 'Records', exact: true }).click();
  await expect(page.getByText('Изолированная запись B')).toBeVisible();
  await expect(page.getByText('Проверка сохранения')).toHaveCount(0);
  await page.getByRole('link', { name: 'Компании', exact: true }).first().click();
  await page.getByRole('link', { name: company.name, exact: true }).click();
  await expect(page.getByRole('heading', { name: company.name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Records', exact: true })).toHaveAttribute(
    'href',
    new RegExp(`company=${company.id}$`),
  );
  await page.getByRole('link', { name: 'Records', exact: true }).click();
  await expect(page.getByText('Проверка сохранения')).toBeVisible();
  await expect(page.getByText('Изолированная запись B')).toHaveCount(0);
  await expect(page.getByText('Журнал A')).toBeVisible();
  await deploy('restart');
  await page.getByRole('button', { name: 'Обновить', exact: true }).click();
  await expect(page.getByText('Проверка сохранения')).toBeVisible();
  await expect(page.getByText('Журнал A')).toBeVisible();
  await expect(page.getByText('Журнал B')).toHaveCount(0);
  const openJournal = async () => {
    const currentCatalog = await api('GET', `/companies/${company.id}/ui/isolated`);
    return api(
      'POST',
      `/companies/${company.id}/ui/modules/${business.id}/pages/journal/sessions`,
      { revision: currentCatalog.modules[0].revision },
    );
  };
  const denied = async (
    session: string,
    companyId: string,
    operation = 'items-read',
    body = {},
  ) => {
    const response = await page.request.post(
      state.coreUrl + `/api/v1/companies/${companyId}/ui/frames/invoke`,
      {
        headers: { Authorization: token },
        data: { session, operation, body, request_id: randomUUID() },
      },
    );
    expect([403, 404, 409]).toContain(response.status());
  };
  const oldLaunch = await openJournal();
  expect((await page.request.head(oldLaunch.entry)).status()).toBe(200);
  expect((await page.request.get(oldLaunch.entry + '?extra=1')).status()).toBe(404);
  await denied(oldLaunch.session, companyB.id);
  const forged = await page.request.post(
    state.coreUrl + `/api/v1/companies/${company.id}/ui/frames/invoke`,
    {
      headers: { Authorization: token },
      data: {
        session: oldLaunch.session,
        operation: 'items-read',
        body: { company_id: companyB.id },
        request_id: randomUUID(),
      },
    },
  );
  expect(forged.status()).toBe(422);
  await denied(oldLaunch.session, company.id, 'status-read');
  await denied(oldLaunch.session, company.id, 'items-create', { name: 'Без подтверждения' });
  const upgraded = await api(
    'POST',
    '/platform/packages',
    fs.readFileSync(fixture.packages['upgrade'].path),
  );
  expect(upgraded.package_sha256).toBe(fixture.packages['upgrade'].sha);
  const update = await prepare('update', current.generation, upgraded.id);
  expect(update.plan.module_ui.changes.pages.changed).toContain('records-' + fixture.suffix);
  await apply(update);
  await denied(oldLaunch.session, company.id);
  expect((await page.request.head(oldLaunch.entry)).status()).toBe(404);
  current = await installation();
  await deploy('upgrade');
  await apply(await prepare('enable', current.generation, upgraded.id));
  current = await installation();
  await deploy('start');
  grant = await grantCompany(company.id);
  companyGrants.push(grant.role.id);
  await expect(page.getByRole('heading', { name: /Records · 1\.1\.1/ })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText('Проверка сохранения')).toBeVisible();
  const readOnly = await openJournal();
  await denied(readOnly.session, company.id, 'items-create', { name: 'Отозвано' });
  const rollback = await prepare('rollback', current.generation);
  expect(rollback.plan.module_ui.changes.pages.changed).toContain('records-' + fixture.suffix);
  await apply(rollback);
  current = await installation();
  await deploy('rollback');
  await apply(await prepare('enable', current.generation));
  current = await installation();
  await deploy('start');
  grant = await grantCompany(company.id);
  companyGrants.push(grant.role.id);
  await expect(page.getByRole('heading', { name: /Records · 1\.1\.0/ })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText('Проверка сохранения')).toBeVisible();
  const infraPackage = await api(
    'POST',
    '/platform/packages',
    fs.readFileSync(infrastructure.path),
  );
  expect(infraPackage.package_sha256).toBe(infrastructure.sha);
  await apply(await prepare('install', 0, infraPackage.id));
  let infraInstallation = await installation(infrastructure.id);
  expect(infraInstallation).toBeTruthy();
  await deploy('provision', infraInstallation);
  await deploy('start', infraInstallation);
  await apply(await prepare('enable', infraInstallation.generation, infraPackage.id));
  infraInstallation = await installation(infrastructure.id);
  await deploy('start', infraInstallation);
  await grantCompany(company.id, infrastructure.permissions);
  await expect(page.getByRole('link', { name: 'Network devices', exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('link', { name: 'Add device', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Add device' })).toBeVisible();
  await page.locator('#module-field-name').fill('Рабочее оборудование');
  await response(
    page,
    'POST',
    `/api/v1/companies/${company.id}/modules/${infrastructure.id}/operations/items-create`,
    () => page.getByRole('button', { name: 'Create', exact: true }).click(),
  );
  await page.getByRole('link', { name: 'Network devices', exact: true }).click();
  await expect(page.getByText('Рабочее оборудование')).toBeVisible();
  const apiPackage = await api('POST', '/platform/packages', fs.readFileSync(apiOnly.path));
  expect(apiPackage.package_sha256).toBe(apiOnly.sha);
  await apply(await prepare('install', 0, apiPackage.id));
  let apiInstallation = await installation(apiOnly.id);
  expect(apiInstallation).toBeTruthy();
  await deploy('provision', apiInstallation);
  await deploy('start', apiInstallation);
  await apply(await prepare('enable', apiInstallation.generation, apiPackage.id));
  apiInstallation = await installation(apiOnly.id);
  await deploy('start', apiInstallation);
  await grantCompany(company.id, apiOnly.permissions);
  const apiOnlyResponse = await api(
    'POST',
    `/companies/${company.id}/modules/${apiOnly.id}/operations/items-read`,
    {},
  );
  expect(apiOnlyResponse.body.items).toEqual([]);
  const finalCatalog = await api('GET', `/companies/${company.id}/ui/navigation`);
  expect(
    finalCatalog.modules.some(
      (item: { module_id: string }) => item.module_id === infrastructure.id,
    ),
  ).toBe(true);
  expect(
    finalCatalog.modules.some((item: { module_id: string }) => item.module_id === apiOnly.id),
  ).toBe(false);
  const activeJournal = await openJournal();
  const assignments = await api(
    'GET',
    `/companies/${company.id}/members/${grant.member.id}/roles?limit=100`,
  );
  for (const assigned of assignments.items) {
    if (companyGrants.includes(assigned.id))
      await api(
        'DELETE',
        `/companies/${company.id}/members/${grant.member.id}/roles/${assigned.id}`,
      );
  }
  await denied(activeJournal.session, company.id);
  const forbidden = await page.request.post(
    state.coreUrl +
      `/api/v1/companies/${company.id}/ui/modules/${business.id}/pages/journal/sessions`,
    { headers: { Authorization: token }, data: { revision: activeJournal.revision } },
  );
  expect(forbidden.status()).toBe(404);
  expect((await page.request.head(activeJournal.entry)).status()).toBe(404);
  await expect(page.getByRole('link', { name: 'New record', exact: true })).toHaveCount(0, {
    timeout: 60_000,
  });
  await expect(page.getByText('Проверка сохранения')).toHaveCount(0);
  await grantCompany(company.id);
  const beforeDisable = await openJournal();
  expect((await page.request.head(beforeDisable.entry)).status()).toBe(200);
  await apply(await prepare('disable', current.generation));
  await denied(beforeDisable.session, company.id);
  expect((await page.request.head(beforeDisable.entry)).status()).toBe(404);
  await api('POST', `/platform/package-publishers/${publisher.id}/revoke`);
  const afterRevocation = await api('GET', `/companies/${company.id}/ui/navigation`);
  expect(
    afterRevocation.modules.some((m: { module_id: string }) => m.module_id === infrastructure.id),
  ).toBe(false);
});

test('real company CRUD, employee, invitation, RBAC role and permission persistence', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Компании', exact: true }).first().click();
  await page.getByRole('button', { name: 'Создать компанию', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Северная сеть');
  await page.getByLabel('Адресное имя', { exact: true }).fill('north-' + randomUUID().slice(0, 8));
  const created = await response(page, 'POST', '/api/v1/companies', () => dialogSave(page));
  const company = await created.json();
  await page.getByRole('link', { name: 'Северная сеть', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Северная сеть', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Сотрудники', exact: true }).first().click();
  await page.getByRole('button', { name: 'Добавить сотрудника' }).click();
  await page.getByLabel('Имя', { exact: true }).fill('Сергей Инженеров');
  await page.getByLabel('Должность', { exact: true }).fill('Сетевой инженер');
  await response(page, 'POST', `/api/v1/companies/${company.id}/employees`, () => dialogSave(page));
  await expect(page.getByRole('button', { name: 'Сергей Инженеров', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Роли и права', exact: true }).first().click();
  await page.getByRole('button', { name: 'Создать роль', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Инженер сети');
  await page.getByLabel('Код роли', { exact: true }).fill('network-engineer');
  const roleResponse = await response(page, 'POST', `/api/v1/companies/${company.id}/roles`, () =>
    dialogSave(page),
  );
  const role = await roleResponse.json();
  await page.getByRole('button', { name: 'Инженер сети', exact: true }).click();
  await page.getByRole('button', { name: 'Права роли', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const permission = page
    .getByRole('dialog')
    .locator('label')
    .filter({ hasText: 'core.employees.read' })
    .getByRole('checkbox');
  await permission.click();
  await response(page, 'PUT', `/api/v1/companies/${company.id}/roles/${role.id}/permissions`, () =>
    dialogSave(page),
  );
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('link', { name: 'Приглашения', exact: true }).first().click();
  await page.getByRole('button', { name: 'Пригласить', exact: true }).click();
  await page.getByLabel('Email получателя', { exact: true }).fill('engineer@example.test');
  const issued = await response(page, 'POST', `/api/v1/companies/${company.id}/invitations`, () =>
    dialogSave(page),
  );
  const invitation = (await issued.json()).invitation;
  await expect(page.getByLabel('Одноразовый секрет приглашения')).toHaveValue(/.{40,}/);
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  await expect(page.getByLabel('Одноразовый секрет приглашения')).not.toBeVisible();
  await page.getByRole('button', { name: 'engineer@example.test', exact: true }).click();
  await response(
    page,
    'DELETE',
    `/api/v1/companies/${company.id}/invitations/${invitation.id}`,
    () =>
      page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Подтвердить', exact: true })
        .click(),
  );
  await page.getByRole('button', { name: 'Пригласить', exact: true }).click();
  await page.getByLabel('Email получателя', { exact: true }).fill('member@example.test');
  await page
    .getByRole('dialog')
    .getByRole('checkbox', { name: /Инженер сети/ })
    .click();
  const memberInvitation = await response(
    page,
    'POST',
    `/api/v1/companies/${company.id}/invitations`,
    () => dialogSave(page),
  );
  const invitationSecret = (await memberInvitation.json()).secret as string;
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  const memberContext = await page.context().browser()!.newContext({ baseURL: state.baseUrl });
  try {
    const memberPage = await memberContext.newPage();
    await login(memberPage, 'member');
    await memberPage.getByRole('link', { name: 'Компании', exact: true }).first().click();
    await memberPage.getByRole('button', { name: 'Принять приглашение', exact: true }).click();
    await memberPage.getByLabel('Компания · UUID', { exact: true }).fill(company.id);
    await memberPage.getByLabel('Секрет приглашения', { exact: true }).fill(invitationSecret);
    await response(memberPage, 'POST', '/api/v1/invitations/accept', () => dialogSave(memberPage));
    await memberPage.getByRole('link', { name: 'Северная сеть', exact: true }).click();
    await expect(
      memberPage.getByRole('heading', { name: 'Северная сеть', exact: true }),
    ).toBeVisible();
    await expect(memberPage.getByRole('button', { name: 'Изменить', exact: true })).toHaveCount(0);
    await memberPage.getByRole('link', { name: 'Сотрудники', exact: true }).first().click();
    await expect(
      memberPage.getByRole('button', { name: 'Сергей Инженеров', exact: true }),
    ).toBeVisible();
  } finally {
    await memberContext.close();
  }
});

test('signed .xpkg upload, exact server plan approval and separate trusted executor apply', async ({
  page,
}) => {
  test.setTimeout(300000);
  await login(page);
  await page.getByRole('link', { name: 'Издатели', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить издателя' }).click();
  await page.getByLabel('Идентификатор', { exact: true }).fill(state.publisher);
  await page.getByLabel('Название', { exact: true }).fill('Тестовый издатель Console');
  await response(page, 'POST', '/api/v1/platform/package-publishers', () => dialogSave(page));
  await page.getByRole('link', { name: 'Тестовый издатель Console', exact: true }).click();
  await page.getByRole('button', { name: 'Ключ', exact: true }).click();
  await page.getByLabel('Идентификатор ключа', { exact: true }).fill('test-key');
  await page.getByLabel('Публичный ключ · Base64', { exact: true }).fill(state.publicKey);
  await dialogSave(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await page.getByLabel('Разрешённые пространства', { exact: true }).fill(state.namespace);
  await dialogSave(page);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('link', { name: 'Пакеты', exact: true }).click();
  await page.getByLabel('Файл пакета .xpkg').setInputFiles(state.package);
  await response(page, 'POST', '/api/v1/platform/packages', () =>
    page.getByRole('button', { name: 'Загрузить пакет', exact: true }).click(),
  );
  await page.getByRole('link', { name: 'hello-console', exact: true }).click();
  const prepared = await response(page, 'POST', '/api/v1/platform/module-install-plans', () =>
    page.getByRole('button', { name: 'Подготовить установку' }).click(),
  );
  const plan = await prepared.json();
  await expect(page.getByTestId('plan-digest')).toHaveText(plan.digest);
  expect(plan.plan.package_sha256).toBe(state.packageSha);
  await page.getByRole('button', { name: 'Одобрить план', exact: true }).click();
  await response(page, 'POST', `/api/v1/platform/module-install-plans/${plan.id}/approve`, () =>
    page.getByRole('alertdialog').getByRole('button', { name: 'Одобрить', exact: true }).click(),
  );
  await expect(page.getByTestId('awaiting-trusted-executor')).toBeVisible();
  await expect(page.getByRole('button', { name: /Применить|Запустить CLI/ })).toHaveCount(0);
  // Trusted test operator is a DIFFERENT process using the real Core CLI and a restricted SQL role.
  const control = path.join(state.operatorDirectory, randomUUID() + '.request.json');
  fs.writeFileSync(control, JSON.stringify({ plan_id: plan.id, digest: plan.digest }), {
    mode: 0o600,
  });
  await expect(page.getByRole('heading', { name: 'План применён', exact: true })).toBeVisible({
    timeout: 60000,
  });
  await page.getByRole('link', { name: 'Открыть установленные модули' }).click();
  await page.getByRole('link', { name: 'hello-console', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'hello-console', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Включить', exact: true }).click();
  const enabledPlan = await response(page, 'POST', '/api/v1/platform/module-install-plans', () =>
    dialogSave(page, 'Подготовить'),
  );
  const enable = await enabledPlan.json();
  expect(enable.plan.ready).toBe(false);
  expect(enable.plan.blockers).toContain('runtime_not_healthy');
  await expect(page.getByRole('button', { name: 'Одобрить план', exact: true })).toBeDisabled();
  await page.getByRole('link', { name: 'Серверы развёртывания', exact: true }).click();
  await page.getByRole('button', { name: 'Зарегистрировать host', exact: true }).click();
  for (const [label, value] of [
    ['Host UUID', state.deployment.id],
    ['Название', state.deployment.name],
    ['Issuer', state.deployment.issuer],
    ['Subject deployment identity', state.deployment.subject],
    ['Client ID deployment identity', state.deployment.client_id],
    ['Rootless Docker engine ID', state.deployment.engine_id],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await select(page, 'Платформа', state.platform === 'linux/amd64' ? 'Linux amd64' : 'Linux arm64');
  await response(page, 'POST', '/api/v1/platform/deployment-hosts', () => dialogSave(page));
  if (state.nativeRuntime)
    fs.writeFileSync(
      path.join(state.operatorDirectory, randomUUID() + '.request.json'),
      JSON.stringify({ operation: 'start-agent' }),
      { mode: 0o600 },
    );
  await page.getByRole('link', { name: 'Установленные модули', exact: true }).click();
  await page.getByRole('link', { name: 'hello-console', exact: true }).click();
  await page.getByRole('link', { name: 'Управление', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Развернуть', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Развернуть', exact: true }).click();
  const deploymentResponse = await response(page, 'POST', '/api/v1/platform/deployment-plans', () =>
    dialogSave(page, 'Подготовить'),
  );
  const deployment = await deploymentResponse.json();
  expect(deployment.body.expected_deployment_generation).toBe(0);
  await page.getByRole('button', { name: 'Одобрить и поставить в очередь', exact: true }).click();
  const queued = await response(
    page,
    'POST',
    `/api/v1/platform/deployment-plans/${deployment.id}/approve`,
    () =>
      page.getByRole('alertdialog').getByRole('button', { name: 'Одобрить', exact: true }).click(),
  );
  const provisionJob = await queued.json();
  expect(provisionJob.state).toBe('queued');
  await expect(page.getByRole('heading', { name: 'Задание поставлено в очередь' })).toBeVisible();
  await page.getByRole('link', { name: 'Отслеживать выполнение', exact: true }).click();
  await page.getByRole('tab', { name: 'Задания', exact: true }).click();
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: provisionJob.job_id })
      .getByText(state.nativeRuntime ? 'Завершено' : 'В очереди', { exact: true }),
  ).toBeVisible({ timeout: 90000 });
  if (state.nativeRuntime) {
    await page.getByRole('tab', { name: 'Обзор', exact: true }).click();
    await page.getByRole('button', { name: 'Запустить', exact: true }).click();
    const startPrepared = await response(page, 'POST', '/api/v1/platform/deployment-plans', () =>
      dialogSave(page, 'Подготовить'),
    );
    const startPlan = await startPrepared.json();
    await page.getByRole('button', { name: 'Одобрить и поставить в очередь', exact: true }).click();
    const started = await response(
      page,
      'POST',
      `/api/v1/platform/deployment-plans/${startPlan.id}/approve`,
      () =>
        page
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Одобрить', exact: true })
          .click(),
    );
    const startJob = await started.json();
    await page.getByRole('link', { name: 'Отслеживать выполнение', exact: true }).click();
    await page.getByRole('tab', { name: 'Задания', exact: true }).click();
    await expect(
      page
        .getByRole('row')
        .filter({ hasText: startJob.job_id })
        .getByText('Завершено', { exact: true }),
    ).toBeVisible({ timeout: 90000 });
    await page.getByRole('tab', { name: 'Здоровье', exact: true }).click();
    await expect(
      page
        .getByRole('tabpanel', { name: 'Здоровье', exact: true })
        .getByText('Исправен', { exact: true }),
    ).toBeVisible({ timeout: 90000 });
    await page.screenshot({
      path: 'reports/console-screenshots/runtime-healthy.png',
      animations: 'disabled',
    });
    await page.getByRole('link', { name: 'Установленные модули', exact: true }).click();
    await page.getByRole('link', { name: 'hello-console', exact: true }).click();
    await page.getByRole('button', { name: 'Включить', exact: true }).click();
    const enablePrepared = await response(
      page,
      'POST',
      '/api/v1/platform/module-install-plans',
      () => dialogSave(page, 'Подготовить'),
    );
    const readyEnable = await enablePrepared.json();
    expect(readyEnable.plan.ready).toBe(true);
    await page.getByRole('button', { name: 'Одобрить план', exact: true }).click();
    await response(
      page,
      'POST',
      `/api/v1/platform/module-install-plans/${readyEnable.id}/approve`,
      () =>
        page
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Одобрить', exact: true })
          .click(),
    );
    fs.writeFileSync(
      path.join(state.operatorDirectory, randomUUID() + '.request.json'),
      JSON.stringify({ plan_id: readyEnable.id, digest: readyEnable.digest }),
      { mode: 0o600 },
    );
    await expect(page.getByRole('heading', { name: 'План применён', exact: true })).toBeVisible({
      timeout: 60000,
    });
    await page.getByRole('link', { name: 'Открыть установленные модули' }).click();
    await page.getByRole('link', { name: 'hello-console', exact: true }).click();
    await page.getByRole('link', { name: 'Управление', exact: true }).click();
    await page.getByRole('button', { name: 'Остановить', exact: true }).click();
    const stopResponse = await response(page, 'POST', '/api/v1/platform/deployment-plans', () =>
      dialogSave(page, 'Подготовить'),
    );
    const stop = await stopResponse.json();
    expect(stop.body.expected_deployment_generation).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Одобрить и поставить в очередь', exact: true }).click();
    await response(page, 'POST', `/api/v1/platform/deployment-plans/${stop.id}/approve`, () =>
      page.getByRole('alertdialog').getByRole('button', { name: 'Одобрить', exact: true }).click(),
    );
    await page.getByRole('link', { name: 'Отслеживать выполнение', exact: true }).click();
    await expect(
      page
        .locator('dd')
        .filter({ hasText: /^Остановлен$/ })
        .first(),
    ).toBeVisible({ timeout: 90000 });
  }
});

test('non-admin cannot open platform management; no hidden controls grant access', async ({
  page,
}) => {
  const protectedRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/core-api\/api\/v1\/platform\/(packages|module-installations)/.test(request.url()))
      protectedRequests.push(request.url());
  });
  await login(page, 'member');
  await expect(page.getByRole('link', { name: 'Издатели', exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    history.pushState(null, '', '/admin/modules/packages');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: 'Раздел недоступен' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Загрузить пакет', exact: true })).toHaveCount(0);
  expect(protectedRequests).toEqual([]);
  await page.evaluate(() => {
    history.pushState(null, '', '/addresses');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  if (state.erp)
    await expect(page.getByText('Выберите компанию для работы с инфраструктурой.')).toBeVisible();
  else await expect(page.getByTestId('erp-migration-boundary')).toBeVisible();
  await expect(page.locator('input[type=password]')).toHaveCount(0);
});

test('real duplicate and malformed uploads, revoked trust, offline services and memory-only reload', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Пакеты', exact: true }).click();
  await page.getByLabel('Файл пакета .xpkg').setInputFiles(state.package);
  const duplicate = await response(page, 'POST', '/api/v1/platform/packages', () =>
    page.getByRole('button', { name: 'Загрузить пакет', exact: true }).click(),
  );
  // Chromium may evict a large upload's inspector body; verify the persisted registry instead.
  expect(duplicate.status()).toBe(200);
  await expect(page.getByRole('link', { name: 'hello-console', exact: true })).toHaveCount(1);
  await page.getByLabel('Файл пакета .xpkg').setInputFiles({
    name: 'malformed.xpkg',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a ZIP package'),
  });
  const invalid = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/platform/packages'),
  );
  await page.getByRole('button', { name: 'Загрузить пакет', exact: true }).click();
  expect([400, 422]).toContain((await invalid).status());
  await expect(page.getByTestId('api-error')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Загрузить пакет', exact: true })).toBeEnabled();

  await page.getByRole('link', { name: 'Издатели', exact: true }).click();
  await page.getByRole('link', { name: 'Тестовый издатель Console', exact: true }).click();
  await page.getByRole('button', { name: 'test-key', exact: true }).click();
  await page.getByRole('button', { name: 'Отозвать ключ', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Подтвердить', exact: true })
    .click();
  await expect(page.getByRole('alertdialog')).not.toBeVisible();
  await page.getByRole('link', { name: 'Пакеты', exact: true }).click();
  await page.getByRole('link', { name: 'hello-console', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Подготовить установку', exact: true }),
  ).toBeDisabled();
  await expect(page.getByText('Отсутствует', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Пакеты', exact: true }).first().click();
  const offline = '**/core-api/api/v1/platform/packages?*';
  await page.route(offline, (r) => r.abort('connectionrefused'));
  await page.getByRole('button', { name: 'Обновить', exact: true }).click();
  await expect(page.getByTestId('api-error')).toContainText('Сервис недоступен');
  await page.unroute(offline);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByRole('link', { name: 'hello-console', exact: true })).toBeVisible();
  await expect(page.getByTestId('api-error')).not.toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/login/);
  // Network fault injection only: no forged token, API success or authority response.
  const discovery = state.issuer + '/.well-known/openid-configuration';
  await page.route(discovery, (r) => r.abort('connectionrefused'));
  await page.getByRole('button', { name: 'Войти через Keycloak' }).click();
  await expect(page.getByText('Не удалось начать вход.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Войти через Keycloak' })).toBeEnabled();
  await expect(page).toHaveURL(/\/login/);
});

test('one PKCE session reaches real ERP with explicit company bindings and no password fallback', async ({
  page,
}) => {
  test.skip(!state.erp, 'Use --erp with a reviewed backend for the separate shared-session check');
  let token = '';
  const legacyAuth: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/core-api/api/v1/')) token = request.headers()['authorization'] ?? token;
    if (/^\/api\/v1\/auth\/(?:login|refresh)$/.test(path)) legacyAuth.push(path);
  });
  await login(page);
  await page.getByRole('link', { name: 'Компании', exact: true }).first().click();
  await page.getByRole('button', { name: 'Создать компанию', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Сеть ERP SSO');
  await page
    .getByLabel('Адресное имя', { exact: true })
    .fill('erp-sso-' + randomUUID().slice(0, 8));
  const created = await response(page, 'POST', '/api/v1/companies', () => dialogSave(page));
  const company = await created.json();
  await page.getByRole('link', { name: 'Сеть ERP SSO', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Сеть ERP SSO', exact: true })).toBeVisible();
  // An existing Core membership is not sufficient to claim somebody's ERP identity.
  await page.getByRole('link', { name: 'Карта и адреса', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Доступ к ERP не подтверждён' })).toBeVisible();
  const message = path.join(state.operatorDirectory, randomUUID() + '.request.json');
  fs.writeFileSync(message, JSON.stringify({ operation: 'bind-erp', company_id: company.id }));
  await expect
    .poll(() => fs.existsSync(message.replace(/\.json$/, '.done')), { timeout: 30000 })
    .toBe(true);
  const context = await response(page, 'GET', '/api/v1/auth/platform-context', () =>
    page.getByRole('button', { name: 'Повторить', exact: true }).click(),
  );
  const body = await context.json();
  expect(body.core_company_id).toBe(company.id);
  expect(body.company.id).toBe(state.erp!.company_id);
  expect(body.user.id).toBe(state.erp!.user_id);
  await expect(page.getByTestId('unified-erp-map')).toBeVisible();
  await expect(page.getByTestId('address-search-input')).toBeVisible();
  // Same actual IdP JWT is checked by each backend for its OWN explicit audience.
  const headers = {
    Authorization: token,
    'X-Core-Company-Id': company.id,
    'X-Company-Id': String(body.company.id),
  };
  const read = await page.request.get(state.baseUrl + '/api/v1/map/markers', { headers });
  expect(read.status()).toBe(200);
  const written = await page.request.post(state.baseUrl + '/api/v1/map/markers', {
    headers,
    data: {
      name: 'Узел SSO',
      point_type: 'network_node',
      visibility: 'private',
      latitude: 55.75,
      longitude: 37.6,
      icon_name: 'network-node',
    },
  });
  expect(written.status()).toBe(201);
  const marker = await written.json();
  expect(marker.owner_user_id).toBe(body.user.id);
  const persisted = await page.request.get(state.baseUrl + '/api/v1/map/markers', { headers });
  expect((await persisted.json()).some((item: { id: number }) => item.id === marker.id)).toBe(true);
  const other = await page.request.get(state.baseUrl + '/api/v1/map/markers', {
    headers: { ...headers, 'X-Company-Id': String(body.company.id + 1) },
  });
  expect(other.status()).toBe(403);
  const denied = await page.request.get(state.baseUrl + '/api/v1/map/markers', {
    headers: { ...headers, 'X-Core-Company-Id': randomUUID() },
  });
  expect(denied.status()).toBe(403);
  expect(legacyAuth).toEqual([]);
  await expect(page.locator('iframe')).toHaveCount(0);
  fs.mkdirSync('reports/console-screenshots', { recursive: true });
  await page.screenshot({
    path: 'reports/console-screenshots/unified-erp-sso.png',
    animations: 'disabled',
  });
  await page.getByRole('link', { name: 'Компании', exact: true }).first().click();
  await expect(page).toHaveURL(/\/companies$/);
});
