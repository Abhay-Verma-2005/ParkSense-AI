using ParkSense.Models.Enums;

namespace ParkSense.Models.Entities;

public sealed class Ticket : BaseEntity<long>
{
    public string AgencyId { get; set; } = "";
    public string OwnerName { get; set; } = "";
    public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; }
    public int SlotNo { get; set; }
    public DateTimeOffset EntryAt { get; set; }
    public DateTimeOffset? ExitAt { get; set; }
}
