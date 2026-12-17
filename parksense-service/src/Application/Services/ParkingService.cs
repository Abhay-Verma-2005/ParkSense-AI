using Microsoft.EntityFrameworkCore;
using ParkSense.Infrastructure.Data;
using ParkSense.Application.Dtos;
using ParkSense.Models.Entities;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Services;

public interface IParkingService
{
    Task<List<ParkingAgencyDto>> SearchAsync(ParkingSearchRequest request, CancellationToken ct);
    Task<ParkingAgencyDto> DetailsAsync(string agencyId, double? latitude, double? longitude, CancellationToken ct);
    Task<ParkingBookingDto> BookAsync(CreateParkingBookingRequest request, CancellationToken ct);
    Task<List<ParkingBookingDto>> MyBookingsAsync(int page = 1, int pageSize = 0, CancellationToken ct = default);
    Task CancelAsync(string bookingId, CancellationToken ct);
}

/// <summary>
/// Geospatial and keyword fallback behind the public RAG-ready search route.
/// Replace SearchAsync with the Python/RAG adapter when that service is attached.
/// </summary>
public sealed class ParkingService(AppDbContext db, ICurrentUser currentUser, TimeProvider time, IUuidGenerator uuidGenerator) : IParkingService
{
    public async Task<List<ParkingAgencyDto>> SearchAsync(ParkingSearchRequest request, CancellationToken ct)
    {
        await ExpireStaleBookingsAsync(ct);
        ValidateCoordinates(request.Latitude, request.Longitude);
        IQueryable<Agency> agencies = db.Agencies.IgnoreQueryFilters().Where(a => !a.IsDeleted).AsNoTracking()
            .Include(a => a.VehicleConfigs);

        if (!string.IsNullOrWhiteSpace(request.City))
        {
            var city = request.City.Trim().ToLower();
            agencies = agencies.Where(a => a.City.ToLower() == city);
        }
        if (!string.IsNullOrWhiteSpace(request.Query))
        {
            var term = request.Query.Trim().ToLower();
            agencies = agencies.Where(a => a.Name.ToLower().Contains(term) || a.Description.ToLower().Contains(term)
                || a.City.ToLower().Contains(term) || a.Address.ToLower().Contains(term));
        }

        var rows = await agencies.Take(500).ToListAsync(ct);
        var ids = rows.Select(x => x.Id).ToArray();
        var tickets = await db.Tickets.AsNoTracking().Where(t => ids.Contains(t.AgencyId) && t.ExitAt == null)
            .GroupBy(t => new { t.AgencyId, t.Kind }).Select(g => new { g.Key.AgencyId, g.Key.Kind, Count = g.Count() }).ToListAsync(ct);
        var bookings = await db.ParkingBookings.AsNoTracking().Where(b => ids.Contains(b.AgencyId) && b.BookingStatus == "Confirmed")
            .GroupBy(b => new { b.AgencyId, b.Kind }).Select(g => new { g.Key.AgencyId, g.Key.Kind, Count = g.Count() }).ToListAsync(ct);

        var result = rows.Select(a => ToParkingDto(a,
                tickets.Where(x => x.AgencyId == a.Id).Select(x => (x.Kind, x.Count))
                    .Concat(bookings.Where(x => x.AgencyId == a.Id).Select(x => (x.Kind, x.Count))),
                DistanceKm(request.Latitude, request.Longitude, a.Latitude, a.Longitude)))
            .OrderBy(x => x.DistanceKm ?? double.MaxValue)
            .ThenBy(x => x.Name)
            .Take(100).ToList();
        return request.VehicleKind is { } kind ? result.Where(x => x.Vehicles.Get(kind).Available > 0).ToList() : result;
    }

    public async Task<ParkingAgencyDto> DetailsAsync(string agencyId, double? latitude, double? longitude, CancellationToken ct)
    {
        await ExpireStaleBookingsAsync(ct);
        ValidateCoordinates(latitude, longitude);
        var agency = await db.Agencies.IgnoreQueryFilters().Where(a => !a.IsDeleted).AsNoTracking().Include(a => a.VehicleConfigs)
            .FirstOrDefaultAsync(a => a.Id == agencyId, ct)
            ?? throw AppException.NotFound("Parking agency not found.");
        var ticketCounts = await db.Tickets.AsNoTracking().Where(t => t.AgencyId == agencyId && t.ExitAt == null)
            .GroupBy(t => t.Kind).Select(g => new { Kind = g.Key, Count = g.Count() }).ToListAsync(ct);
        var bookingCounts = await db.ParkingBookings.AsNoTracking().Where(b => b.AgencyId == agencyId && b.BookingStatus == "Confirmed")
            .GroupBy(b => b.Kind).Select(g => new { Kind = g.Key, Count = g.Count() }).ToListAsync(ct);
        return ToParkingDto(agency, ticketCounts.Select(x => (x.Kind, x.Count)).Concat(bookingCounts.Select(x => (x.Kind, x.Count))),
            DistanceKm(latitude, longitude, agency.Latitude, agency.Longitude));
    }

