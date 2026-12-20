using ParkSense.Models.Enums;

namespace ParkSense.Application.Patterns;

/// <summary>Thread-safe Singleton providing default agency rates and overtime rules.</summary>
public sealed class AgencyDefaultsSingleton
{
    private static readonly Lazy<AgencyDefaultsSingleton> _instance = new(() => new AgencyDefaultsSingleton());

    public static AgencyDefaultsSingleton Instance => _instance.Value;

    public int OvertimeLimitHrs { get; } = 8;
    public decimal OvertimeCharge { get; } = 20m;

    private AgencyDefaultsSingleton() { }

    public decimal RateFor(VehicleKind kind) => kind switch
    {
        VehicleKind.Car => 30m,
        VehicleKind.Bike => 10m,
        _ => 60m,
    };
}
