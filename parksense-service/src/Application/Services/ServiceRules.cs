using ParkSense.Models.Enums;
using ParkSense.Infrastructure.Data;
using ParkSense.Models.Entities;

namespace ParkSense.Application.Services;

public class AppException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public static AppException BadRequest(string m) => new(400, m);
    public static AppException Unauthorized(string m) => new(401, m);
    public static AppException Forbidden(string m) => new(403, m);
    public static AppException NotFound(string m) => new(404, m);
    public static AppException Conflict(string m) => new(409, m);
}

public static class Roles
{
    public const string Agency = "agency";
    public const string Driver = "user";
}

public static class Defaults
{
    public const int OvertimeLimitHrs = 8;
    public const decimal OvertimeCharge = 20m;
    public static decimal RateFor(VehicleKind k) => k switch { VehicleKind.Car => 30m, VehicleKind.Bike => 10m, _ => 60m };
}

public static class VehicleNumber
{
    /// <summary>Upper-case, letters/digits only (MH12AB1234).</summary>
    public static string Normalize(string raw)
    {
        var n = new string((raw ?? "").Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
        if (n.Length is < 4 or > 12) throw AppException.BadRequest("Enter a valid vehicle number.");
        return n;
    }
}

public static class AuditExtensions
{
    public static void AddAudit(this AppDbContext db, DateTimeOffset at, string? agencyId, string actorId,
        string actorRole, string action, string? entityType, string? entityId) =>
        db.AuditLogs.Add(new AuditLog
        {
            AgencyId = agencyId, ActorId = actorId, ActorRole = actorRole, Action = action,
            EntityType = entityType, EntityId = entityId, OccurredAt = at
        });
}
