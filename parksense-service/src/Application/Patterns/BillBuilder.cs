using ParkSense.Application.Services;
using ParkSense.Models.Entities;

namespace ParkSense.Application.Patterns;

/// <summary>Fluent Builder for constructing immutable-snapshot Bill entities.</summary>
public sealed class BillBuilder
{
    private readonly Bill _bill = new();

    public BillBuilder ForTicket(Ticket ticket)
    {
        _bill.Id = $"BILL-{ticket.Id}";
        _bill.AgencyId = ticket.AgencyId;
        _bill.TicketId = ticket.Id;
        _bill.OwnerName = ticket.OwnerName;
        _bill.VehicleNo = ticket.VehicleNo;
        _bill.Kind = ticket.Kind;
        return this;
    }

    public BillBuilder WithTiming(DateTimeOffset entryAt, DateTimeOffset exitAt)
    {
        _bill.EntryAt = entryAt;
        _bill.ExitAt = exitAt;
        return this;
    }

    public BillBuilder WithCalculation(BillBreakdown b)
    {
        _bill.ActualHours = b.ActualHours;
        _bill.BilledHours = b.BilledHours;
        _bill.Rate = b.Rate;
        _bill.BaseAmount = b.BaseAmount;
        _bill.OvertimeHours = b.OvertimeHours;
        _bill.OvertimeAmount = b.OvertimeAmount;
        _bill.TotalAmount = b.Total;
        return this;
    }

    public BillBuilder CreatedAt(DateTimeOffset createdAt)
    {
        _bill.CreatedAt = createdAt;
        return this;
    }

    public Bill Build() => _bill;
}
