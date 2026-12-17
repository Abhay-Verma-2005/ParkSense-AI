export type VehicleKind = 'car' | 'bike' | 'heavy';
export const VEHICLE_KINDS: VehicleKind[] = ['car', 'bike', 'heavy'];
export const KIND_LABEL: Record<VehicleKind, string> = { car: 'Car', bike: 'Two-wheeler', heavy: 'Heavy vehicle' };
export const KIND_ICON: Record<VehicleKind, string> = { car: 'directions_car', bike: 'two_wheeler', heavy: 'local_shipping' };
export type PayStatus = 'PENDING' | 'COMPLETED' | 'REJECTED';

export interface Agency {
  id: string; name: string; ownerName: string; phone: string; description: string;
  address: string; city: string; lat: number | null; lng: number | null;
  rating: number; reviewCount: number;
  slots: Record<VehicleKind, number>;
  rates: Record<VehicleKind, number>;
  overtimeLimitHrs: number; overtimeCharge: number;
}
export interface ParkingAvailability { total: number; occupied: number; available: number; hourlyRate: number }
export interface ParkingAgency {
  id: string; name: string; description: string; city: string; address: string;
  lat: number | null; lng: number | null; distanceKm: number | null; rating: number; reviewCount: number;
  vehicles: Record<VehicleKind, ParkingAvailability>;
  overtimeLimitHrs: number; overtimeCharge: number;
}
export interface ParkingBooking {
  id: string; agencyId: string; agencyName: string; city: string; address: string;
  vehicleNo: string; kind: VehicleKind; slotNo: number; hourlyRate: number;
  bookedAt: string; expiresAt: string; status: string; entryAt?: string | null;
}
export interface Ticket {
  id: number; agencyId: string; ownerName: string; vehicleNo: string; kind: VehicleKind;
  slotNo: number; entryMs: number; exitMs?: number;
}
export interface Bill {
  id: string; agencyId: string; agencyName?: string | null; ticketId: number; ownerName: string; vehicleNo: string; kind: VehicleKind;
  entryMs: number; exitMs: number; actualHours: number; billedHours: number; rate: number;
  base: number; overtime: number; total: number; status: PayStatus;
  paidMs?: number; txnId?: string;
}
export interface Driver {
  id: string; name: string; phone: string; age: number; drivingLicenseNo?: string; vehicleNos: string[];
  vehicles?: { vehicleNo: string; kind: VehicleKind }[];
}
export type Session = { role: 'agency' | 'user'; id: string; name: string; apiToken: string };