    public async Task<ParkingBookingDto> BookAsync(CreateParkingBookingRequest request, CancellationToken ct)
    {
        await ExpireStaleBookingsAsync(ct);
        var driverId = currentUser.RequireDriverId();
        var driver = await db.Drivers.AsNoTracking().Include(d => d.Vehicles).FirstOrDefaultAsync(d => d.Id == driverId, ct)
            ?? throw AppException.NotFound("User not found.");
        if (!driver.HasBookingProfile)
            throw AppException.BadRequest("Complete your profile with a driving license, mobile number, and vehicle before booking.");
        var vehicleNo = VehicleNumber.Normalize(request.VehicleNo);
        if (!driver.Vehicles.Any(v => v.VehicleNo == vehicleNo))
            throw AppException.Forbidden("Choose a vehicle registered to your account.");
        if (await db.ParkingBookings.AnyAsync(b => b.VehicleNo == vehicleNo && b.BookingStatus == "Confirmed", ct))
            throw AppException.Conflict($"Vehicle {vehicleNo} already has an active reservation.");
        if (await db.Tickets.AnyAsync(t => t.VehicleNo == vehicleNo && t.ExitAt == null, ct))
            throw AppException.Conflict($"Vehicle {vehicleNo} is currently parked.");

        var agency = await db.Agencies.IgnoreQueryFilters().Where(a => !a.IsDeleted).Include(a => a.VehicleConfigs)
            .FirstOrDefaultAsync(a => a.Id == request.AgencyId, ct)
            ?? throw AppException.NotFound("Parking agency not found.");
        var config = agency.VehicleConfigs.FirstOrDefault(c => c.Kind == request.Kind)
            ?? throw AppException.BadRequest("This vehicle type is not available at this agency.");

        for (var attempt = 0; attempt < 3; attempt++)
        {
            var occupied = (await db.Tickets.AsNoTracking()
                    .Where(t => t.AgencyId == agency.Id && t.Kind == request.Kind && t.ExitAt == null)
                    .Select(t => t.SlotNo).ToListAsync(ct))
                .Concat(await db.ParkingBookings.AsNoTracking()
                    .Where(b => b.AgencyId == agency.Id && b.Kind == request.Kind && b.BookingStatus == "Confirmed")
                    .Select(b => b.SlotNo).ToListAsync(ct)).ToHashSet();
            var slot = FindFreeSlot(config.Slots, occupied)
                ?? throw AppException.Conflict("No spaces are currently available for this vehicle type.");
            var now = time.GetUtcNow();
            var booking = new ParkingBooking
            {
                Id = $"PK-{uuidGenerator.NewId()}".ToUpperInvariant(), AgencyId = agency.Id, DriverId = driverId,
                VehicleNo = vehicleNo, Kind = request.Kind, SlotNo = slot, BookedAt = now,
                ExpiresAt = now.AddMinutes(30), BookingStatus = "Confirmed"
            };
            db.ParkingBookings.Add(booking);
            db.AddAudit(now, agency.Id, driverId, Roles.Driver, "parking.booked", "booking", booking.Id);
            try
            {
                await db.SaveChangesAsync(ct);
                return ToBookingDto(booking, agency.Name, agency.City, agency.Address, config.Rate);
            }
            catch (Exception e) when (db.IsUniqueViolation(e)) { db.ClearChanges(); }
        }
        throw AppException.Conflict("Availability changed. Refresh and try again.");
    }

    public async Task<List<ParkingBookingDto>> MyBookingsAsync(int page = 1, int pageSize = 0, CancellationToken ct = default)
    {
        await ExpireStaleBookingsAsync(ct);
        var driverId = currentUser.RequireDriverId();
        var ordered = from b in db.ParkingBookings.AsNoTracking()
                      join a in db.Agencies.AsNoTracking() on b.AgencyId equals a.Id
                      where b.DriverId == driverId
                      orderby b.BookedAt descending
                      select new { Booking = b, a.Name, a.City, a.Address,
                          Rate = a.VehicleConfigs.Where(c => c.Kind == b.Kind).Select(c => c.Rate).FirstOrDefault() };
        var paged = pageSize > 0 ? ordered.Skip(Math.Max(0, page - 1) * pageSize).Take(pageSize) : ordered.Take(100);
        var rows = await paged.ToListAsync(ct);
        var arrivedNos = rows.Where(x => x.Booking.BookingStatus == "Arrived").Select(x => x.Booking.VehicleNo).Distinct().ToList();
        var activeTickets = arrivedNos.Count > 0
            ? (await db.Tickets.AsNoTracking()
                .Where(t => t.ExitAt == null && arrivedNos.Contains(t.VehicleNo))
                .Select(t => new { t.AgencyId, t.VehicleNo, t.EntryAt })
                .ToListAsync(ct))
                .ToDictionary(t => (t.AgencyId, t.VehicleNo), t => t.EntryAt)
            : new Dictionary<(string AgencyId, string VehicleNo), DateTimeOffset>();
        return rows.Select(x =>
        {
            DateTimeOffset entryAt = default;
            var isEligibleActive = x.Booking.BookingStatus == "Arrived" && x.Booking.Status == "Active";
            var hasActiveTicket = isEligibleActive && activeTickets.Remove((x.Booking.AgencyId, x.Booking.VehicleNo), out entryAt);
            var status = x.Booking.BookingStatus == "Arrived" && !hasActiveTicket
                ? "Completed"
                : x.Booking.BookingStatus;
            return ToBookingDto(x.Booking, x.Name, x.City, x.Address, x.Rate, hasActiveTicket ? entryAt : null, status);
        }).ToList();
    }

