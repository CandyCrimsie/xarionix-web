import {
  Component,
  ElementRef,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { HlmAlertDialogImports } from '@spartan-ng/helm/alert-dialog';
import { firstValueFrom, Subject, takeUntil, timeout } from 'rxjs';
import { UI } from '../shared/ui';
import { CoreApi } from '../core/api';
import { Config } from '../core/config';
import { coreError } from '../core/errors';
import { Session } from '../core/session';
import { locale, type ModuleUI, type ModulePage, type FrameOperation } from './model';
import { bridge } from './bridge';

interface Launch {
  session: string;
  entry: string;
  revision: string;
  expires: number;
  bridge_version: number;
}
@Component({
  selector: 'app-isolated-page',
  imports: [UI, HlmAlertDialogImports],
  template: ` <p class="eyebrow">Интерфейс издателя · {{ target().module.module_id }}</p>
    <h1>{{ title(target().page.title) }}</h1>
    @if (error()) {
      <p role="alert" class="my-4 text-destructive">{{ error() }}</p>
    }
    <div #mount class="mt-4"></div>
    @if (prompt(); as action) {
      <hlm-alert-dialog [state]="'open'" (stateChanged)="$event === 'closed' && answer(false)">
        <hlm-alert-dialog-content *hlmAlertDialogPortal>
          <hlm-alert-dialog-header>
            <h2 hlmAlertDialogTitle>
              Подтвердите изменение в компании «{{ session.company()?.name }}»
            </h2>
            <p hlmAlertDialogDescription>
              {{ target().module.module_id }} · {{ action.operation.id }} · {{ action.message }}
            </p>
          </hlm-alert-dialog-header>
          <pre class="max-h-52 overflow-auto whitespace-pre-wrap break-all">{{ action.body }}</pre>
          <hlm-alert-dialog-footer>
            <button hlmBtn variant="outline" (click)="answer(false)">Отмена</button>
            <button
              hlmBtn
              [variant]="action.operation.effect === 'destructive' ? 'destructive' : 'default'"
              (click)="answer(true)"
            >
              Подтвердить
            </button>
          </hlm-alert-dialog-footer>
        </hlm-alert-dialog-content>
      </hlm-alert-dialog>
    }`,
})
export class IsolatedPage {
  readonly target = input.required<{ company: string; module: ModuleUI; page: ModulePage }>();
  readonly session = inject(Session);
  readonly title = locale;
  readonly error = signal('');
  readonly prompt = signal<{
    operation: FrameOperation;
    message: string;
    body: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  private mount = viewChild<ElementRef<HTMLElement>>('mount');
  private api = inject(CoreApi);
  private config = inject(Config);
  answer(ok: boolean) {
    this.prompt()?.resolve(ok);
    this.prompt.set(null);
  }
  constructor() {
    effect((cleanup) => {
      const target = this.target(),
        mount = this.mount()?.nativeElement;
      if (!mount) return;
      const root = `/companies/${target.company}/ui`;
      const stop = new Subject<void>();
      let token = '',
        closed = false,
        dispose = () => {},
        timer: number | undefined;
      this.error.set('');
      const close = () => {
        if (closed) return;
        closed = true;
        stop.next();
        dispose();
        clearTimeout(timer);
        untracked(() => this.answer(false));
        if (token)
          this.api
            .post(root + '/frames/close', { session: token })
            .pipe(timeout(4000))
            .subscribe({ error: () => {} });
      };
      let operationError: string | null = null;
      const fail = () => {
        if (!closed) {
          close();
          this.error.set(
            operationError ??
              'Сеанс интерфейса прерван. Если вы подтвердили запись, проверьте результат перед повтором.',
          );
        }
      };
      const subscription = this.session.scope.changed.subscribe(fail);
      cleanup(() => {
        subscription.unsubscribe();
        close();
      });
      const invoke = async (
        operation: FrameOperation,
        id: string,
        body: Record<string, unknown>,
      ) => {
        const data = { session: token, operation: operation.id, request_id: id, body };
        let proof: string | undefined;
        const post = (payload: object) =>
          firstValueFrom(
            this.api
              .post<{ proof?: string; body?: unknown }>(root + '/frames/invoke', payload)
              .pipe(timeout(20000), takeUntil(stop)),
          );
        if (operation.effect !== 'read') {
          const ok = await new Promise<boolean>((resolve) => {
            const deadline = window.setTimeout(() => this.answer(false), 15000);
            this.prompt.set({
              resolve: (accepted) => {
                clearTimeout(deadline);
                resolve(accepted);
              },
              operation,
              message: locale(operation.confirmation!),
              body: JSON.stringify(body, null, 2),
            });
          });
          if (!ok || closed) return { cancelled: true };
          proof = (await post({ ...data, prepare: true })).proof;
          if (!proof || closed) throw Error();
        }
        try {
          return (await post({ ...data, proof })).body;
        } catch (error) {
          const failure = coreError(error);
          operationError =
            operation.effect !== 'read' &&
            (failure.status === 0 || /^http_5[0-9]{2}$/.test(failure.code))
              ? 'Результат операции неизвестен. Проверьте данные перед повтором.'
              : failure.message;
          throw error;
        }
      };
      this.api
        .post<Launch>(
          root + `/modules/${target.module.module_id}/pages/${target.page.id}/sessions`,
          { revision: target.module.revision },
        )
        .pipe(takeUntil(stop), timeout(15000))
        .subscribe({
          error: fail,
          next: (value) => {
            const origin = this.config.value.customAssetOrigin;
            if (
              !origin ||
              typeof value.entry !== 'string' ||
              !value.entry.startsWith(origin + '/assets/') ||
              !/^\/assets\/[A-Za-z0-9_-]{43}\/index\.html$/.test(
                value.entry.slice(origin.length),
              ) ||
              value.revision !== target.module.revision ||
              value.bridge_version !== 1 ||
              !Number.isSafeInteger(value.expires) ||
              !value.session
            )
              return fail();
            token = value.session;
            timer = window.setTimeout(fail, Math.min(300000, value.expires * 1000 - Date.now()));
            const frame = document.createElement('iframe');
            frame.setAttribute('sandbox', 'allow-scripts');
            frame.referrerPolicy = 'no-referrer';
            frame.title = locale(target.page.title);
            frame.className = 'h-[65vh] w-full rounded-lg border';
            dispose = bridge(frame, target.page.operations!, invoke, fail);
            frame.src = value.entry;
            mount.replaceChildren(frame);
          },
        });
    });
  }
}
