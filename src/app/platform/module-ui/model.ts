/** Bounded projection of the server-filtered signed UI. Never accepts templates or URLs. */
export interface LocalText {
  ru: string;
  en: string;
}
export interface ModuleGroup {
  id: string;
  title: LocalText;
  order: number;
}
export interface ModuleNavigation {
  id: string;
  group: string | null;
  title: LocalText;
  icon: string;
  order: number;
  page: string;
  permission: string;
}
export interface ModuleSlot {
  id: string;
  slot: 'core.module-workspace.actions';
  title: LocalText;
  icon: string;
  page: string;
  permission: string;
  order: number;
}
export interface ModuleColumn {
  key: string;
  title: LocalText;
  type: 'string' | 'number' | 'boolean' | 'date' | 'status';
}
export interface ModuleField {
  key: string;
  title: LocalText;
  description: LocalText | null;
  minimum: number | null;
  maximum: number | null;
  initial: string | number | boolean | null;
  type: 'text' | 'textarea' | 'number' | 'boolean' | 'select';
  required: boolean;
  max_length: number | null;
  options: string[];
}
export interface ModuleAction {
  id: string;
  title: LocalText;
  operation: string;
  permission: string;
  confirmation: 'none' | 'required';
  on_success: 'refresh' | 'stay';
}
export interface FrameOperation {
  id: string;
  effect: 'read' | 'write' | 'destructive';
  confirmation: LocalText | null;
}
export interface ModulePage {
  operations?: FrameOperation[];
  id: string;
  title: LocalText;
  description: LocalText | null;
  permission: string;
  type: 'table' | 'details' | 'form' | 'isolated-web-v1';
  source: string | null;
  columns: ModuleColumn[];
  fields: ModuleField[];
  actions: ModuleAction[];
  details_page: string | null;
}
export interface ModuleUI {
  customRevision?: string;
  schema_version: 1;
  module_id: string;
  namespace: string;
  package_sha256: string;
  revision: string;
  groups: ModuleGroup[];
  navigation: ModuleNavigation[];
  slots: ModuleSlot[];
  pages: ModulePage[];
}
export interface ModuleCatalog {
  company_id: string;
  modules: ModuleUI[];
}
export interface NavGroup {
  id: string;
  title: string | null;
  order: number;
  items: { id: string; label: string; path: string; icon: string; order: number }[];
}

const id = /^[a-z][a-z0-9-]{0,62}$/;
const reserved = new Set([
  'admin',
  'administration',
  'login',
  'auth',
  'profile',
  'account',
  'identity',
  'core',
  'xarionix-core',
]);
const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
const contextKeys = new Set([
  'actor_id',
  'company_id',
  'installation_id',
  'request_id',
  'user_id',
  'deployment_generation',
  'installation_generation',
  'deadline',
  'permission',
  'operation_id',
  'module_id',
  'context',
  'login',
  'identity',
  'session',
  'authorization',
  'cookie',
  'key',
]);
const reservedLabels = new Set([
  'xarionix',
  'xarionix core',
  'keycloak',
  'администрирование',
  'administration',
  'platform admin',
  'вход',
  'войти',
  'вход в систему',
  'авторизация',
  'log in',
  'login',
  'sign in',
  'профиль',
  'profile',
]);
const credentials =
  /парол|секретн(?:ый|ого) ключ|код подтверждения|одноразов[\p{L}\d_]* код|токен|password|passcode|passphrase|token|secret|credential|(?:^|[^\p{L}\d_])(?:otp|mfa|2fa|pin)(?:$|[^\p{L}\d_])|private key/u;
