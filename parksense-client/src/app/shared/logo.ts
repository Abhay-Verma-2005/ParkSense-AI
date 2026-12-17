import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-logo',
  imports: [RouterLink],
  styles: `a { display: inline-flex; align-items: center; gap: 9px; font-size: 19px; font-weight: 600; letter-spacing: .09em; text-decoration: none; color: var(--ink); }
    img { display: block; width: 22px; height: 23px; object-fit: contain; }`,
  template: `<a routerLink="/" aria-label="ParkSense home"><img src="/favicon.svg" alt="">PARKSENSE</a>`,
})
export class Logo {}
