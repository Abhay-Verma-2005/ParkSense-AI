import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { Bill, VehicleKind } from '../../../core/models';
import { apiError } from '../../../core/parking-api';
import { RagApi, RagPublicHit } from '../../../core/rag-api';
import { Logo } from '../../../shared/logo';
import { ParkingFinder } from '../parking-finder/parking-finder.component';
import { DurPipe, InrPipe, StatusLabelPipe } from '../../../shared/pipes';

type UserTab = 'agencies' | 'bookings' | 'info';
type BookingFilter = 'all' | 'confirmed' | 'cancelled' | 'paid' | 'unpaid';
interface VehicleEntry { kind: VehicleKind; number: string }

const VEHICLE_CATEGORIES: { kind: VehicleKind; label: string }[] = [
  { kind: 'bike', label: 'Two-wheeler (Bike / Scooty)' },
  { kind: 'car', label: 'Four-wheeler (Car / Van / Taxi)' },
  { kind: 'heavy', label: 'Heavy Commercial (Bus / Truck)' },
];

@Component({
  selector: 'app-user-portal',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatMenuModule, Logo, ParkingFinder, InrPipe, DurPipe, StatusLabelPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './user-portal.component.html',
  styleUrl: './user-portal.component.scss',
})
export class UserPortal {
  readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);
  private readonly rag = inject(RagApi);
  readonly finder = viewChild(ParkingFinder);
  readonly aiSearching = signal(false);
  readonly ragAnswer = signal('');
  readonly ragAction = signal<'agencies' | 'bookings' | 'info' | null>(null);
  readonly ragActionLabel = signal('');
  readonly ragHits = signal<RagPublicHit[]>([]);
  readonly ragError = signal('');
  readonly activeTab = signal<UserTab>('agencies');
  readonly driver = this.auth.driver;

  readonly pageSizes = [8, 20, 0] as const;
  readonly bookingSearch = signal('');
  readonly bookingFilter = signal<BookingFilter>('all');
  readonly bookingPageSize = signal<number>(8);
  readonly bookingPage = signal<number>(1);
  readonly showBookingSearch = signal(false);

  readonly bills = computed(() => {
    return [...this.store.bills()].sort((a, b) => b.exitMs - a.exitMs);
  });
  readonly pendingBills = computed(() => this.bills().filter(b => b.status === 'PENDING'));
  readonly maxBookingPages = computed(() => {
    const sz = this.bookingPageSize();
    if (sz <= 0) return 1;
    return Math.max(1, Math.ceil((this.finder()?.matchingBookingCount() ?? 0) / sz));
  });
  readonly owed = computed(() => this.pendingBills().reduce((n, b) => n + b.total, 0));
  readonly unpaid = computed(() => this.pendingBills().length);
  readonly bookingsBadge = computed(() => (this.finder()?.bookings().length ?? 0) + this.unpaid());
  readonly expandedBillId = signal<string | null>(null);
  readonly payingBillId = signal<string | null>(null);

  readonly categories = VEHICLE_CATEGORIES;
  readonly editingInfo = signal(false);
  readonly fullName = computed(() => this.driver()?.name ?? this.auth.session()?.name ?? 'Customer');
  readonly currentPhone = computed(() => this.driver()?.phone ?? 'Not set');
  readonly currentVehicles = computed<VehicleEntry[]>(() => {
    const d = this.driver();
    if (d?.vehicles?.length) return d.vehicles.map(v => ({ kind: v.kind, number: v.vehicleNo }));
    return (d?.vehicleNos ?? []).map(number => ({ kind: 'car' as VehicleKind, number }));
  });

  readonly editFirstName = signal('');
  readonly editLastName = signal('');
  readonly editPhone = signal('');
  readonly editAge = signal('');
  readonly editDlNo = signal('');
  readonly editPassword = signal('');
  readonly editConfirmPassword = signal('');
  readonly editVehicles = signal<VehicleEntry[]>([]);
  readonly saveStatus = signal('');
  readonly saveError = signal('');

  setBookingFilter(filter: BookingFilter): void {
    this.bookingFilter.set(filter);
    this.bookingPage.set(1);
  }

  setBookingSearch(value: string): void {
    this.bookingSearch.set(value);
    this.bookingPage.set(1);
  }

  constructor() {
    effect(() => {
      this.driver();
      this.auth.session();
      if (!this.editingInfo()) this.syncEditFields();
    });
  }

  async activateTab(tab: UserTab): Promise<void> {
    this.activeTab.set(tab);
    const token = this.auth.session()?.apiToken;
    if (!token) return;
    if (tab === 'bookings') {
      await Promise.all([this.store.loadUserBills(token), this.finder()?.loadBookings()]);
    } else if (tab === 'info') {
      const profile = await this.store.loadUserProfile(token);
      this.finder()?.syncProfile({ name: profile.name, phone: profile.phone, age: profile.age, drivingLicenseNo: profile.drivingLicenseNo, vehicleNos: profile.vehicleNos });
    }
  }

  private syncEditFields(): void {
    const parts = this.fullName().trim().split(/\s+/);
    this.editFirstName.set(parts[0] ?? '');
    this.editLastName.set(parts.slice(1).join(' '));
    this.editPhone.set(this.currentPhone() === 'Not set' ? '' : this.currentPhone());
    this.editAge.set(String(this.driver()?.age ?? ''));
    this.editDlNo.set(this.driver()?.drivingLicenseNo ?? '');
    this.editPassword.set('');
    this.editConfirmPassword.set('');
    const cur = this.currentVehicles();
    this.editVehicles.set(cur.length ? cur.map(v => ({ ...v })) : [{ kind: 'car', number: '' }]);
  }

  categoryLabel(kind: VehicleKind): string {
    return VEHICLE_CATEGORIES.find(c => c.kind === kind)?.label ?? 'Four-wheeler';
  }

  startEdit(): void {
    this.syncEditFields();
    this.saveError.set('');
    this.saveStatus.set('');
    this.editingInfo.set(true);
  }

  cancelEdit(): void {
    this.saveError.set('');
    this.editingInfo.set(false);
  }

  addVehicleRow(): void {
    this.editVehicles.update(list => [...list, { kind: 'car', number: '' }]);
  }

  updateVehicleKind(idx: number, kind: VehicleKind): void {
    this.editVehicles.update(list => list.map((v, i) => i === idx ? { ...v, kind } : v));
  }

  updateVehicleNumber(idx: number, number: string): void {
    this.editVehicles.update(list => list.map((v, i) => i === idx ? { ...v, number } : v));
  }

  removeVehicleRow(idx: number): void {
    this.editVehicles.update(list => list.filter((_, i) => i !== idx));
  }

  async saveProfile(): Promise<void> {
    this.saveError.set('');
    this.saveStatus.set('');
    const first = this.editFirstName().trim();
    const last = this.editLastName().trim();
    const fullName = [first, last].filter(Boolean).join(' ');
    const phone = this.editPhone().trim();
    const age = this.editAge().trim();
    const pass = this.editPassword();
    const cpass = this.editConfirmPassword();

    if (!first || !phone || Number(age) < 18 || Number(age) > 120) {
      this.saveError.set('First name and mobile number are required.');
      return;
    }
    if (pass && pass !== cpass) {
      this.saveError.set('Password and confirm password do not match.');
      return;
    }
    const cleanVehicles = this.editVehicles()
      .map(v => ({ kind: v.kind, number: v.number.trim().toUpperCase().replace(/\s+/g, '') }))
      .filter(v => v.number.length > 0);
    if (!cleanVehicles.length) {
      this.saveError.set('Please enter at least one valid vehicle number.');
      return;
    }

    const patch = {
      name: fullName,
      phone,
      age: Number(age),
      drivingLicenseNo: this.editDlNo().trim().toUpperCase(),
      vehicleNos: cleanVehicles.map(v => v.number),
      vehicles: cleanVehicles,
      ...(pass ? { password: pass } : {}),
    };
    try { await this.auth.updateUserProfile(patch); }
    catch (error) { this.saveError.set(apiError(error)); return; }
    this.finder()?.syncProfile(patch);
    this.editingInfo.set(false);
    this.saveStatus.set('Profile updated successfully.');
  }

  agencyName = (b: Bill) => b.agencyName ?? b.agencyId;

  openAddVehicle(): void {
    void this.openVehicleInfo();
  }

  private async openVehicleInfo(): Promise<void> {
    await this.activateTab('info');
    this.startEdit();
  }

  openLocation(): void {
    this.finder()?.openLocationPrompt();
  }

  onSearchInput(value: string): void {
    this.finder()?.query.set(value);
  }

  async submitSearch(): Promise<void> {
    const finder = this.finder();
    const q = (finder?.query() ?? '').trim();
    if (!q) {
      this.clearRagHits();
      void this.activateTab('agencies');
      await finder?.search();
      return;
    }

    if (await finder?.searchIfMatched(q)) {
      this.clearRagHits();
      void this.activateTab('agencies');
      return;
    }

    if (q.length < 2) {
      this.clearRagHits();
      this.ragError.set('Enter at least 2 characters to search.');
      return;
    }

    const loc = finder?.location();
    this.aiSearching.set(true);
    this.ragError.set('');
    this.ragAnswer.set('');
    this.ragAction.set(null);
    this.ragActionLabel.set('');
    try {
      const res = await this.rag.userAsk({
        query: q,
        city: loc?.name,
        latitude: loc?.lat,
        longitude: loc?.lng,
        vehicle_kind: finder?.vehicleKind(),
        k: 3,
      });
      const isPolicyQuery = /\b(policy|policies|rule|rules|overnight|covered|cctv|overtime|fine|fines|sop|document|facility|allowed|restrict|restriction|guidelines)\b/i.test(q);
      this.ragAnswer.set(res.answer);
      this.ragAction.set(res.action);
      this.ragActionLabel.set(res.action_label ?? '');
      this.ragHits.set(isPolicyQuery ? res.hits : []);
    } catch (err) {
      this.clearRagHits();
      this.ragError.set(apiError(err));
    } finally {
      this.aiSearching.set(false);
    }
  }

  goToRagAction(): void {
    const act = this.ragAction();
    if (!act) return;
    this.clearRagHits();
    void this.activateTab(act);
  }

  clearRagHits(): void {
    this.ragAnswer.set('');
    this.ragAction.set(null);
    this.ragActionLabel.set('');
    this.ragHits.set([]);
    this.ragError.set('');
  }

  toggleBill(id: string): void {
    this.expandedBillId.update(cur => cur === id ? null : id);
  }

  async payBill(billId: string): Promise<void> {
    const token = this.auth.session()?.apiToken;
    if (!token) return;
    this.payingBillId.set(billId);
    try {
      await this.store.payUserBill(token, billId);
    } finally {
      this.payingBillId.set(null);
    }
  }

  toggleBookingSearch(): void {
    this.showBookingSearch.update(v => !v);
    if (!this.showBookingSearch()) this.setBookingSearch('');
  }

  setBookingPageSize(sz: number): void {
    this.bookingPageSize.set(sz);
    this.bookingPage.set(1);
  }

  filterLabel(): string {
    const map: Record<BookingFilter, string> = { all: 'Filter', confirmed: 'Confirmed', cancelled: 'Cancelled', unpaid: 'Unpaid', paid: 'Paid' };
    return map[this.bookingFilter()];
  }

}