const control = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u;
const groupId = /^[a-z][a-z0-9_]{0,39}\.[a-z][a-z0-9-]{0,39}$/;
const permission = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*\.[a-z][a-z0-9_]*$/;
const digest = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const moduleIcons = new Set([
  'lucideActivity',
  'lucideBox',
  'lucideBuilding2',
  'lucideCable',
  'lucideCircleHelp',
  'lucideClipboard',
  'lucideFileText',
  'lucideList',
  'lucideNetwork',
  'lucidePackage',
  'lucideRadioTower',
  'lucideServer',
  'lucideTable',
  'lucideWrench',
]);
function record(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value))
  )
    throw new Error('module_ui_invalid');
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).some((key) => unsafe.has(key))) throw new Error('module_ui_invalid');
  return obj;
}
function closed(value: Record<string, unknown>, fields: string[]): void {
  if (Object.keys(value).some((key) => !fields.includes(key))) throw new Error('module_ui_invalid');
}
function string(value: unknown, pattern: RegExp, limit = 120): string {
  if (
    typeof value !== 'string' ||
    value.length > limit ||
    control.test(value) ||
    !pattern.test(value)
  )
    throw new Error('module_ui_invalid');
  return value;
}
function label(value: unknown, limit = 80): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    Array.from(value).length > limit ||
    value !== value.normalize() ||
    control.test(value)
  )
    throw new Error('module_ui_invalid');
  const folded = value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
  if (reservedLabels.has(folded) || credentials.test(folded)) throw new Error('module_ui_invalid');
  return value;
}
function text(value: unknown): LocalText {
  const obj = record(value);
  closed(obj, ['ru', 'en']);
  return { ru: label(obj['ru']), en: label(obj['en']) };
}
function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('module_ui_invalid');
  return value;
}
function order(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 100 || (value as number) > 900)
    throw new Error('module_ui_invalid');
  return value as number;
}
function unique(values: { id: string }[]): void {
  if (new Set(values.map((value) => value.id)).size !== values.length)
    throw new Error('module_ui_invalid');
}
function fieldKey(key: unknown): string {
  const parsed = string(key, /^[a-z][a-z0-9_]{0,39}$/, 40);
  if (unsafe.has(parsed)) throw new Error('module_ui_invalid');
  return parsed;
}
function bound(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > 1_000_000_000)
    throw new Error('module_ui_invalid');
  return value;
}
export function validFieldValue(
  field: ModuleField,
  value: unknown,
): value is string | number | boolean {
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'number')
    return (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= (field.minimum ?? -1_000_000_000) &&
      value <= (field.maximum ?? 1_000_000_000)
    );
  return (
    typeof value === 'string' &&
    (!field.required || !!value.trim()) &&
    Array.from(value).length <= (field.max_length ?? 512) &&
    (field.type !== 'select' || field.options.includes(value))
  );
}
function parseField(value: unknown): ModuleField {
  const f = record(value);
  closed(f, [
    'key',
    'title',
    'description',
    'type',
    'required',
    'max_length',
    'options',
    'minimum',
    'maximum',
    'initial',
  ]);
  if (typeof f['required'] !== 'boolean') throw new Error('module_ui_invalid');
  const field: ModuleField = {
    key: fieldKey(f['key']),
    title: text(f['title']),
    description: f['description'] == null ? null : text(f['description']),
    type: string(f['type'], /^(text|textarea|number|boolean|select)$/) as ModuleField['type'],
    required: f['required'],
    max_length: f['max_length'] === null ? null : orderMax(f['max_length'], 512),
    options: array(f['options'], 24).map((option) => label(option)),
    minimum: bound(f['minimum']),
    maximum: bound(f['maximum']),
    initial: null,
  };
  if (
    credentials.test(field.key.replaceAll('_', ' ')) ||
    contextKeys.has(field.key) ||
    field.key.endsWith('_key') ||
    (field.max_length !== null && !['text', 'textarea'].includes(field.type)) ||
    (field.type === 'select') !== field.options.length > 0 ||
    new Set(field.options).size !== field.options.length ||
    (field.type !== 'number' && (field.minimum !== null || field.maximum !== null)) ||
    (field.minimum !== null && field.maximum !== null && field.minimum > field.maximum)
  )
    throw new Error('module_ui_invalid');
  const initial = f['initial'];
  if (initial != null) {
    if (
      !validFieldValue(field, initial) ||
      (typeof initial === 'number' && !Number.isInteger(initial)) ||
      (typeof initial === 'string' && control.test(initial))
    )
      throw new Error('module_ui_invalid');
    field.initial =
      typeof initial === 'string' && initial.length > 0 ? label(initial, 512) : initial;
  }
  return field;
}
function parsePage(entry: unknown): ModulePage {
  const row = record(entry);
  closed(row, [
    'id',
    'title',
    'permission',
    'type',
    'source',
    'columns',
    'fields',
    'actions',
    'details_page',
    'description',
  ]);
  const type = string(row['type'], /^(table|details|form)$/) as ModulePage['type'];
  const columns = array(row['columns'], 16).map((column): ModuleColumn => {
    const col = record(column);
    closed(col, ['key', 'title', 'type']);
    return {
      key: fieldKey(col['key']),
      title: text(col['title']),
      type: string(col['type'], /^(string|number|boolean|date|status)$/) as ModuleColumn['type'],
    };
  });
  const fields = array(row['fields'], 24).map(parseField);
  const actions = array(row['actions'], 8).map((action): ModuleAction => {
    const a = record(action);
    closed(a, ['id', 'title', 'operation', 'permission', 'confirmation', 'on_success']);
    return {
      id: string(a['id'], id, 63),
      title: text(a['title']),
      operation: string(a['operation'], id, 63),
      permission: string(a['permission'], permission),
      confirmation: string(a['confirmation'], /^(none|required)$/) as ModuleAction['confirmation'],
      on_success: string(a['on_success'], /^(refresh|stay)$/) as ModuleAction['on_success'],
    };
  });
  unique(actions);
  if ((type !== 'table' && row['details_page'] !== null) || (type === 'details' && actions.length))
    throw new Error('module_ui_invalid');
  if (
    new Set(columns.map((item) => item.key)).size !== columns.length ||
    new Set(fields.map((item) => item.key)).size !== fields.length
  )
    throw new Error('module_ui_invalid');
  if (
    (type === 'form' &&
      (fields.length === 0 ||
        columns.length > 0 ||
        row['source'] !== null ||
        actions.length === 0)) ||
    (type !== 'form' &&
      (columns.length === 0 ||
        fields.length > 0 ||
        row['source'] === null ||
        !string(row['permission'], permission).endsWith('.read')))
  )
    throw new Error('module_ui_invalid');
  return {
    id: string(row['id'], id, 63),
    title: text(row['title']),
    permission: string(row['permission'], permission),
    description: row['description'] == null ? null : text(row['description']),
    type,
    source: row['source'] === null ? null : string(row['source'], id, 63),
    columns,
    fields,
    actions,
    details_page: row['details_page'] === null ? null : string(row['details_page'], id, 63),
  };
}
function isolatedPage(entry: unknown): ModulePage {
  const page = record(entry);
  closed(page, ['id', 'permission', 'title', 'operations']);
  const operations = array(page['operations'], 16).map((value): FrameOperation => {
    const op = record(value);
    closed(op, ['id', 'effect', 'confirmation']);
    const effect = op['effect'];
    if (effect !== 'read' && effect !== 'write' && effect !== 'destructive')
      throw new Error('module_effect_invalid');
    return {
      id: string(op['id'], id, 63),
      effect,
      confirmation:
        effect === 'read' && op['confirmation'] === null ? null : text(op['confirmation']),
    };
  });
  unique(operations);
  if (!operations.length) throw new Error('module_empty');
  return {
    id: string(page['id'], id, 63),
    permission: string(page['permission'], permission),
    title: text(page['title']),
    operations,
    type: 'isolated-web-v1',
    description: null,
    actions: [],
    fields: [],
    columns: [],
    details_page: null,
    source: null,
  };
}

