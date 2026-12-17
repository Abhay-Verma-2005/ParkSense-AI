using ParkSense.Models.Enums;

namespace ParkSense.Models.Entities;

public sealed class Driver : BaseEntity<string>
{
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public int Age { get; set; }
    public string Gender { get; set; } = "NA";
    public string DrivingLicenseNo { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public List<DriverVehicle> Vehicles { get; set; } = new();

    public bool HasBookingProfile =>
        !string.IsNullOrWhiteSpace(DrivingLicenseNo)
        && !string.IsNullOrWhiteSpace(Phone)
        && Vehicles.Any(v => !v.IsDeleted && !string.IsNullOrWhiteSpace(v.VehicleNo));
}

/// <summary>A vehicle number belongs to exactly one driver.</summary>
public sealed class DriverVehicle : BaseEntity<string>
{
    public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; } = VehicleKind.Car;
    public string DriverId { get; set; } = "";
}
