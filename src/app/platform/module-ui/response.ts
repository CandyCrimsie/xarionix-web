import type { ModuleColumn } from './model';

/** Module output remains untrusted even after package verification. */
export type Row = Record<string, string | number | boolean | null>;
const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const rowIdentifier = /^[A-Za-z0-9_-]{1,120}$/;
function record(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value))
  )
    throw new Error('module_response_invalid');
  return value as Record<string, unknown>;
}
export function gatewayBody(value: unknown): unknown {
  const envelope = record(value);
  if (
    !Object.hasOwn(envelope, 'request_id') ||
    typeof envelope['request_id'] !== 'string' ||
    !uuid.test(envelope['request_id']) ||
    !Object.hasOwn(envelope, 'body') ||
    Object.keys(envelope).length !== 2
  )
    throw new Error('module_response_invalid');
  return envelope['body'];
}
export function actionResponse(value: unknown, companyId: string): void {
  let budget = 10000;
  let characters = 262144;
  const visit = (item: unknown, depth: number): void => {
    if (--budget < 0 || depth > 16) throw new Error('module_response_invalid');
    if (item === null || typeof item === 'boolean') return;
    if (typeof item === 'string') {
      characters -= item.length;
      if (
        item.length > 4096 ||
        characters < 0 ||
        /[\u0000\u202A-\u202E\u2066-\u2069\p{Cs}]/u.test(item)
      )
        throw new Error('module_response_invalid');
      return;
    }
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (Array.isArray(item)) {
      if (item.length > 100) throw new Error('module_response_invalid');
      item.forEach((child) => visit(child, depth + 1));
      return;
    }
    const entries = Object.entries(record(item));
    if (entries.length > 100) throw new Error('module_response_invalid');
    for (const [key, child] of entries) {
      if (unsafe.has(key) || key.length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(key))
        throw new Error('module_response_invalid');
      if (key === 'company_id' && child !== companyId)
        throw new Error('module_response_company_mismatch');
      visit(child, depth + 1);
    }
  };
  visit(record(value), 0);
  if (new TextEncoder().encode(JSON.stringify(value)).length > 262144)
    throw new Error('module_response_invalid');
}
function validDate(value: string): boolean {
  if (
    !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2}))?$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    return false;
  const day = value.slice(0, 10);
  return new Date(day).toISOString().slice(0, 10) === day;
}
function safeRow(value: unknown, columns: ModuleColumn[]): Row {
  const raw = record(value);
  const row: Row = Object.create(null) as Row;
  if (Object.keys(raw).length > 40) throw new Error('module_response_invalid');
  for (const [key, cell] of Object.entries(raw)) {
    if (
      !/^[a-z][a-z0-9_]{0,39}$/.test(key) ||
      (cell !== null &&
        typeof cell !== 'string' &&
        typeof cell !== 'number' &&
        typeof cell !== 'boolean')
    )
      throw new Error('module_response_invalid');
    row[key] = cell;
  }
  for (const column of columns) {
    const cell = row[column.key];
    if (cell === null) continue;
    const type = column.type === 'number' || column.type === 'boolean' ? column.type : 'string';
    if (typeof cell !== type || (column.type === 'date' && !validDate(String(cell))))
      throw new Error('module_response_invalid');
  }
  return row;
}
export function rows(
  value: unknown,
  companyId: string,
  columns: ModuleColumn[] = [],
  requireId = false,
): Row[] {
  actionResponse(value, companyId);
  const source = record(value)['items'];
  if (!Array.isArray(source)) throw new Error('module_response_invalid');
  const records = source.map((item) => safeRow(item, columns));
  if (
    requireId &&
    (records.some((row) => typeof row['id'] !== 'string' || !rowIdentifier.test(row['id'])) ||
      new Set(records.map((row) => row['id'])).size !== records.length)
  )
    throw new Error('module_response_invalid');
  return records;
}
export function detail(
  value: unknown,
  companyId: string,
  columns: ModuleColumn[] = [],
  expectedId?: string,
): Row {
  actionResponse(value, companyId);
  const item = safeRow(record(value)['item'], columns);
  if (expectedId && Object.hasOwn(item, 'id') && item['id'] !== expectedId)
    throw new Error('module_response_invalid');
  return item;
}

const numbers = new Intl.NumberFormat('ru-RU');
const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const times = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
export function formatted(row: Row, column: ModuleColumn): string {
  const value = Object.hasOwn(row, column.key) ? row[column.key] : null;
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return numbers.format(value);
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (column.type === 'date') return (value.length === 10 ? dates : times).format(new Date(value));
  return value;
}
