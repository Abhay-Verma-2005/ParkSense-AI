using Microsoft.EntityFrameworkCore;
using ParkSense.Infrastructure.Data;
using ParkSense.Application.Dtos;
using ParkSense.Models.Entities;

namespace ParkSense.Application.Services;

public interface IVehicleService
{
    Task<TicketDto> EntryAsync(EntryRequest r, CancellationToken ct);
    Task<BillDto> ExitAsync(long ticketId, CancellationToken ct);
    Task<List<TicketDto>> ActiveAsync(CancellationToken ct);
    Task<List<TicketDto>> HistoryAsync(int limit, CancellationToken ct);
}

public sealed class VehicleService(AppDbContext db, ICurrentUser user, TimeProvider time) : IVehicleService
{
    public async Task<TicketDto> EntryAsync(EntryRequest r, CancellationToken ct)
    {
        var agencyId = user.RequireAgencyId();
        var vehicleNo = VehicleNumber.Normalize(r.VehicleNo);
        var cfg = await db.VehicleConfigs.AsNoTracking().FirstOrDefaultAsync(c => c.AgencyId == agencyId && c.Kind == r.Kind, ct)
                  ?? throw AppException.NotFound("Vehicle type is not configured for this agency.");
        if (cfg.Slots == 0) throw AppException.BadRequest($"This agency has no {r.Kind} slots.");

        // The partial unique indexes (active slot / active vehicle) are the real guard; retry covers concurrent entries.
        for (var attempt = 0; attempt < 3; attempt++)
        {
            if (await db.Tickets.AnyAsync(t => t.AgencyId == agencyId && t.VehicleNo == vehicleNo && t.ExitAt == null, ct))
                throw AppException.Conflict("This vehicle is already parked.");

            var now = time.GetUtcNow();
            await db.ParkingBookings.Where(b => b.AgencyId == agencyId && b.BookingStatus == "Confirmed" && b.ExpiresAt <= now)
                .ExecuteUpdateAsync(q => q.SetProperty(b => b.BookingStatus, "Expired"), ct);
            var booking = await db.ParkingBookings.FirstOrDefaultAsync(b => b.AgencyId == agencyId && b.VehicleNo == vehicleNo
                && b.Kind == r.Kind && b.BookingStatus == "Confirmed" && b.ExpiresAt > now, ct);
            var occupied = (await db.Tickets.Where(t => t.AgencyId == agencyId && t.Kind == r.Kind && t.ExitAt == null)
                    .Select(t => t.SlotNo).ToListAsync(ct))
                .Concat(await db.ParkingBookings.Where(b => b.AgencyId == agencyId && b.Kind == r.Kind
                    && b.BookingStatus == "Confirmed" && b.ExpiresAt > now && (booking == null || b.Id != booking.Id))
                    .Select(b => b.SlotNo).ToListAsync(ct)).ToHashSet();
            var slot = booking?.SlotNo ?? FindFreeSlot(cfg.Slots, occupied)
                ?? throw AppException.Conflict($"No free {r.Kind} slots.");

            var ticket = new Ticket { AgencyId = agencyId, OwnerName = r.OwnerName.Trim(), VehicleNo = vehicleNo, Kind = r.Kind, SlotNo = slot, EntryAt = now };
            db.Tickets.Add(ticket);
            if (booking is not null) booking.BookingStatus = "Arrived";
            db.AddAudit(now, agencyId, agencyId, Roles.Agency, "vehicle.entry", "vehicle", vehicleNo);
            try { await db.SaveChangesAsync(ct); return ticket.ToDto(); }
            catch (Exception e) when (db.IsUniqueViolation(e)) { db.ClearChanges(); }
        }
        throw AppException.Conflict("Could not allocate a slot right now. Please retry.");
    }

    public async Task<BillDto> ExitAsync(long ticketId, CancellationToken ct)
    {
        var agencyId = user.RequireAgencyId();
        var ticket = await db.Tickets.FirstOrDefaultAsync(t => t.Id == ticketId && t.AgencyId == agencyId, ct)
                     ?? throw AppException.NotFound("Ticket not found.");
        if (ticket.ExitAt is not null) throw AppException.Conflict("This vehicle has already exited.");

        var agency = await db.Agencies.AsNoTracking().FirstAsync(a => a.Id == agencyId, ct);
        var cfg = await db.VehicleConfigs.AsNoTracking().FirstAsync(c => c.AgencyId == agencyId && c.Kind == ticket.Kind, ct);

        var now = time.GetUtcNow();
        ticket.ExitAt = now;
        var arrivedBooking = await db.ParkingBookings
            .Where(b => b.AgencyId == agencyId && b.VehicleNo == ticket.VehicleNo && b.BookingStatus == "Arrived" && b.Status == "Active")
            .OrderByDescending(b => b.BookedAt)
            .FirstOrDefaultAsync(ct);
        if (arrivedBooking is not null)
            arrivedBooking.Status = "Completed";
        var actual = BillingCalculator.HoursBetween(ticket.EntryAt, now);
        var b = BillingCalculator.Calculate(actual, cfg.Rate, agency.OvertimeLimitHrs, agency.OvertimeCharge);

        var bill = new Bill
        {
            Id = $"BILL-{ticket.Id}", AgencyId = agencyId, TicketId = ticket.Id, OwnerName = ticket.OwnerName,
            VehicleNo = ticket.VehicleNo, Kind = ticket.Kind, EntryAt = ticket.EntryAt, ExitAt = now,
            ActualHours = b.ActualHours, BilledHours = b.BilledHours, Rate = b.Rate, BaseAmount = b.BaseAmount,
            OvertimeHours = b.OvertimeHours, OvertimeAmount = b.OvertimeAmount, TotalAmount = b.Total, CreatedAt = now
        };
        db.Bills.Add(bill);
        db.AddAudit(now, agencyId, agencyId, Roles.Agency, "vehicle.exit", "bill", bill.Id);
        try { await db.SaveChangesAsync(ct); }
        catch (Exception e) when (db.IsUniqueViolation(e)) { throw AppException.Conflict("This vehicle has already exited."); }
        return bill.ToDto();
    }

    public async Task<List<TicketDto>> ActiveAsync(CancellationToken ct)
    {
        var agencyId = user.RequireAgencyId();
        var list = await db.Tickets.AsNoTracking().Where(t => t.AgencyId == agencyId && t.ExitAt == null)
            .OrderBy(t => t.EntryAt).ToListAsync(ct);
        return list.Select(t => t.ToDto()).ToList();
    }

    public async Task<List<TicketDto>> HistoryAsync(int limit, CancellationToken ct)
    {
        var agencyId = user.RequireAgencyId();
        limit = Math.Clamp(limit, 1, 200);
        var list = await db.Tickets.AsNoTracking().Where(t => t.AgencyId == agencyId && t.ExitAt != null)
            .OrderByDescending(t => t.ExitAt).Take(limit).ToListAsync(ct);
        return list.Select(t => t.ToDto()).ToList();
    }

    private static int? FindFreeSlot(int slotCount, IReadOnlySet<int> occupied)
    {
        for (var slot = 1; slot <= slotCount; slot++)
            if (!occupied.Contains(slot)) return slot;
        return null;
    }
}
