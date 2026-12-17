using Microsoft.EntityFrameworkCore;
using ParkSense.Infrastructure.Data;
using ParkSense.Application.Dtos;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Services;

public interface IAgencyService
{
    Task<AgencyDto> GetMeAsync(CancellationToken ct);
    Task<AgencyDto> UpdateAsync(UpdateAgencyRequest r, CancellationToken ct);
    Task<OverviewDto> OverviewAsync(CancellationToken ct);
    Task<List<AgencyBookingDto>> BookingsAsync(CancellationToken ct);
}

public sealed class AgencyService(AppDbContext db, ICurrentUser user, TimeProvider time, IPasswordHasher hasher) : IAgencyService
{
    private static readonly VehicleKind[] Kinds = [VehicleKind.Car, VehicleKind.Bike, VehicleKind.Heavy];

    public async Task<AgencyDto> GetMeAsync(CancellationToken ct)
    {
        var id = user.RequireAgencyId();
        var a = await db.Agencies.AsNoTracking().Include(x => x.VehicleConfigs).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("Agency not found.");
        return a.ToDto();
    }

    public async Task<AgencyDto> UpdateAsync(UpdateAgencyRequest r, CancellationToken ct)
    {
        var id = user.RequireAgencyId();
        var a = await db.Agencies.Include(x => x.VehicleConfigs).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("Agency not found.");

        foreach (var k in Kinds)
        {
            var slots = r.Slots.Get(k); var rate = r.Rates.Get(k);
            if (slots is < 0 or > 5000) throw AppException.BadRequest($"Slots for {k} must be between 0 and 5000.");
            if (rate is < 0 or > 100000) throw AppException.BadRequest($"Rate for {k} must be between 0 and 100000.");

            // Never shrink a lot below a slot that is currently occupied.
            var maxOccupied = await db.Tickets.Where(t => t.AgencyId == id && t.Kind == k && t.ExitAt == null)
                .MaxAsync(t => (int?)t.SlotNo, ct) ?? 0;
            var maxBooked = await db.ParkingBookings.Where(b => b.AgencyId == id && b.Kind == k && b.BookingStatus == "Confirmed" && b.ExpiresAt > time.GetUtcNow())
                .MaxAsync(b => (int?)b.SlotNo, ct) ?? 0;
            maxOccupied = Math.Max(maxOccupied, maxBooked);
            if (slots < maxOccupied) throw AppException.BadRequest($"Cannot reduce {k} slots below {maxOccupied}: slot {maxOccupied} is occupied.");

            var cfg = a.VehicleConfigs.FirstOrDefault(c => c.Kind == k);
            if (cfg is null) a.VehicleConfigs.Add(new() { AgencyId = id, Kind = k, Slots = slots, Rate = rate });
            else { cfg.Slots = slots; cfg.Rate = rate; }
        }

        if (!string.IsNullOrWhiteSpace(r.Name)) a.Name = r.Name.Trim();
        if (r.OwnerName is not null) a.OwnerName = r.OwnerName.Trim();
        if (r.Phone is not null) a.Phone = r.Phone.Trim();
        if (!string.IsNullOrWhiteSpace(r.Password)) a.PasswordHash = hasher.Hash(r.Password);
        if (r.Description is not null) a.Description = r.Description.Trim();
        if (!string.IsNullOrWhiteSpace(r.City)) a.City = r.City.Trim();
        if (!string.IsNullOrWhiteSpace(r.Address)) a.Address = r.Address.Trim();
        if (r.Latitude is not null) a.Latitude = r.Latitude;
        if (r.Longitude is not null) a.Longitude = r.Longitude;
        a.OvertimeLimitHrs = r.OvertimeLimitHrs;
        a.OvertimeCharge = r.OvertimeCharge;

        db.AddAudit(time.GetUtcNow(), id, id, Roles.Agency, "pricing.updated", "agency", id);
        await db.SaveChangesAsync(ct);
        return a.ToDto();
    }

    public async Task<OverviewDto> OverviewAsync(CancellationToken ct)
    {
        var id = user.RequireAgencyId();
        var now = time.GetUtcNow();
        var todayStart = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero);

        var cfgs = await db.VehicleConfigs.AsNoTracking().Where(c => c.AgencyId == id).ToListAsync(ct);
        var active = await db.Tickets.AsNoTracking().Where(t => t.AgencyId == id && t.ExitAt == null)
            .GroupBy(t => t.Kind).Select(g => new { Kind = g.Key, Count = g.Count() }).ToListAsync(ct);
        var reserved = await db.ParkingBookings.AsNoTracking().Where(b => b.AgencyId == id && b.BookingStatus == "Confirmed" && b.ExpiresAt > now)
            .GroupBy(b => b.Kind).Select(g => new { Kind = g.Key, Count = g.Count() }).ToListAsync(ct);

        var paid = db.Bills.AsNoTracking().Where(b => b.AgencyId == id && b.PaymentStatus == PayStatus.Completed);
        var revenueTotal = await paid.SumAsync(b => (decimal?)b.TotalAmount, ct) ?? 0m;
        var revenueToday = await paid.Where(b => b.PaidAt >= todayStart).SumAsync(b => (decimal?)b.TotalAmount, ct) ?? 0m;
        var unpaid = await db.Bills.CountAsync(b => b.AgencyId == id && b.PaymentStatus != PayStatus.Completed, ct);

        var recent = await db.Tickets.AsNoTracking().Where(t => t.AgencyId == id)
            .OrderByDescending(t => t.EntryAt).Take(1000).Select(t => t.VehicleNo).ToListAsync(ct);
        var top = recent.GroupBy(x => x).Select(g => new TopVehicleDto(g.Key, g.Count()))
            .OrderByDescending(x => x.Visits).ThenBy(x => x.VehicleNo).Take(5).ToList();

        var occupancy = PerKind<KindOccupancy>.Build(k => new KindOccupancy(
            cfgs.FirstOrDefault(c => c.Kind == k)?.Slots ?? 0,
            (active.FirstOrDefault(x => x.Kind == k)?.Count ?? 0) + (reserved.FirstOrDefault(x => x.Kind == k)?.Count ?? 0)));

        return new OverviewDto(occupancy, active.Sum(x => x.Count) + reserved.Sum(x => x.Count), revenueTotal, revenueToday, unpaid, top);
    }

    public async Task<List<AgencyBookingDto>> BookingsAsync(CancellationToken ct)
    {
        var id = user.RequireAgencyId();
        var now = time.GetUtcNow();
        await db.ParkingBookings.Where(b => b.AgencyId == id && b.BookingStatus == "Confirmed" && b.ExpiresAt <= now)
            .ExecuteUpdateAsync(q => q.SetProperty(b => b.BookingStatus, "Expired"), ct);

        return await (from b in db.ParkingBookings.AsNoTracking()
                      join d in db.Drivers.AsNoTracking() on b.DriverId equals d.Id
                      where b.AgencyId == id && b.BookingStatus == "Confirmed" && b.ExpiresAt > now
                      orderby b.BookedAt
                      select new AgencyBookingDto(b.Id, b.VehicleNo, b.Kind, b.SlotNo, d.Name, d.Phone, b.BookedAt, b.ExpiresAt, b.BookingStatus))
            .ToListAsync(ct);
    }
}
