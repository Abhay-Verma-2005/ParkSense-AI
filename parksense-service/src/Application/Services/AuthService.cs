using Microsoft.EntityFrameworkCore;
using ParkSense.Infrastructure.Data;
using ParkSense.Application.Dtos;
using ParkSense.Application.Patterns;
using ParkSense.Models.Entities;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Services;

public interface IAuthService
{
    Task<AuthResponse> SignupAgencyAsync(AgencySignupRequest r, CancellationToken ct);
    Task<AuthResponse> LoginAgencyAsync(LoginRequest r, CancellationToken ct);
    Task<AuthResponse> SignupUserAsync(UserSignupRequest r, CancellationToken ct);
    Task<AuthResponse> LoginUserAsync(LoginRequest r, CancellationToken ct);
}

public sealed class AuthService(AppDbContext db, IPasswordHasher hasher, ITokenService tokens, TimeProvider time, IVehicleFactory vehicleFactory, AgencyDefaultsSingleton defaults) : IAuthService
{
    public async Task<AuthResponse> SignupAgencyAsync(AgencySignupRequest r, CancellationToken ct)
    {
        var id = string.IsNullOrWhiteSpace(r.Id) ? $"agency-{Guid.NewGuid():N}"[..23] : r.Id.Trim().ToLowerInvariant();
        if (await db.Agencies.IgnoreQueryFilters().AnyAsync(a => a.Id == id, ct))
            throw AppException.Conflict("Agency ID is already taken.");

        var now = time.GetUtcNow();
        var slots = new Dictionary<VehicleKind, int> { [VehicleKind.Car] = r.Car, [VehicleKind.Bike] = r.Bike, [VehicleKind.Heavy] = r.Heavy };
        var agency = new Agency
        {
            Id = id, Name = r.Name.Trim(), OwnerName = r.OwnerName.Trim(), Phone = r.Phone.Trim(), City = r.City.Trim(), Address = r.Address.Trim(),
            Latitude = r.Latitude, Longitude = r.Longitude, PasswordHash = hasher.Hash(r.Password), CreatedAt = now,
            OvertimeLimitHrs = defaults.OvertimeLimitHrs, OvertimeCharge = defaults.OvertimeCharge,
            VehicleConfigs = slots.Select(kv => vehicleFactory.CreateAgencyVehicleConfig(id, kv.Key, kv.Value, defaults.RateFor(kv.Key))).ToList()
        };
        db.Agencies.Add(agency);
        db.AddAudit(now, id, id, Roles.Agency, "agency.registered", "agency", id);
        try { await db.SaveChangesAsync(ct); }
        catch (Exception e) when (db.IsUniqueViolation(e)) { throw AppException.Conflict("Agency ID is already taken."); }
        return tokens.Create(id, Roles.Agency, agency.Name);
    }

    public async Task<AuthResponse> LoginAgencyAsync(LoginRequest r, CancellationToken ct)
    {
        var id = r.Id.Trim().ToLowerInvariant();
        var a = await db.Agencies.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id || x.Phone == id, ct);
        // Verify always runs (even for unknown IDs) so response time doesn't reveal which IDs exist.
        if (!hasher.Verify(r.Password, a?.PasswordHash) || a is null)
            throw AppException.Unauthorized("Agency ID or password is wrong.");
        return tokens.Create(a.Id, Roles.Agency, a.Name);
    }

    public async Task<AuthResponse> SignupUserAsync(UserSignupRequest r, CancellationToken ct)
    {
        var id = r.Id.Trim().ToLowerInvariant();
        var vehicleNo = string.IsNullOrWhiteSpace(r.VehicleNo) ? null : VehicleNumber.Normalize(r.VehicleNo);

        if (await db.Drivers.AnyAsync(d => d.Id == id, ct)) throw AppException.Conflict("Username is already taken.");
        if (vehicleNo is not null && await db.DriverVehicles.AnyAsync(v => v.VehicleNo == vehicleNo, ct)) throw AppException.Conflict("This vehicle is already registered.");

        var now = time.GetUtcNow();
        var driver = new Driver
        {
            Id = id, Name = r.Name.Trim(), Phone = r.Phone.Trim(), Age = r.Age,
            DrivingLicenseNo = r.DrivingLicenseNo.Trim().ToUpperInvariant(), CreatedAt = now,
            PasswordHash = hasher.Hash(r.Password)
        };
        if (vehicleNo is not null) driver.Vehicles.Add(vehicleFactory.CreateDriverVehicle(id, vehicleNo));
        db.Drivers.Add(driver);
        db.AddAudit(now, null, id, Roles.Driver, "user.registered", "driver", id);
        try { await db.SaveChangesAsync(ct); }
        catch (Exception e) when (db.IsUniqueViolation(e)) { throw AppException.Conflict("Username or vehicle is already registered."); }
        return tokens.Create(id, Roles.Driver, driver.Name);
    }

    public async Task<AuthResponse> LoginUserAsync(LoginRequest r, CancellationToken ct)
    {
        var id = r.Id.Trim().ToLowerInvariant();
        // Login only needs the credentials. Keep profile-only fields such as the
        // driving license out of this query so login remains independent of them.
        var account = await db.Drivers.AsNoTracking()
            .Where(x => x.Id == id)
            .Select(x => new { x.Id, x.Name, x.PasswordHash })
            .FirstOrDefaultAsync(ct);
        if (!hasher.Verify(r.Password, account?.PasswordHash) || account is null)
            throw AppException.Unauthorized("Username or password is wrong.");
        return tokens.Create(account.Id, Roles.Driver, account.Name);
    }
}