export function mergeCatalog(base: ModuleCatalog, custom: ModuleCatalog): ModuleCatalog {
  if (base.company_id !== custom.company_id) throw new Error('module_scope');
  const modules = base.modules.slice();
  for (const item of custom.modules) {
    const index = modules.findIndex((m) => m.module_id === item.module_id);
    if (index === -1) {
      modules.push(item);
      continue;
    }
    const current = modules[index];
    if (current.namespace !== item.namespace || current.package_sha256 !== item.package_sha256)
      throw new Error('module_version');
    const merged = {
      ...current,
      pages: [...current.pages, ...item.pages],
      groups: [...current.groups, ...item.groups],
      navigation: [...current.navigation, ...item.navigation],
      customRevision: item.revision,
    };
    unique(merged.pages);
    unique(merged.groups);
    unique(merged.navigation);
    modules[index] = merged;
  }
  unique(modules.map((m) => ({ id: m.namespace })));
  return { ...base, modules };
}

export function parseCatalog(value: unknown, isolated = false): ModuleCatalog {
  const root = record(value);
  closed(root, ['company_id', 'modules']);
  const modules = array(root['modules'], 128).map((item): ModuleUI => {
    const obj = record(item);
    closed(obj, [
      'schema_version',
      'module_id',
      'namespace',
      'package_sha256',
      'revision',
      'groups',
      'navigation',
      ...(isolated ? ['runtime', 'bridge_version'] : ['slots']),
      'pages',
    ]);
    const namespace = string(obj['namespace'], /^[a-z][a-z0-9_]{1,39}$/, 40);
    if (obj['schema_version'] !== 1 || reserved.has(namespace))
      throw new Error('module_ui_invalid');
    const groups = array(obj['groups'], 12).map((entry): ModuleGroup => {
      const row = record(entry);
      closed(row, ['id', 'title', 'order']);
      return {
        id: string(row['id'], groupId, 81),
        title: text(row['title']),
        order: order(row['order']),
      };
    });
    const navigation = array(obj['navigation'], 48).map((entry): ModuleNavigation => {
      const row = record(entry);
      closed(row, ['id', 'group', 'title', 'icon', 'order', 'page', 'permission']);
      const group =
        row['group'] === null
          ? null
          : string(
              row['group'],
              /^(infrastructure|modules|[a-z][a-z0-9_]{0,39}\.[a-z][a-z0-9-]{0,39})$/,
              81,
            );
      const icon = string(row['icon'], /^lucide[A-Za-z0-9]+$/, 32);
      if (!moduleIcons.has(icon)) throw new Error('module_ui_invalid');
      return {
        id: string(row['id'], id, 63),
        group,
        title: text(row['title']),
        icon,
        order: order(row['order']),
        page: string(row['page'], id, 63),
        permission: string(row['permission'], permission),
      };
    });
    if (isolated && (obj['runtime'] !== 'isolated-web-v1' || obj['bridge_version'] !== 1))
      throw new Error('module_protocol');
    const slots = array(isolated ? [] : obj['slots'], 8).map((entry): ModuleSlot => {
      const row = record(entry);
      closed(row, ['id', 'slot', 'title', 'icon', 'page', 'permission', 'order']);
      const icon = string(row['icon'], /^lucide[A-Za-z0-9]+$/, 32);
      if (!moduleIcons.has(icon)) throw new Error('module_ui_invalid');
      return {
        id: string(row['id'], id, 63),
        slot: string(row['slot'], /^core\.module-workspace\.actions$/) as ModuleSlot['slot'],
        title: text(row['title']),
        icon,
        page: string(row['page'], id, 63),
        permission: string(row['permission'], permission),
        order: order(row['order']),
      };
    });
    const pages = array(obj['pages'], 48).map(isolated ? isolatedPage : parsePage);
    unique(groups);
    unique(navigation);
    unique(slots);
    unique(pages);
    const moduleId = string(obj['module_id'], id, 63);
    if (moduleId.length < 2 || reserved.has(moduleId)) throw new Error('module_ui_invalid');
    const pageIds = new Set(pages.map((page) => page.id));
    const groupIds = new Set(groups.map((group) => group.id));
    if (
      groups.some((group) => !group.id.startsWith(`${namespace}.`)) ||
      pages.some(
        (page) =>
          reserved.has(page.id) ||
          (page.details_page !== null &&
            pages.find((p) => p.id === page.details_page)?.type !== 'details') ||
          !page.permission.startsWith(`${namespace}.`) ||
          page.actions.some((action) => !action.permission.startsWith(`${namespace}.`)),
      )
    )
      throw new Error('module_ui_invalid');
    if (
      navigation.some(
        (nav) =>
          !pageIds.has(nav.page) ||
          !nav.permission.startsWith(`${namespace}.`) ||
          pages.find((page) => page.id === nav.page)?.permission !== nav.permission ||
          (nav.group !== null &&
            !['infrastructure', 'modules'].includes(nav.group) &&
            !groupIds.has(nav.group)),
      )
    )
      throw new Error('module_ui_invalid');
    if (
      slots.some(
        (slot) =>
          !pageIds.has(slot.page) ||
          !slot.permission.startsWith(`${namespace}.`) ||
          pages.find((page) => page.id === slot.page)?.permission !== slot.permission,
      )
    )
      throw new Error('module_ui_invalid');
    return {
      schema_version: 1,
      module_id: moduleId,
      namespace,
      package_sha256: string(obj['package_sha256'], digest, 64),
      revision: string(obj['revision'], digest, 64),
      groups,
      navigation,
      slots,
      pages,
    };
  });
  unique(modules.map((module) => ({ id: module.module_id })));
  unique(modules.map((module) => ({ id: module.namespace })));
  return { company_id: string(root['company_id'], uuid, 36), modules };
}
/** A direct page must exactly match the last authorized catalog projection. */
export function checkPage(
  value: unknown,
  companyId: string,
  module: ModuleUI,
  page: ModulePage,
): void {
  const row = record(value);
  closed(row, [
    'schema_version',
    'module_id',
    'namespace',
    'company_id',
    'revision',
    'package_sha256',
    'page',
  ]);
  if (
    row['company_id'] !== companyId ||
    row['module_id'] !== module.module_id ||
    row['schema_version'] !== 1 ||
    row['namespace'] !== module.namespace ||
    row['revision'] !== module.revision ||
    row['package_sha256'] !== module.package_sha256
  )
    throw new Error('module_ui_changed');
  if (JSON.stringify(parsePage(row['page'])) !== JSON.stringify(page))
    throw new Error('module_ui_changed');
}
function orderMax(value: unknown, max: number): number {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > max)
    throw new Error('module_ui_invalid');
  return value as number;
}
export function locale(
  value: LocalText,
  language = typeof navigator === 'undefined' ? 'ru' : navigator.language,
): string {
  return language.toLowerCase().startsWith('en') ? value.en : value.ru;
}
export function navigationGroups(catalog: ModuleCatalog | null): NavGroup[] {
  if (!catalog) return [];
  const standard: Record<string, { title: string; order: number }> = {
    infrastructure: { title: 'Инфраструктура', order: 300 },
    modules: { title: 'Модули', order: 500 },
  };
  const groups = new Map<string, NavGroup>();
  for (const module of catalog.modules) {
    for (const own of module.groups)
      groups.set(own.id, { id: own.id, title: locale(own.title), order: own.order, items: [] });
    for (const entry of module.navigation) {
      const key = entry.group ?? `standalone:${module.module_id}:${entry.id}`;
      let group = groups.get(key);
      if (!group) {
        const built = standard[key];
        group = {
          id: key,
          title: built?.title ?? null,
          order: built?.order ?? entry.order,
          items: [],
        };
        groups.set(key, group);
      }
      group.items.push({
        id: `${module.module_id}:${entry.id}`,
        label: locale(entry.title),
        icon: entry.icon,
        order: entry.order,
        path: `/modules/${module.module_id}/pages/${entry.page}`,
      });
    }
  }
  return [...groups.values()]
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      ...group,
      items: group.items.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
export function workspaceSlots(catalog: ModuleCatalog | null): NavGroup['items'] {
  if (!catalog) return [];
  return catalog.modules
    .flatMap((module) =>
      module.slots.map((slot) => ({
        id: `${module.module_id}:${slot.id}`,
        label: locale(slot.title),
        icon: slot.icon,
        order: slot.order,
        path: `/modules/${module.module_id}/pages/${slot.page}`,
      })),
    )
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
