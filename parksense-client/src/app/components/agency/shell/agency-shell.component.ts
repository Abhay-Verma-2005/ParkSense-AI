import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { map } from 'rxjs';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { apiError } from '../../../core/parking-api';
import { RagApi, RagHit } from '../../../core/rag-api';
import { Logo } from '../../../shared/logo';
import { CityAutocomplete } from '../../../shared/city-autocomplete.component';

@Component({
  selector: 'app-agency-shell',
  imports: [ReactiveFormsModule, RouterOutlet, RouterLink, RouterLinkActive, MatButtonModule, MatIconModule, MatListModule, MatSidenavModule, MatToolbarModule, Logo, CityAutocomplete],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './agency-shell.component.html',
  styleUrl: './agency-shell.component.scss',
})
export class AgencyShell {
  readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);
  private readonly rag = inject(RagApi);
  private readonly fb = inject(FormBuilder);
  readonly setupError = signal('');
  readonly ragQuery = signal('');
  readonly ragSearching = signal(false);
  readonly ragSearched = signal(false);
  readonly ragError = signal('');
  readonly ragAnswer = signal('');
  readonly ragHits = signal<RagHit[]>([]);
  readonly needsSetup = computed(() => {
    const a = this.auth.agency();
    return a ? !this.store.isAgencyReady(a) : false;
  });
  readonly setupForm = this.fb.group({
    city: ['', [Validators.required]],
    address: ['', [Validators.required, Validators.minLength(5)]],
    bikeSlots: [20, [Validators.required, Validators.min(0)]],
    carSlots: [12, [Validators.required, Validators.min(0)]],
    heavySlots: [4, [Validators.required, Validators.min(0)]],
    bikeRate: [10, [Validators.required, Validators.min(1)]],
    carRate: [30, [Validators.required, Validators.min(1)]],
    heavyRate: [60, [Validators.required, Validators.min(1)]],
    overtimeLimitHrs: [8, [Validators.required, Validators.min(1)]],
    overtimeCharge: [20, [Validators.required, Validators.min(0)]],
  });
  readonly wide = toSignal(inject(BreakpointObserver).observe('(min-width: 960px)').pipe(map(r => r.matches)), { initialValue: true });
  readonly links = [
    { path: '/agency', label: 'Overview', icon: 'space_dashboard' },
    { path: '/agency/vehicles', label: 'Vehicles', icon: 'directions_car' },
    { path: '/agency/slots', label: 'Slots', icon: 'grid_view' },
    { path: '/agency/pricing', label: 'Pricing', icon: 'sell' },
    { path: '/agency/billing', label: 'Billing', icon: 'receipt_long' },
    { path: '/agency/assistant', label: 'Documents', icon: 'description' },
    { path: '/agency/profile', label: 'Agency Info', icon: 'storefront' },
  ];

  setCity(city: string): void {
    this.setupForm.controls.city.setValue(city);
  }

  async saveSetup(): Promise<void> {
    this.setupError.set('');
    if (this.setupForm.invalid) {
      this.setupError.set('Please fill all required address, slot, and rate fields.');
      return;
    }
    const v = this.setupForm.getRawValue();
    const cityName = (v.city ?? '').trim();
    if (cityName.length < 2) {
      this.setupError.set('Please enter a valid city name.');
      return;
    }
    const totalSlots = Number(v.bikeSlots) + Number(v.carSlots) + Number(v.heavySlots);
    if (totalSlots < 1) {
      this.setupError.set('Add at least 1 parking slot.');
      return;
    }
    const a = this.auth.agency();
    if (!a) return;
    await this.auth.updateAgencyAccount({
      name: a.name, ownerName: a.ownerName, phone: a.phone,
      city: cityName, address: (v.address ?? '').trim(), lat: a.lat, lng: a.lng,
      slots: { bike: Number(v.bikeSlots), car: Number(v.carSlots), heavy: Number(v.heavySlots) },
      rates: { bike: Number(v.bikeRate), car: Number(v.carRate), heavy: Number(v.heavyRate) },
      overtimeLimitHrs: Number(v.overtimeLimitHrs), overtimeCharge: Number(v.overtimeCharge),
    });
  }

  async searchDocs(): Promise<void> {
    const q = this.ragQuery().trim();
    if (q.length < 2) {
      this.clearSearch();
      return;
    }
    this.ragSearching.set(true);
    this.ragSearched.set(true);
    this.ragError.set('');
    this.ragAnswer.set('');
    try {
      const res = await this.rag.ask(q);
      this.ragAnswer.set(res.answer);
      this.ragHits.set(res.hits);
    } catch (e) {
      this.ragAnswer.set('');
      this.ragHits.set([]);
      this.ragError.set(apiError(e));
    } finally {
      this.ragSearching.set(false);
    }
  }

  clearSearch(): void {
    this.ragQuery.set('');
    this.ragAnswer.set('');
    this.ragHits.set([]);
    this.ragSearched.set(false);
    this.ragError.set('');
  }
}
