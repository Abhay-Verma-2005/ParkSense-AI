using Microsoft.EntityFrameworkCore;
using ParkSense.Infrastructure.Data;
using ParkSense.Application.Dtos;
using ParkSense.Models.Enums;

namespace ParkSense.Application.Services;

public interface IBillingService
{
    Task<List<BillDto>> ListAsync(PayStatus? status, int page = 1, int pageSize = 0, CancellationToken ct = default);
    Task<BillDto> GetAsync(string billId, CancellationToken ct);
    Task<BillDto> MarkReceivedAsync(string billId, string method, CancellationToken ct);
}

public sealed class BillingService(AppDbContext db, ICurrentUser user, TimeProvider time) : IBillingService
{
    public async Task<List<BillDto>> ListAsync(PayStatus? status, int page = 1, int pageSize = 0, CancellationToken ct = default)
    {
        var agencyId = user.RequireAgencyId();
        var q = db.Bills.AsNoTracking().Where(b => b.AgencyId == agencyId);
        if (status is { } s) q = q.Where(b => b.PaymentStatus == s);
        var ordered = q.OrderByDescending(b => b.CreatedAt);
        var paged = pageSize > 0 ? ordered.Skip(Math.Max(0, page - 1) * pageSize).Take(pageSize) : ordered.Take(500);
        var bills = await paged.ToListAsync(ct);
        return bills.Select(b => b.ToDto()).ToList();
    }

    public async Task<BillDto> GetAsync(string billId, CancellationToken ct)
    {
        var agencyId = user.RequireAgencyId();
        var bill = await db.Bills.AsNoTracking().FirstOrDefaultAsync(b => b.Id == billId && b.AgencyId == agencyId, ct)
                   ?? throw AppException.NotFound("Bill not found.");
        return bill.ToDto();
    }

    public async Task<BillDto> MarkReceivedAsync(string billId, string method, CancellationToken ct)
    {
        var agencyId = user.RequireAgencyId();
        var bill = await db.Bills.FirstOrDefaultAsync(b => b.Id == billId && b.AgencyId == agencyId, ct)
                   ?? throw AppException.NotFound("Bill not found.");
        if (bill.PaymentStatus == PayStatus.Completed)
            throw AppException.Conflict("This bill is already marked as paid.");

        var now = time.GetUtcNow();
        var prefix = method.Equals("Digital", StringComparison.OrdinalIgnoreCase) ? "DIG" : "CASH";
        bill.PaymentStatus = PayStatus.Completed;
        bill.PaidAt = now;
        bill.TxnId = $"{prefix}-{Guid.NewGuid():N}"[..16].ToUpperInvariant();
        db.AddAudit(now, agencyId, agencyId, Roles.Agency, "bill.received", "bill", bill.Id);
        await db.SaveChangesAsync(ct);
        return bill.ToDto();
    }

}
