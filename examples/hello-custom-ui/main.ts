import { Component, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { connect, type Client } from '../../sdk/typescript/index';
const session = connect();
@Component({
  selector: 'demo-root',
  template: `
    <header><img src="mark.png" alt="" width="12" height="12" /> Журнал компании</header>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
    @if (allowed()) {
      <div>
        <input #name maxlength="100" aria-label="Название" placeholder="Новая запись" />
        <button [disabled]="busy()" (click)="save(name)">Создать</button>
      </div>
    }
    <input #filter placeholder="Фильтр" aria-label="Фильтр" (input)="query.set(filter.value)" />
    <p>Записей в выборке · {{ rows().length }}</p>
    @for (item of rows(); track item.id) {
      @if (item.name.toLowerCase().includes(query().toLowerCase())) {
        <article>
          {{ item.name }}
          <meter min="0" max="100" [value]="item.name.length" aria-label="Длина названия"></meter>
        </article>
      }
    }
  `,
})
class Journal {
  client?: Client;
  rows = signal<{ id: string; name: string }[]>([]);
  query = signal('');
  allowed = signal(false);
  busy = signal(true);
  error = signal('');
  async ngOnInit() {
    try {
      this.client = await session;
      document.documentElement.dataset.theme = this.client.theme;
      this.allowed.set(this.client.operations.includes('items-create'));
      await this.read();
    } catch {
      this.error.set('Данные недоступны');
    }
  }
  async read() {
    const value = await this.client!.invoke<{ items: { name: string; id: string }[] }>(
      'items-read',
      {},
    );
    this.rows.set((await import('./order')).order(value.items));
    this.busy.set(false);
  }
  async save(input: HTMLInputElement) {
    if (!input.value.trim() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.client!.invoke('items-create', { name: input.value.trim() });
      input.value = '';
      await this.read();
    } catch (e) {
      this.error.set(
        e instanceof Error && e.message === 'cancelled'
          ? 'Отменено'
          : 'Проверьте результат перед повтором',
      );
      this.busy.set(false);
    }
  }
}
bootstrapApplication(Journal);
