using ParkSense.Application.Services;

namespace ParkSense.Infrastructure.Data;

public sealed class UuidGenerator : IUuidGenerator
{
    public string NewId() => Guid.NewGuid().ToString("N");
}
