using ParkSense.Models.Enums;

namespace ParkSense.Models.Entities;

/// <summary>Tenant root. Agency.Id is the tenant key used for isolation everywhere.</summary>
public sealed class Agency : BaseEntity<string>
{
    public string Name { get; set; } = "";
    public string OwnerName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Description { get; set; } = "";
    public string City { get; set; } = "";
    public string Address { get; set; } = "";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public decimal Rating { get; set; }
    public int ReviewCount { get; set; }
    public string PasswordHash { get; set; } = "";
    public int OvertimeLimitHrs { get; set; }
    public decimal OvertimeCharge { get; set; }
    public List<AgencyVehicleConfig> VehicleConfigs { get; set; } = new();
}

public sealed class ParkingBooking : BaseEntity<string>
{
    public string AgencyId { get; set; } = "";
    public string DriverId { get; set; } = "";
    public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; }
    public int SlotNo { get; set; }
    public DateTimeOffset BookedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public string BookingStatus { get; set; } = "Confirmed";
}

/// <summary>Slots + hourly rate for one vehicle kind of one agency.</summary>
public sealed class AgencyVehicleConfig : BaseEntity<string>
{
    public string AgencyId { get; set; } = "";
    public VehicleKind Kind { get; set; }
    public int Slots { get; set; }
    public decimal Rate { get; set; }
}
