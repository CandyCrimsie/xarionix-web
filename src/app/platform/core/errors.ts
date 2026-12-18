import { HttpErrorResponse } from '@angular/common/http';

export class CoreError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null = null,
    readonly fields: Record<string, string> = {},
    readonly outcome: 'not_started' | 'unknown' | null = null,
  ) {
    super(message);
  }
  get mfa(): boolean {
    return this.code === 'configured_recent_mfa_required';
  }
  get conflict(): boolean {
    return this.status === 409;
  }
}
const messages: Record<number, string> = {
  0: 'Сервис недоступен. Проверьте соединение.',
  400: 'Проверьте параметры запроса.',
  401: 'Сессия истекла. Войдите снова.',
  403: 'Недостаточно прав для этого действия.',
  404: 'Запись не найдена или недоступна.',
  408: 'Время загрузки истекло.',
  409: 'Данные изменились. Обновите их и проверьте действие заново.',
  413: 'Пакет превышает допустимый размер.',
  415: 'Сервис ожидает файл .xpkg.',
  422: 'Проверьте введённые данные.',
  429: 'Слишком много запросов. Повторите позже.',
  503: 'Сервис временно недоступен.',
};
const unknownOutcome = 'Результат операции неизвестен. Проверьте данные перед повтором.';
const codes: Record<string, string> = {
  gateway_timeout_not_started: 'Операция не началась до истечения времени ожидания.',
  gateway_agent_disconnected: 'Модуль временно недоступен. Соединение с агентом потеряно.',
  gateway_capacity_exceeded: 'Модуль занят. Дождитесь окончания других операций.',
  coordination_unavailable:
    'Сервис временно недоступен. Откройте страницу заново после восстановления.',
  coordination_contention:
    'Сервис занят. Повторно откройте страницу после окончания текущих операций.',
  frame_expired: 'Сеанс интерфейса истёк. Откройте страницу заново.',
  frame_lease_expired: 'Сеанс интерфейса прерван. Откройте страницу заново.',
  frame_revision_changed: 'Версия модуля изменилась. Откройте страницу заново.',

  configured_recent_mfa_required:
    'Требуется повторный вход с MFA. После входа заново проверьте план и подтвердите действие.',
  last_owner_required: 'Нельзя удалить или отключить последнего владельца.',
  last_platform_admin_required: 'Нельзя отключить последнего администратора платформы.',
  principal_human_required: 'Учётная запись ещё не допущена оператором как пользователь.',
  platform_admin_required: 'Этот раздел доступен администратору платформы.',
  user_suspended: 'Учётная запись приостановлена.',
  signing_trust_revoked: 'Доверие к подписи отозвано.',
  installation_plan_expired: 'План истёк. Подготовьте новый план.',
  deployment_plan_expired: 'План истёк. Подготовьте новый план.',
  storage_stop_writer_required:
    'Сначала остановите runtime. Backup и restore выполняются без работающего writer.',
  storage_schema_incompatible:
    'Версия модуля не поддерживает текущую схему данных. Нужен совместимый пакет или явный restore.',
  storage_restore_schema_incompatible: 'Выбранная копия несовместима с целевой версией модуля.',
  storage_migration_requires_fresh_backup_and_approval:
    'Миграция требует свежей резервной копии текущей ревизии и отдельного подтверждения плана.',
  storage_host_binding_immutable:
    'Хранилище закреплено за исходным сервером. Автоматический перенос данных недоступен.',
  storage_allocation_revision_conflict:
    'Состояние хранилища изменилось. Обновите данные и подготовьте новый план.',
  gateway_timeout_outcome_unknown:
    'Время ответа истекло. Результат записи неизвестен: сначала обновите список, прежде чем повторять добавление.',
};
export function coreError(error: unknown): CoreError {
  if (error instanceof CoreError) return error;
  if (!(error instanceof HttpErrorResponse))
    return new CoreError(0, 'unknown', 'Не удалось выполнить операцию.');
  const body: unknown = error.error;
  const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : null;
  const code =
    detail &&
    typeof detail === 'object' &&
    'code' in detail &&
    typeof detail.code === 'string' &&
    /^[a-z0-9_]{1,120}$/.test(detail.code)
      ? detail.code
      : `http_${error.status}`;
  const fields: Record<string, string> = {};
  if (Array.isArray(detail))
    for (const item of detail) {
      if (item && typeof item === 'object' && Array.isArray(item.loc)) {
        const field = item.loc
          .filter((p: unknown) => typeof p === 'string' || typeof p === 'number')
          .slice(1)
          .join('.');
        fields[field] = 'Проверьте значение';
      }
    }
  const id = error.headers.get('X-Request-ID');
  const outcome =
    detail &&
    typeof detail === 'object' &&
    'outcome' in detail &&
    (detail.outcome === 'unknown' || detail.outcome === 'not_started')
      ? detail.outcome
      : null;
  return new CoreError(
    error.status,
    code,
    outcome === 'unknown'
      ? unknownOutcome
      : (codes[code] ?? messages[error.status] ?? 'Не удалось выполнить операцию.'),
    id && /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : null,
    fields,
    outcome,
  );
}
