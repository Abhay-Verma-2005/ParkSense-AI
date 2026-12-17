using ParkSense.Models.Enums;

namespace ParkSense.Models.Entities;

/// <summary>Immutable snapshot of how an invoice was computed + its payment state.</summary>
public sealed class Bill : BaseEntity<string>
{
    public string AgencyId { get; set; } = "";
    public long TicketId { get; set; }
    public string OwnerName { get; set; } = "";
    public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; }
    public DateTimeOffset EntryAt { get; set; }
    public DateTimeOffset ExitAt { get; set; }
    public decimal ActualHours { get; set; }
    public decimal BilledHours { get; set; }
    public decimal Rate { get; set; }
    public decimal BaseAmount { get; set; }
    public decimal OvertimeHours { get; set; }
    public decimal OvertimeAmount { get; set; }
    public decimal TotalAmount { get; set; }
    public PayStatus PaymentStatus { get; set; } = PayStatus.Pending;
    public DateTimeOffset? PaidAt { get; set; }
    public string? TxnId { get; set; }
}

public sealed class AuditLog : BaseEntity<long>
{
    public string? AgencyId { get; set; }
    public string ActorId { get; set; } = "";
    public string ActorRole { get; set; } = "";
    public string Action { get; set; } = "";
    public string? EntityType { get; set; }
    public string? EntityId { get; set; }
    public DateTimeOffset OccurredAt { get; set; }
}
