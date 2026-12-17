using Microsoft.EntityFrameworkCore;
using ParkSense.Infrastructure.Data;
using ParkSense.Application.Dtos;
using ParkSense.Models.Entities;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Services;

public interface IUserService
{
    Task<DriverDto> GetMeAsync(CancellationToken ct);
    Task<BookingProfileStatusDto> BookingProfileStatusAsync(CancellationToken ct);
    Task<DriverDto> UpdateMeAsync(UpdateUserRequest request, CancellationToken ct);
    Task<DriverDto> AddVehicleAsync(AddVehicleRequest r, CancellationToken ct);
    Task RemoveVehicleAsync(string vehicleNo, CancellationToken ct);
    Task<List<BillDto>> BillsAsync(int page = 1, int pageSize = 0, CancellationToken ct = default);
    Task<BillDto> PayBillAsync(string billId, CancellationToken ct);
}

public sealed class UserService(AppDbContext db, ICurrentUser user, TimeProvider time, IPasswordHasher hasher, IUuidGenerator uuidGenerator) : IUserService
{
    public async Task<DriverDto> GetMeAsync(CancellationToken ct)
    {
        var id = user.RequireDriverId();
        var d = await db.Drivers.AsNoTracking().Include(x => x.Vehicles).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw AppException.NotFound("User not found.");
        return new DriverDto(
            d.Id,
            d.Name,
            d.Phone,
            d.Age,
            d.Vehicles.Select(v => v.VehicleNo).OrderBy(v => v).ToList(),
            d.Vehicles.OrderBy(v => v.VehicleNo).Select(v => new DriverVehicleDto(v.VehicleNo, v.Kind)).ToList(),
            d.DrivingLicenseNo);
    }

    public async Task<BookingProfileStatusDto> BookingProfileStatusAsync(CancellationToken ct)
    {
        var id = user.RequireDriverId();
        var status = await db.Drivers.AsNoTracking().Where(d => d.Id == id)
            .Select(d => new BookingProfileStatusDto(
                d.DrivingLicenseNo != null && d.DrivingLicenseNo.Trim() != "",
                d.Phone != null && d.Phone.Trim() != "",
                d.Vehicles.Any(v => v.VehicleNo.Trim() != "")))
            .FirstOrDefaultAsync(ct);
        return status ?? throw AppException.NotFound("User not found.");
    }

    public async Task<DriverDto> AddVehicleAsync(AddVehicleRequest r, CancellationToken ct)
    {
        var id = user.RequireDriverId();
        var no = VehicleNumber.Normalize(r.VehicleNo);
        if (await db.DriverVehicles.AnyAsync(v => v.VehicleNo == no, ct)) throw AppException.Conflict("This vehicle is already registered.");

        db.DriverVehicles.Add(new DriverVehicle { Id = uuidGenerator.NewId(), VehicleNo = no, Kind = r.Kind, DriverId = id });
        db.AddAudit(time.GetUtcNow(), null, id, Roles.Driver, "vehicle.registered", "vehicle", no);
        try { await db.SaveChangesAsync(ct); }
        catch (Exception e) when (db.IsUniqueViolation(e)) { throw AppException.Conflict("This vehicle is already registered."); }
        return await GetMeAsync(ct);
    }

    public async Task RemoveVehicleAsync(string vehicleNo, CancellationToken ct)
    {
        var id = user.RequireDriverId();
        var no = VehicleNumber.Normalize(vehicleNo);
        var vehicle = await db.DriverVehicles.FirstOrDefaultAsync(v => v.DriverId == id && v.VehicleNo == no, ct)
            ?? throw AppException.NotFound("Vehicle not found.");
        if (await db.Tickets.AnyAsync(t => t.VehicleNo == no && t.ExitAt == null, ct))
            throw AppException.Conflict("A vehicle with an active parking session cannot be removed.");
        db.DriverVehicles.Remove(vehicle);
        await db.SaveChangesAsync(ct);
    }

    public async Task<DriverDto> UpdateMeAsync(UpdateUserRequest request, CancellationToken ct)
    {
        var id = user.RequireDriverId();
        var driver = await db.Drivers.FirstOrDefaultAsync(d => d.Id == id, ct)
            ?? throw AppException.NotFound("User not found.");
        driver.Name = request.Name.Trim();
        driver.Phone = request.Phone.Trim();
        driver.Age = request.Age;
        if (request.DrivingLicenseNo is not null) driver.DrivingLicenseNo = request.DrivingLicenseNo.Trim().ToUpperInvariant();
        if (!string.IsNullOrWhiteSpace(request.Password)) driver.PasswordHash = hasher.Hash(request.Password);
        await db.SaveChangesAsync(ct);
        return await GetMeAsync(ct);
    }

    public async Task<List<BillDto>> BillsAsync(int page = 1, int pageSize = 0, CancellationToken ct = default)
    {
        var id = user.RequireDriverId();
        var vehicleNos = await db.DriverVehicles.Where(v => v.DriverId == id).Select(v => v.VehicleNo).ToListAsync(ct);
        var ordered = from b in db.Bills.AsNoTracking()
                      where vehicleNos.Contains(b.VehicleNo)
                      join a in db.Agencies.AsNoTracking() on b.AgencyId equals a.Id
                      orderby b.CreatedAt descending
                      select new { Bill = b, AgencyName = a.Name };
        var paged = pageSize > 0 ? ordered.Skip(Math.Max(0, page - 1) * pageSize).Take(pageSize) : ordered.Take(500);
        var rows = await paged.ToListAsync(ct);
        return rows.Select(x => x.Bill.ToDto(x.AgencyName)).ToList();
    }

    public async Task<BillDto> PayBillAsync(string billId, CancellationToken ct)
    {
        var id = user.RequireDriverId();
        var vehicleNos = await db.DriverVehicles.Where(v => v.DriverId == id).Select(v => v.VehicleNo).ToListAsync(ct);
        var bill = await db.Bills.FirstOrDefaultAsync(b => b.Id == billId && vehicleNos.Contains(b.VehicleNo), ct)
                   ?? throw AppException.NotFound("Bill not found.");
        if (bill.PaymentStatus == PayStatus.Completed)
            throw AppException.Conflict("This bill is already paid.");

        var now = time.GetUtcNow();
        bill.PaymentStatus = PayStatus.Completed;
        bill.PaidAt = now;
        bill.TxnId = $"DIG-{Guid.NewGuid():N}"[..16].ToUpperInvariant();
        db.AddAudit(now, bill.AgencyId, id, Roles.Driver, "bill.paid", "bill", bill.Id);
        await db.SaveChangesAsync(ct);
        var agencyName = await db.Agencies.AsNoTracking().Where(a => a.Id == bill.AgencyId).Select(a => a.Name).FirstOrDefaultAsync(ct);
        return bill.ToDto(agencyName);
    }

}
