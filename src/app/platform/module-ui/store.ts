import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  fromEvent,
  interval,
  map,
  merge,
  startWith,
  takeUntil,
  timeout,
} from 'rxjs';
import { Config } from '../core/config';
import { forkJoin, of } from 'rxjs';
import { CoreApi } from '../core/api';
import { Session } from '../core/session';
import {
  mergeCatalog,
  parseCatalog,
  navigationGroups,
  workspaceSlots,
  type ModuleCatalog,
} from './model';

/** One discovery request per active human scope; never retain an old grant on failure. */
@Injectable({ providedIn: 'root' })
export class ModuleUIStore {
  private readonly config = inject(Config);
  private readonly api = inject(CoreApi);
  private readonly session = inject(Session);
  private readonly document = inject(DOCUMENT);
  private readonly manual = new Subject<void>();
  private readonly scope = computed(() => {
    const company = this.session.company();
    const actor = this.session.profile();
    const permissions = this.session.permissions();
    if (
      !company ||
      !actor ||
      !this.session.human() ||
      !this.session.auth.authenticated() ||
      permissions?.company_id !== company.id
    )
      return null;
    return { companyId: company.id, actor: actor.user_id, epoch: this.session.scope.epoch() };
  });
  private readonly snapshot = signal<{
    scope: { companyId: string; actor: string; epoch: number };
    catalog: ModuleCatalog | null;
  } | null>(null);
  readonly catalog = computed(() => {
    const current = this.snapshot();
    return current?.scope === this.scope() ? current.catalog : null;
  });
  readonly groups = computed(() => navigationGroups(this.catalog()));
  readonly slots = computed(() => workspaceSlots(this.catalog()));
  readonly error = computed(
    () => this.snapshot()?.scope === this.scope() && this.snapshot()?.catalog === null,
  );

  constructor() {
    effect((cleanup) => {
      const current = this.scope();
      this.snapshot.set(null);
      if (!current) return;
      const visible = merge(interval(30_000), fromEvent(this.document, 'visibilitychange')).pipe(
        filter(() => !this.document.hidden),
      );
      const request = merge(visible, this.manual)
        .pipe(
          startWith(null),
          exhaustMap(() =>
            forkJoin([
              this.api.get<unknown>(`/companies/${current.companyId}/ui/navigation`),
              this.config.value.customAssetOrigin
                ? this.api.get<unknown>(`/companies/${current.companyId}/ui/isolated`).pipe(
                    timeout(10000),
                    map((data) => parseCatalog(data, true)),
                    catchError(() => of(null)),
                  )
                : of(null),
            ]).pipe(
              timeout(15_000),
              map(([data, isolated]) =>
                isolated === null ? parseCatalog(data) : mergeCatalog(parseCatalog(data), isolated),
              ),
              map((catalog) => {
                if (catalog.company_id !== current.companyId)
                  throw new Error('module_ui_company_mismatch');
                return catalog;
              }),
              catchError(() => {
                this.snapshot.set({ scope: current, catalog: null });
                return EMPTY;
              }),
            ),
          ),
          takeUntil(this.session.scope.changed),
        )
        .subscribe((catalog) => this.snapshot.set({ scope: current, catalog }));
      cleanup(() => request.unsubscribe());
    });
  }

  refresh(): void {
    if (this.scope()) this.manual.next();
    else if (this.session.company() && this.session.auth.authenticated())
      void this.session.revalidate();
  }

  module(id: string) {
    return this.catalog()?.modules.find((module) => module.module_id === id) ?? null;
  }
}