    public async Task CancelAsync(string bookingId, CancellationToken ct)
    {
        var driverId = currentUser.RequireDriverId();
        var booking = await db.ParkingBookings.FirstOrDefaultAsync(b => b.Id == bookingId && b.DriverId == driverId, ct)
            ?? throw AppException.NotFound("Booking not found.");
        if (booking.BookingStatus != "Confirmed") throw AppException.Conflict("Only active bookings can be cancelled.");
        booking.BookingStatus = "Cancelled";
        booking.Status = "Cancelled";
        db.AddAudit(time.GetUtcNow(), booking.AgencyId, driverId, Roles.Driver, "parking.booking.cancelled", "booking", booking.Id);
        await db.SaveChangesAsync(ct);
    }

    private Task<int> ExpireStaleBookingsAsync(CancellationToken ct) => db.ParkingBookings
        .Where(b => b.BookingStatus == "Confirmed" && b.ExpiresAt <= time.GetUtcNow())
        .ExecuteUpdateAsync(q => q.SetProperty(b => b.BookingStatus, "Expired").SetProperty(b => b.Status, "Expired"), ct);

    private static ParkingAgencyDto ToParkingDto(Agency agency, IEnumerable<(VehicleKind Kind, int Count)> occupied, double? distanceKm)
    {
        var used = occupied.GroupBy(x => x.Kind).ToDictionary(g => g.Key, g => g.Sum(x => x.Count));
        var configs = agency.VehicleConfigs.ToDictionary(c => c.Kind);
        return new ParkingAgencyDto(agency.Id, agency.Name, agency.Description, agency.City, agency.Address,
            agency.Latitude, agency.Longitude, agency.Rating, agency.ReviewCount, distanceKm,
            PerKind<ParkingKindAvailability>.Build(kind =>
            {
                var total = configs.GetValueOrDefault(kind)?.Slots ?? 0;
                var count = used.GetValueOrDefault(kind);
                return new ParkingKindAvailability(total, count, Math.Max(0, total - count), configs.GetValueOrDefault(kind)?.Rate ?? 0m);
            }), agency.OvertimeLimitHrs, agency.OvertimeCharge);
    }

    private static ParkingBookingDto ToBookingDto(ParkingBooking b, string name, string city, string address, decimal rate, DateTimeOffset? entryAt = null, string? status = null) =>
        new(b.Id, b.AgencyId, name, city, address, b.VehicleNo, b.Kind, b.SlotNo, rate, b.BookedAt, b.ExpiresAt, status ?? b.BookingStatus, entryAt);

    private static void ValidateCoordinates(double? latitude, double? longitude)
    {
        if (latitude.HasValue != longitude.HasValue || latitude is < -90 or > 90 || longitude is < -180 or > 180)
            throw AppException.BadRequest("Provide both valid latitude and longitude values.");
    }

    private static double? DistanceKm(double? lat1, double? lon1, double? lat2, double? lon2)
    {
        if (lat1 is null || lon1 is null || lat2 is null || lon2 is null) return null;
        const double earthRadiusKm = 6371;
        var dLat = ToRadians(lat2.Value - lat1.Value); var dLon = ToRadians(lon2.Value - lon1.Value);
        var a = Math.Pow(Math.Sin(dLat / 2), 2) + Math.Cos(ToRadians(lat1.Value)) * Math.Cos(ToRadians(lat2.Value)) * Math.Pow(Math.Sin(dLon / 2), 2);
        return earthRadiusKm * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    }

    private static double ToRadians(double value) => value * Math.PI / 180;

    private static int? FindFreeSlot(int slotCount, IReadOnlySet<int> occupied)
    {
        for (var slot = 1; slot <= slotCount; slot++)
            if (!occupied.Contains(slot)) return slot;
        return null;
    }
}
