using ParkSense.Application.Dtos;
using ParkSense.Models.Entities;

namespace ParkSense.Application.Services;

public static class Mappings
{
    public static TicketDto ToDto(this Ticket t) =>
        new(t.Id, t.AgencyId, t.OwnerName, t.VehicleNo, t.Kind, t.SlotNo, t.EntryAt, t.ExitAt);

    public static BillDto ToDto(this Bill b, string? agencyName = null) =>
        new(b.Id, b.AgencyId, agencyName, b.TicketId, b.OwnerName, b.VehicleNo, b.Kind, b.EntryAt, b.ExitAt, b.ActualHours,
            b.BilledHours, b.Rate, b.BaseAmount, b.OvertimeHours, b.OvertimeAmount, b.TotalAmount, b.PaymentStatus, b.PaidAt, b.TxnId);

    public static AgencyDto ToDto(this Agency a) => new(a.Id, a.Name, a.OwnerName, a.Phone, a.Description, a.City, a.Address, a.Latitude, a.Longitude, a.Rating, a.ReviewCount,
        PerKind<int>.Build(k => a.VehicleConfigs.FirstOrDefault(c => c.Kind == k)?.Slots ?? 0),
        PerKind<decimal>.Build(k => a.VehicleConfigs.FirstOrDefault(c => c.Kind == k)?.Rate ?? 0m),
        a.OvertimeLimitHrs, a.OvertimeCharge);
}
