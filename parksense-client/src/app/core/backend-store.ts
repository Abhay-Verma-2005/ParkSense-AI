import { Injectable, computed, inject, signal } from '@angular/core';
import { AgencyBooking, AgencyOverview, ApiBill, ApiTicket, ParkingApi } from './parking-api';
import { Agency, Bill, Driver, ParkingAgency, ParkingBooking, Ticket, VehicleKind } from './models';

@Injectable({ providedIn: 'root' })
export class BackendStore {
  private readonly api = inject(ParkingApi);
  private readonly _agencies = signal<Agency[]>([]);
  private readonly _drivers = signal<Driver[]>([]);
  private readonly _tickets = signal<Ticket[]>([]);
  private readonly _bills = signal<Bill[]>([]);
  private readonly _bookings = signal<ParkingBooking[]>([]);
  private readonly _agencyBookings = signal<AgencyBooking[]>([]);
  private readonly _overview = signal<AgencyOverview | null>(null);
  readonly agencies = computed(() => this._agencies());
  readonly overview = computed(() => this._overview());
  readonly bills = computed(() => this._bills());
  readonly tickets = computed(() => this._tickets());
  readonly bookings = computed(() => this._bookings());
  readonly reservedBookings = computed(() => this._agencyBookings());
  readonly ready = Promise.resolve();

  agency = (id: string) => this._agencies().find(x => x.id === id);
  driver = (id: string) => this._drivers().find(x => x.id === id);
  bill = (id: string) => this._bills().find(x => x.id === id);
  activeOf = (id: string) => this._tickets().filter(x => x.agencyId === id && x.exitMs === undefined);
  historyOf = (id: string) => this._tickets().filter(x => x.agencyId === id);
  billsOf = (id: string) => this._bills().filter(x => x.agencyId === id);
  billsForVehicles = (nos: string[]) => this._bills().filter(x => nos.includes(x.vehicleNo));
  bookingsForDriver = (_nos: string[]) => this._bookings();
  agencyBookings = (id: string) => this._bookings().filter(x => x.agencyId === id);
  activeTicketsForVehicles = (nos: string[]) => this._tickets().filter(x => x.exitMs === undefined && nos.includes(x.vehicleNo));
  freeSlots(id: string, kind: VehicleKind): number {
    const agency = this.agency(id);
    return agency ? Math.max(0, agency.slots[kind] - this.activeOf(id).filter(x => x.kind === kind).length) : 0;
  }

  async loadAgencyOverview(token: string): Promise<void> {
    this._overview.set(await this.api.overview(token));
  }

  async loadAgencyProfile(token: string): Promise<Agency> {
    const profile = this.toAgency(await this.api.agencyProfile(token));
    this._agencies.set([profile]);
    return profile;
  }

  async loadAgencyVehicles(token: string): Promise<void> {
    this._tickets.set((await this.api.activeTickets(token)).map(x => this.toTicket(x)));
  }

  async loadAgencyBookings(token: string): Promise<void> {
    this._agencyBookings.set(await this.api.agencyBookings(token));
  }

  async loadAgencyBills(token: string): Promise<void> {
    this._bills.set((await this.api.agencyBills(token)).map(x => this.toBill(x)));
  }

  async loadUserProfile(token: string): Promise<Driver> {
    const profile = this.toDriver(await this.api.profile(token));
    this._drivers.set([profile]);
    return profile;
  }

  async loadUserBookings(token: string): Promise<void> {
    this._bookings.set(await this.api.bookings(token));
  }

  async loadUserBills(token: string): Promise<void> {
    this._bills.set((await this.api.userBills(token)).map(x => this.toBill(x)));
  }

  async updateAgency(token: string, value: { name: string; ownerName: string; phone: string; password?: string; description: string; city: string; address: string; lat: number | null; lng: number | null; slots: Record<VehicleKind, number>; rates: Record<VehicleKind, number>; overtimeLimitHrs: number; overtimeCharge: number }): Promise<void> {
    const { lat, lng, ...rest } = value;
    await this.api.updateAgency(token, { ...rest, latitude: lat, longitude: lng });
    await this.loadAgencyProfile(token);
  }

  async enter(token: string, value: { kind: VehicleKind; vehicleNo: string; ownerName: string }): Promise<Ticket> {
    const ticket = await this.api.enterVehicle(token, value);
    this._tickets.update(all => [...all.filter(x => x.id !== ticket.id), this.toTicket(ticket)]);
    this._agencyBookings.update(all => all.filter(b => b.vehicleNo.toUpperCase() !== ticket.vehicleNo.toUpperCase()));
    return this.toTicket(ticket);
  }

  async checkout(token: string, ticketId: number): Promise<Bill> {
    const bill = this.toBill(await this.api.exitVehicle(token, ticketId));
    this._tickets.update(all => all.map(x => x.id === ticketId ? { ...x, exitMs: bill.exitMs } : x));
    this._bills.update(all => [bill, ...all.filter(x => x.id !== bill.id)]);
    return bill;
  }

