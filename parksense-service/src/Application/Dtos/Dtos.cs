using System.ComponentModel.DataAnnotations;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Dtos;

public sealed class PerKind<T>
{
    public T Car { get; set; } = default!;
    public T Bike { get; set; } = default!;
    public T Heavy { get; set; } = default!;
    public T Get(VehicleKind k) => k switch { VehicleKind.Car => Car, VehicleKind.Bike => Bike, _ => Heavy };
    public static PerKind<T> Build(Func<VehicleKind, T> f) =>
        new() { Car = f(VehicleKind.Car), Bike = f(VehicleKind.Bike), Heavy = f(VehicleKind.Heavy) };
}

// ----- Requests -----
public sealed class LoginRequest
{
    [Required, StringLength(32)] public string Id { get; set; } = "";
    [Required, StringLength(100)] public string Password { get; set; } = "";
}

public sealed class AgencySignupRequest
{
    [RegularExpression("^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$", ErrorMessage = "Agency ID: 3-32 letters, digits, - or _.")]
    public string? Id { get; set; }
    [Required, StringLength(80, MinimumLength = 2)] public string Name { get; set; } = "";
    [StringLength(80)] public string OwnerName { get; set; } = "";
    [RegularExpression(@"^\+?[0-9]{10,15}$")] public string Phone { get; set; } = "";
    [StringLength(80)] public string City { get; set; } = "";
    [StringLength(200)] public string Address { get; set; } = "";
    [Range(-90, 90)] public double? Latitude { get; set; }
    [Range(-180, 180)] public double? Longitude { get; set; }
    [Required, StringLength(100, MinimumLength = 8)] public string Password { get; set; } = "";
    [Range(0, 5000)] public int Car { get; set; }
    [Range(0, 5000)] public int Bike { get; set; }
    [Range(0, 5000)] public int Heavy { get; set; }
}

public sealed class UserSignupRequest
{
    [Required, RegularExpression("^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$", ErrorMessage = "Username: 3-32 letters, digits, - or _.")]
    public string Id { get; set; } = "";
    [Required, StringLength(80, MinimumLength = 2)] public string Name { get; set; } = "";
    [Range(18, 120)] public int Age { get; set; }
    [Required, RegularExpression(@"^\+?[0-9]{10,15}$", ErrorMessage = "Enter a valid phone number.")] public string Phone { get; set; } = "";
    [StringLength(15)] public string VehicleNo { get; set; } = "";
    [StringLength(32)] public string DrivingLicenseNo { get; set; } = "";
    [Required, StringLength(100, MinimumLength = 8)] public string Password { get; set; } = "";
}

public sealed class UpdateUserRequest
{
    [Required, StringLength(80, MinimumLength = 2)] public string Name { get; set; } = "";
    [Required, RegularExpression(@"^\+?[0-9]{10,15}$")] public string Phone { get; set; } = "";
    [Range(18, 120)] public int Age { get; set; }
    [StringLength(32)] public string DrivingLicenseNo { get; set; } = "";
    [StringLength(100, MinimumLength = 8)] public string? Password { get; set; }
}

public sealed class UpdateAgencyRequest
{
    [StringLength(80, MinimumLength = 2)] public string? Name { get; set; }
    [StringLength(80)] public string? OwnerName { get; set; }
    [RegularExpression(@"^\+?[0-9]{10,15}$")] public string? Phone { get; set; }
    [StringLength(100, MinimumLength = 8)] public string? Password { get; set; }
    [StringLength(500)] public string? Description { get; set; }
    [StringLength(80, MinimumLength = 2)] public string? City { get; set; }
    [StringLength(200, MinimumLength = 5)] public string? Address { get; set; }
    [Range(-90, 90)] public double? Latitude { get; set; }
    [Range(-180, 180)] public double? Longitude { get; set; }
    [Required] public PerKind<int> Slots { get; set; } = default!;
    [Required] public PerKind<decimal> Rates { get; set; } = default!;
    [Range(0, 168)] public int OvertimeLimitHrs { get; set; }
    [Range(0, 100000)] public decimal OvertimeCharge { get; set; }
}

