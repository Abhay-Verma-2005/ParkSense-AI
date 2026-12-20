using ParkSense.Application.Services;
using ParkSense.Models.Entities;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Patterns;

public interface IVehicleFactory
{
    Ticket CreateTicket(string agencyId, string ownerName, string vehicleNo, VehicleKind kind, int slotNo, DateTimeOffset entryAt);
    DriverVehicle CreateDriverVehicle(string driverId, string vehicleNo, VehicleKind kind = VehicleKind.Car);
    AgencyVehicleConfig CreateAgencyVehicleConfig(string agencyId, VehicleKind kind, int slots, decimal rate);
}

/// <summary>Factory for creating vehicle-related domain entities consistently.</summary>
public sealed class VehicleFactory(IUuidGenerator uuidGenerator) : IVehicleFactory
{
    public Ticket CreateTicket(string agencyId, string ownerName, string vehicleNo, VehicleKind kind, int slotNo, DateTimeOffset entryAt) => new()
    {
        AgencyId = agencyId,
        OwnerName = ownerName.Trim(),
        VehicleNo = VehicleNumber.Normalize(vehicleNo),
        Kind = kind,
        SlotNo = slotNo,
        EntryAt = entryAt,
    };

    public DriverVehicle CreateDriverVehicle(string driverId, string vehicleNo, VehicleKind kind = VehicleKind.Car) => new()
    {
        Id = uuidGenerator.NewId(),
        DriverId = driverId,
        VehicleNo = VehicleNumber.Normalize(vehicleNo),
        Kind = kind,
    };

    public AgencyVehicleConfig CreateAgencyVehicleConfig(string agencyId, VehicleKind kind, int slots, decimal rate) => new()
    {
        Id = uuidGenerator.NewId(),
        AgencyId = agencyId,
        Kind = kind,
        Slots = slots,
        Rate = rate,
    };
}