  async markBillReceived(token: string, billId: string, method: 'Cash' | 'Digital'): Promise<Bill> {
    const bill = this.toBill(await this.api.receiveBill(token, billId, method));
    this._bills.update(all => all.map(x => x.id === bill.id ? bill : x));
    return bill;
  }

  async payUserBill(token: string, billId: string): Promise<Bill> {
    const bill = this.toBill(await this.api.payUserBill(token, billId));
    this._bills.update(all => all.map(x => x.id === bill.id ? bill : x));
    return bill;
  }

  async addVehicle(token: string, vehicleNo: string, kind: VehicleKind = 'car'): Promise<Driver> {
    const profile = await this.api.addVehicle(token, vehicleNo, kind);
    const driver = this.toDriver(profile);
    this._drivers.set([driver]);
    return driver;
  }

  async removeVehicle(token: string, vehicleNo: string): Promise<void> {
    const profile = await this.api.profile(token);
    await this.api.removeVehicle(token, vehicleNo);
    const d = this.toDriver(profile);
    this._drivers.set([{ ...d, vehicleNos: d.vehicleNos.filter(x => x !== vehicleNo), vehicles: d.vehicles?.filter(x => x.vehicleNo !== vehicleNo) }]);
  }

  async updateDriver(token: string, profile: { name: string; phone: string; age: number; drivingLicenseNo?: string; password?: string }): Promise<void> {
    const driver = await this.api.updateProfile(token, profile);
    this._drivers.set([this.toDriver(driver)]);
  }

  async cancelBooking(token: string, id: string): Promise<void> {
    await this.api.cancelBooking(token, id);
    this._bookings.update(items => items.map(x => x.id === id ? { ...x, status: 'Cancelled' } : x));
  }

  async book(token: string, agencyId: string, vehicleNo: string, kind: VehicleKind): Promise<ParkingBooking> {
    const raw = await this.api.book(token, { agencyId, vehicleNo, kind });
    const item = { ...raw, kind: raw.kind.toLowerCase() as VehicleKind };
    this._bookings.update(items => [item, ...items]);
    return item;
  }

  isAgencyReady(a: Agency): boolean {
    return !!a.city.trim() && !!a.address.trim() && Object.values(a.slots).some(x => x > 0);
  }

  private toDriver(p: { id: string; name: string; phone: string; age: number; drivingLicenseNo?: string; vehicleNos: string[]; vehicles?: { vehicleNo: string; kind: string }[] }): Driver {
    return {
      id: p.id, name: p.name, phone: p.phone, age: p.age, drivingLicenseNo: p.drivingLicenseNo, vehicleNos: p.vehicleNos,
      vehicles: (p.vehicles ?? p.vehicleNos.map(v => ({ vehicleNo: v, kind: 'car' }))).map(v => ({
        vehicleNo: v.vehicleNo, kind: String(v.kind).toLowerCase() as VehicleKind,
      })),
    };
  }

  private toAgency(a: { id: string; name: string; ownerName: string; phone: string; description: string; city: string; address: string; latitude: number | null; longitude: number | null; rating: number; reviewCount: number; slots: Record<VehicleKind, number>; rates: Record<VehicleKind, number>; overtimeLimitHrs: number; overtimeCharge: number }): Agency {
    return { id: a.id, name: a.name, ownerName: a.ownerName, phone: a.phone, description: a.description, city: a.city, address: a.address,
      lat: a.latitude, lng: a.longitude, rating: a.rating, reviewCount: a.reviewCount,
      slots: a.slots, rates: a.rates, overtimeLimitHrs: a.overtimeLimitHrs, overtimeCharge: a.overtimeCharge };
  }

  private toTicket(t: ApiTicket): Ticket {
    return { id: t.id, agencyId: t.agencyId, ownerName: t.ownerName, vehicleNo: t.vehicleNo, kind: t.kind.toLowerCase() as VehicleKind,
      slotNo: t.slotNo, entryMs: Date.parse(t.entryAt), exitMs: t.exitAt ? Date.parse(t.exitAt) : undefined };
  }

  private toBill(b: ApiBill): Bill {
    return { id: b.id, agencyId: b.agencyId, agencyName: b.agencyName, ticketId: b.ticketId, ownerName: b.ownerName, vehicleNo: b.vehicleNo,
      kind: b.kind.toLowerCase() as VehicleKind, entryMs: Date.parse(b.entryAt), exitMs: Date.parse(b.exitAt), actualHours: b.actualHours,
      billedHours: b.billedHours, rate: b.rate, base: b.base, overtime: b.overtime, total: b.total,
      status: b.status.toUpperCase() as Bill['status'],
      paidMs: b.paidAt ? Date.parse(b.paidAt) : undefined,
      txnId: b.txnId ?? undefined };
  }
}
