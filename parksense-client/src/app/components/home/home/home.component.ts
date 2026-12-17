import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { Logo } from '../../../shared/logo';
import { HeroRibbon } from '../hero-ribbon/hero-ribbon.component';

@Component({
  selector: 'app-home',
  imports: [RouterLink, MatButtonModule, HeroRibbon, Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class Home implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private disposeFn: () => void = () => {};

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => this.initScrollMotion());
  }

  ngOnDestroy(): void {
    this.disposeFn();
  }

  private initScrollMotion(): void {
    const sections = Array.from(this.host.querySelectorAll<HTMLElement>('[data-motion]'));
    if (!sections.length) return;

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      for (const el of sections) {
        el.style.setProperty('--reveal', '1');
        el.style.setProperty('--rule', '1');
        el.style.setProperty('--drift', '0');
        el.classList.add('is-in');
      }
      return;
    }

    const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
    const out = (t: number) => 1 - (1 - t) ** 3;

    interface Tracked {
      el: HTMLElement;
      reveal: number;
      targetReveal: number;
      drift: number;
      targetDrift: number;
      entered: boolean;
    }

    const tracked: Tracked[] = sections.map(el => ({
      el,
      reveal: 0,
      targetReveal: 0,
      drift: 0,
      targetDrift: 0,
      entered: false,
    }));

    const sample = () => {
      const vh = innerHeight || 800;
      for (const item of tracked) {
        const rect = item.el.getBoundingClientRect();
        const raw = clamp((vh * 0.96 - rect.top) / (vh * 0.48));
        if (raw > 0.08 && !item.entered) {
          item.entered = true;
          item.el.classList.add('is-in');
        }
        item.targetReveal = item.entered ? Math.max(item.targetReveal, out(raw)) : out(raw);

        const center = rect.top + rect.height * 0.5;
        item.targetDrift = clamp((center - vh * 0.5) / (vh * 0.8), -1, 1);
      }
    };

    let raf = 0;
    let active = true;
    const tick = () => {
      if (!active) return;
      sample();
      for (const item of tracked) {
        item.reveal += (item.targetReveal - item.reveal) * 0.11;
        item.drift += (item.targetDrift - item.drift) * 0.1;
        if (Math.abs(item.targetReveal - item.reveal) < 0.001) item.reveal = item.targetReveal;
        if (Math.abs(item.targetDrift - item.drift) < 0.001) item.drift = item.targetDrift;

        item.el.style.setProperty('--reveal', item.reveal.toFixed(4));
        item.el.style.setProperty('--rule', clamp(item.reveal * 1.25).toFixed(4));
        item.el.style.setProperty('--drift', item.drift.toFixed(4));
      }
      raf = requestAnimationFrame(tick);
    };

    sample();
    raf = requestAnimationFrame(tick);

    this.disposeFn = () => {
      active = false;
      cancelAnimationFrame(raf);
    };
  }
}
