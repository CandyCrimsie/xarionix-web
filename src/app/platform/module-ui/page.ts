import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Subject, combineLatest, map, takeUntil, timeout } from 'rxjs';
import { HlmAlertDialogImports } from '@spartan-ng/helm/alert-dialog';
import { CoreApi } from '../core/api';
import { coreError, CoreError } from '../core/errors';
import { Session } from '../core/session';
import { uuid, type Company } from '../core/models';
import { ErrorBox } from '../shared/feedback';
import { UI, ICONS } from '../shared/ui';
import {
  checkPage,
  locale,
  validFieldValue,
  type ModuleAction,
  type ModulePage,
  type ModuleUI,
} from './model';
import { IsolatedPage } from './isolated-page';
import { ModuleUIStore } from './store';
import {
  actionResponse,
  detail,
  formatted,
  gatewayBody,
  rows,
  rowIdentifier,
  type Row,
} from './response';

interface Target {
  company: string;
  epoch: number;
  actor: string;
  module: ModuleUI;
  page: ModulePage;
  id: string | null;
}

type Payload = Record<string, string | number | boolean>;

// Revalidation with an unchanged projection keeps a user's draft and never replays requests.
// With unchanged package digests, revocation can still change individual actions and links.
function sameTarget(a: Target | null, b: Target | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.company === b.company &&
      a.actor === b.actor &&
      a.epoch === b.epoch &&
      a.module.module_id === b.module.module_id &&
      a.module.revision === b.module.revision &&
      a.module.package_sha256 === b.module.package_sha256 &&
      a.id === b.id &&
      JSON.stringify(a.page) === JSON.stringify(b.page))
  );
}

