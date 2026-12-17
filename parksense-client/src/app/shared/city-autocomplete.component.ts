import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { CitySuggestion, ParkingApi } from '../core/parking-api';

@Component({
  selector: 'app-city-autocomplete',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="city-search">
      <input
        [id]="inputId()"
        role="combobox"
        aria-autocomplete="list"
        [attr.aria-expanded]="open() && suggestions().length > 0"
        [value]="value()"
        [placeholder]="placeholder()"
        autocomplete="off"
        (focus)="onFocus()"
        (blur)="onBlur()"
        (input)="onInput($any($event.target).value)"
      >
      @if (open() && suggestions().length) {
        <ul class="city-options" role="listbox">
          @for (city of suggestions(); track city.name + city.state) {
            <li>
              <button type="button" role="option" [attr.aria-selected]="value() === city.name" (mousedown)="$event.preventDefault(); select(city)">
                <span>{{ city.name }}</span>
                <small>{{ city.state }}</small>
              </button>
            </li>
          }
        </ul>
      }
    </div>
    @if (busy()) { <span class="city-hint">Searching cities…</span> }
  `,
  styles: [`
    :host { display: grid; gap: 4px; }
    .city-search { position: relative; }
    input { background: var(--bg); color: var(--ink); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 14px; width: 100%; box-sizing: border-box; }
    input:focus { outline: none; border-color: rgba(244,241,234,.55); }
    .city-options { display: grid; gap: 3px; position: absolute; z-index: 20; top: calc(100% + 5px); left: 0; right: 0; max-height: 210px; overflow-y: auto; padding: 5px; margin: 0; list-style: none; border: 1px solid var(--line); border-radius: 10px; background: var(--raise); box-shadow: 0 12px 30px #0008; }
    .city-options button { width: 100%; display: flex; justify-content: space-between; gap: 12px; padding: 9px 10px; color: var(--ink); text-align: left; border: 0; border-radius: 7px; background: transparent; cursor: pointer; font: inherit; font-size: 13.5px; }
    .city-options button:hover, .city-options button:focus-visible { outline: none; background: #ffffff12; }
    .city-options small { color: var(--mid); }
    .city-hint { color: var(--mid); font-size: 11px; }
  `],
})
export class CityAutocomplete {
  private readonly api = inject(ParkingApi);
  readonly inputId = input('city-input');
  readonly placeholder = input('Type a city name…');
  readonly value = input('');
  readonly valueChange = output<string>();

  readonly suggestions = signal<CitySuggestion[]>([]);
  readonly open = signal(false);
  readonly busy = signal(false);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private reqId = 0;

  onFocus(): void {
    this.open.set(true);
    if (!this.suggestions().length) void this.load(this.value().trim());
  }

  onBlur(): void {
    setTimeout(() => this.open.set(false), 150);
  }

  onInput(text: string): void {
    this.valueChange.emit(text);
    this.open.set(true);
    if (this.timer) clearTimeout(this.timer);
    const q = text.trim();
    if (!q) { void this.load(''); return; }
    if (q.length < 2) { this.suggestions.set([]); return; }
    this.timer = setTimeout(() => void this.load(q), 400);
  }

  select(city: CitySuggestion): void {
    if (this.timer) clearTimeout(this.timer);
    this.reqId++;
    this.valueChange.emit(city.name);
    this.suggestions.set([]);
    this.open.set(false);
  }

  private async load(query: string): Promise<void> {
    const id = ++this.reqId;
    this.busy.set(true);
    try {
      const list = await this.api.searchCities(query);
      if (id === this.reqId) this.suggestions.set(list);
    } catch {
      if (id === this.reqId) this.suggestions.set([]);
    } finally {
      if (id === this.reqId) this.busy.set(false);
    }
  }
}
