import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Session } from '../core/session';
import { UI } from '../shared/ui';
import { ModuleUIStore } from '../module-ui/store';

@Component({
  selector: 'app-module-workspace',
  imports: [UI],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <h1>Модули компании</h1>
      @if (!session.company()) {
        <p class="description">Выберите компанию, чтобы работать с её модулями.</p>
        <a hlmBtn variant="outline" class="mt-5" routerLink="/companies">Выбрать компанию</a>
      } @else {
        @if (moduleUI.error()) {
          <div class="mt-4 rounded-lg border p-3 text-sm text-muted-foreground">
            Каталог модулей временно недоступен.
            <button hlmBtn variant="link" (click)="moduleUI.refresh()">Повторить</button>
          </div>
        }
        @for (group of moduleUI.groups(); track group.id) {
          <div class="mt-5">
            @if (group.title) {
              <h2 class="text-sm font-medium">{{ group.title }}</h2>
            }
            <div class="mt-2 flex flex-wrap gap-2">
              @for (item of group.items; track item.id) {
                <a
                  hlmBtn
                  variant="outline"
                  [routerLink]="item.path"
                  [queryParams]="{ company: session.company()?.id }"
                  >{{ item.label }}</a
                >
              }
            </div>
          </div>
        }
        @if (moduleUI.slots().length) {
          <div class="mt-5 border-t pt-4">
            <p class="text-xs font-medium text-muted-foreground">Действия модулей</p>
            <div class="mt-2 flex flex-wrap gap-2">
              @for (item of moduleUI.slots(); track item.id) {
                <a
                  hlmBtn
                  variant="outline"
                  [routerLink]="item.path"
                  [queryParams]="{ company: session.company()?.id }"
                >
                  <ng-icon [name]="item.icon" />{{ item.label }}
                </a>
              }
            </div>
          </div>
        }
        @if (
          moduleUI.catalog() &&
          session.can('hello.items.read') &&
          !moduleUI.module('hello-business')
        ) {
          <a hlmBtn variant="outline" class="mt-5" routerLink="/modules/hello-business"
            >Деловые записи</a
          >
        }
        @if (!moduleUI.groups().length && !session.can('hello.items.read')) {
          <p class="description">Нет доступных разделов с подтверждёнными правами.</p>
        }
      }
    </section>
  `,
})
export class ModuleWorkspacePage {
  readonly session = inject(Session);
  readonly moduleUI = inject(ModuleUIStore);
}