@Component({
  selector: 'app-module-ui-page',
  imports: [IsolatedPage, UI, ErrorBox, HlmAlertDialogImports],
  providers: [ICONS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './page.html',
})
export class ModulePageHost {
  readonly session = inject(Session);
  readonly store = inject(ModuleUIStore);
  private readonly api = inject(CoreApi);
  private readonly route = inject(ActivatedRoute);
  private readonly cancel = new Subject<void>();
  private readonly params = toSignal(
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([path, query]) => ({
        moduleId: path.get('moduleId'),
        pageId: path.get('pageId'),
        id: query.get('id'),
        company: query.get('company'),
        ambiguous: query.getAll('id').length > 1 || query.getAll('company').length > 1,
      })),
    ),
    { requireSync: true },
  );
  private readonly target = computed<Target | null>(
    () => {
      const p = this.params();
      const company = this.session.company()?.id;
      const actor = this.session.profile()?.user_id;
      const module = p.moduleId && this.store.module(p.moduleId);
      if (
        !actor ||
        !company ||
        !module ||
        p.ambiguous ||
        (p.company !== null && p.company !== company)
      )
        return null;
      const page = module.pages.find((page) => page.id === p.pageId);
      if (!page || (page.type === 'details' ? !p.id || !rowIdentifier.test(p.id) : p.id !== null))
        return null;
      if (page.type === 'isolated-web-v1')
        return {
          company,
          actor,
          epoch: this.session.scope.epoch(),
          module: { ...module, revision: module.customRevision ?? module.revision },
          page,
          id: null,
        };
      return { company, actor, epoch: this.session.scope.epoch(), module, page, id: p.id };
    },
    { equal: sameTarget },
  );
  readonly isolated = computed(() =>
    this.target()?.page.type === 'isolated-web-v1' ? this.target() : null,
  );
  private readonly active = signal<Target | null>(null);
  readonly page = computed(() => (this.active() === this.target() ? this.active()?.page : null));
  readonly moduleId = computed(() => this.active()?.module.module_id);
  readonly records = signal<Row[]>([]);
  readonly selected = signal<Row | null>(null);
  readonly pageSize = 20;
  readonly offset = signal(0);
  readonly visibleRows = computed(() =>
    this.records().slice(this.offset(), this.offset() + this.pageSize),
  );
  readonly form = signal<Payload>({});
  readonly fieldErrors = signal<Record<string, string>>({});
  readonly confirmation = signal<ModuleAction | null>(null);
  readonly checking = signal(false);
  readonly reading = signal(false);
  readonly saving = signal(false);
  readonly busy = computed(() => this.reading() || this.saving());
  readonly error = signal<CoreError | null>(null);
  readonly success = signal('');
  readonly cell = formatted;
  readonly title = locale;
  readonly awaitingCatalog = computed(
    () => !!this.session.permissions() && !this.store.catalog() && !this.store.error(),
  );
  readonly resolving = signal(false);
  readonly linkError = signal<CoreError | null>(null);

  constructor() {
    const destroy = inject(DestroyRef);
    this.session.scope.changed.pipe(takeUntilDestroyed()).subscribe(() => this.clear());
    destroy.onDestroy(() => this.clear());
    // A bookmark may select a company only after Core verifies the signed-in user's access.
    effect((cleanup) => {
      const { company, ambiguous } = this.params();
      this.linkError.set(null);
      this.resolving.set(false);
      if (ambiguous || !company || this.session.company() || !this.session.auth.authenticated())
        return;
      try {
        uuid(company);
      } catch {
        this.linkError.set(
          new CoreError(400, 'module_ui_link_invalid', 'Некорректная ссылка на компанию.'),
        );
        return;
      }
      this.resolving.set(true);
      const request = this.api
        .get<Company>(`/companies/${company}`)
        .pipe(timeout(15_000), takeUntil(this.session.scope.changed))
        .subscribe({
          next: (result) => {
            this.resolving.set(false);
            if (result.id !== company) {
              this.linkError.set(
                new CoreError(404, 'module_ui_company_not_found', 'Компания недоступна.'),
              );
              return;
            }
            if (
              !this.session.company() &&
              this.params().company === company &&
              this.session.auth.authenticated()
            )
              void this.session.select(result);
          },
          error: (error) => {
            this.resolving.set(false);
            this.linkError.set(coreError(error));
          },
        });
      cleanup(() => request.unsubscribe());
    });
    effect(() => {
      const target = this.target();
      untracked(() => this.load(target));
    });
  }

  private clear(): void {
    this.cancel.next();
    this.active.set(null);
    this.records.set([]);
    this.selected.set(null);
    this.offset.set(0);
    this.form.set({});
    this.fieldErrors.set({});
    this.confirmation.set(null);
    this.error.set(null);
    this.success.set('');
    this.reading.set(false);
    this.saving.set(false);
    this.checking.set(false);
  }

  private load(target: Target | null): void {
    this.clear();
    if (!target || target.page.type === 'isolated-web-v1') return;
    this.checking.set(true);
    const { company, module, page } = target;
    this.api
      .get<unknown>(`/companies/${company}/ui/modules/${module.module_id}/pages/${page.id}`)
      .pipe(
        timeout(15_000),
        takeUntil(this.cancel),
        map((value) => checkPage(value, company, module, page)),
      )
      .subscribe({
        next: () => {
          if (target !== this.target()) return;
          this.active.set(target);
          this.checking.set(false);
          this.resetForm(page);
          if (page.source) this.read();
        },
        error: (error) => this.failed(error, false, target),
      });
  }

  reload(): void {
    if (this.busy() || this.checking()) return;
    if (this.target()) this.load(this.target());
    this.store.refresh();
  }

  read(): void {
    const target = this.active();
    if (!target || target !== this.target() || !target.page.source || this.busy()) return;
    const { company, module, page, id } = target;
    this.error.set(null);
    this.offset.set(0);
    this.reading.set(true);
    this.records.set([]);
    this.selected.set(null);
    this.api
      .postModuleUI<unknown>(
        `/companies/${company}/modules/${module.module_id}/operations/${page.source}`,
        id === null ? {} : { id },
        module.revision,
      )
      .pipe(
        timeout(45_000),
        takeUntil(this.cancel),
        map((result) => {
          const body = gatewayBody(result);
          return id === null
            ? rows(body, company, page.columns, !!page.details_page)
            : detail(body, company, page.columns, id);
        }),
      )
      .subscribe({
        next: (result) => {
          if (target !== this.target()) return;
          if (Array.isArray(result)) this.records.set(result);
          else this.selected.set(result);
          this.reading.set(false);
        },
        error: (error) => this.failed(error, false, target),
      });
  }

  private resetForm(page: ModulePage): void {
    this.form.set(
      Object.fromEntries(
        page.fields.map((field) => [
          field.key,
          field.initial ?? (field.type === 'boolean' ? false : ''),
        ]),
      ),
    );
    this.fieldErrors.set({});
  }

  set(key: string, value: unknown): void {
    const field = this.page()?.fields.find((field) => field.key === key);
    if (!field || this.busy()) return;
    if (field.type === 'number' && typeof value === 'string' && value !== '') value = Number(value);
    if (value === null) value = '';
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      this.form.update((current) => ({ ...current, [key]: value }));
      this.fieldErrors.update((current) => ({ ...current, [key]: '' }));
      this.success.set('');
    }
  }

  private payload(page: ModulePage): Payload | null {
    const body: Payload = {};
    const errors: Record<string, string> = {};
    for (const field of page.fields) {
      const value = this.form()[field.key];
      if (value === undefined || value === '') {
        if (field.required) errors[field.key] = 'Обязательное поле';
      } else if (!validFieldValue(field, value)) {
        errors[field.key] =
          field.type === 'number'
            ? `Введите число от ${field.minimum ?? -1_000_000_000} до ${field.maximum ?? 1_000_000_000}`
            : 'Проверьте значение';
      } else body[field.key] = value;
    }
    this.fieldErrors.set(errors);
    return Object.keys(errors).length ? null : body;
  }

  perform(action: ModuleAction): void {
    if (this.busy() || this.confirmation() || !this.page()?.actions.includes(action)) return;
    this.dispatch(action);
  }

  confirm(): void {
    const action = this.confirmation();
    if (action) this.dispatch(action);
  }

  private dispatch(action: ModuleAction): void {
    const target = this.active();
    if (!target || this.busy() || target !== this.target() || !target.page.actions.includes(action))
      return;
    const { company, module, page } = target;
    const body = this.payload(page);
    if (!body) return;
    if (action.confirmation === 'required' && this.confirmation() !== action) {
      this.confirmation.set(action);
      return;
    }
    this.confirmation.set(null);
    this.saving.set(true);
    this.error.set(null);
    this.success.set('');
    this.api
      .postModuleUI<unknown>(
        `/companies/${company}/modules/${module.module_id}/operations/${action.operation}`,
        body,
        module.revision,
      )
      .pipe(
        timeout(45_000),
        takeUntil(this.cancel),
        map((result) => actionResponse(gatewayBody(result), company)),
      )
      .subscribe({
        next: () => {
          if (target !== this.target()) return;
          this.saving.set(false);
          this.success.set('Действие выполнено.');
          this.resetForm(page);
          if (action.on_success === 'refresh' && page.source) this.read();
        },
        error: (error) => this.failed(error, true, target),
      });
  }

  private failed(error: unknown, write: boolean, target: Target): void {
    if (this.target() !== target) return;
    this.checking.set(false);
    this.reading.set(false);
    this.saving.set(false);
    const reason = coreError(error);
    if (
      [401, 403, 404, 409].includes(reason.status) ||
      (error instanceof Error && error.message === 'module_ui_changed')
    ) {
      this.clear();
      this.error.set(
        reason.status === 0
          ? new CoreError(409, 'module_ui_changed', 'Раздел изменился. Обновите список модулей.')
          : reason,
      );
      this.store.refresh();
      return;
    }
    if (write && (reason.status === 0 || reason.status === 408 || reason.status >= 500)) {
      this.error.set(
        new CoreError(
          reason.status,
          'module_ui_write_uncertain',
          'Результат операции неизвестен. Проверьте записи перед повторным сохранением.',
          reason.requestId,
        ),
      );
    } else if (
      reason.code === 'module_ui_response_invalid' ||
      (error instanceof Error && /^module_(ui|response)_/.test(error.message))
    ) {
      this.error.set(
        new CoreError(
          502,
          'module_ui_response_invalid',
          'Модуль вернул некорректные данные. Раздел временно недоступен.',
          reason.requestId,
        ),
      );
    } else this.error.set(reason);
  }
}