public sealed class EntryRequest
{
    [Required, StringLength(80, MinimumLength = 1)] public string OwnerName { get; set; } = "";
    [Required, StringLength(15, MinimumLength = 4)] public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; }
}

public sealed class AddVehicleRequest
{
    [Required, StringLength(15, MinimumLength = 4)] public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; } = VehicleKind.Car;
}

public sealed class ParkingSearchRequest
{
    [StringLength(160)] public string Query { get; set; } = "";
    [StringLength(80)] public string? City { get; set; }
    [Range(-90, 90)] public double? Latitude { get; set; }
    [Range(-180, 180)] public double? Longitude { get; set; }
    public VehicleKind? VehicleKind { get; set; }
}

public sealed class CreateParkingBookingRequest
{
    [Required, StringLength(32)] public string AgencyId { get; set; } = "";
    [Required, StringLength(15, MinimumLength = 4)] public string VehicleNo { get; set; } = "";
    public VehicleKind Kind { get; set; }
}

// ----- Responses -----
public sealed record SessionDto(string Role, string Id, string Name);
public sealed record AuthResponse(string Token, DateTimeOffset ExpiresAt, SessionDto Session);

public sealed record AgencyDto(string Id, string Name, string OwnerName, string Phone, string Description, string City, string Address,
    double? Latitude, double? Longitude, decimal Rating, int ReviewCount, PerKind<int> Slots, PerKind<decimal> Rates,
    int OvertimeLimitHrs, decimal OvertimeCharge);

public sealed class MarkReceivedRequest
{
    [RegularExpression("^(Cash|Digital)$", ErrorMessage = "Payment method must be Cash or Digital.")]
    public string Method { get; set; } = "Cash";
}

public sealed record ParkingKindAvailability(int Total, int Occupied, int Available, decimal HourlyRate);
public sealed record ParkingAgencyDto(string Id, string Name, string Description, string City, string Address,
    double? Latitude, double? Longitude, decimal Rating, int ReviewCount, double? DistanceKm, PerKind<ParkingKindAvailability> Vehicles,
    int OvertimeLimitHrs, decimal OvertimeCharge);
public sealed record ParkingBookingDto(string Id, string AgencyId, string AgencyName, string City,
    string Address, string VehicleNo, VehicleKind Kind, int SlotNo, decimal HourlyRate, DateTimeOffset BookedAt,
    DateTimeOffset ExpiresAt, string Status, DateTimeOffset? EntryAt = null);
public sealed record AgencyBookingDto(string Id, string VehicleNo, VehicleKind Kind, int SlotNo, string OwnerName,
    string Phone, DateTimeOffset BookedAt, DateTimeOffset ExpiresAt, string Status);

public sealed record DriverVehicleDto(string VehicleNo, VehicleKind Kind);
public sealed record BookingProfileStatusDto(bool HasDrivingLicense, bool HasMobile, bool HasVehicle)
{
    public bool IsComplete => HasDrivingLicense && HasMobile && HasVehicle;
}

public sealed record DriverDto(string Id, string Name, string Phone, int Age, List<string> VehicleNos, List<DriverVehicleDto>? Vehicles = null, string DrivingLicenseNo = "");

public sealed record TicketDto(long Id, string AgencyId, string OwnerName, string VehicleNo, VehicleKind Kind, int SlotNo,
    DateTimeOffset EntryAt, DateTimeOffset? ExitAt);

public sealed record BillDto(string Id, string AgencyId, string? AgencyName, long TicketId, string OwnerName, string VehicleNo,
    VehicleKind Kind, DateTimeOffset EntryAt, DateTimeOffset ExitAt, decimal ActualHours, decimal BilledHours, decimal Rate,
    decimal Base, decimal OvertimeHours, decimal Overtime, decimal Total, PayStatus Status,
    DateTimeOffset? PaidAt, string? TxnId);


public sealed record KindOccupancy(int Total, int Occupied);
public sealed record TopVehicleDto(string VehicleNo, int Visits);
public sealed record OverviewDto(PerKind<KindOccupancy> Occupancy, int ActiveVehicles, decimal RevenueTotal, decimal RevenueToday,
    int UnpaidBills, List<TopVehicleDto> TopVehicles);
