namespace ParkSense.Application.Services;

public sealed record BillBreakdown(
    decimal ActualHours, decimal BilledHours, decimal Rate,
    decimal BaseAmount, decimal OvertimeHours, decimal OvertimeAmount, decimal Total);

/// <summary>
/// Pure billing rules (no I/O): 1 hour minimum; hours beyond the overtime limit add a per-hour surcharge.
/// This is the "verified" side of billing that the AI layer may explain but never compute.
/// </summary>
public static class BillingCalculator
{
    public static decimal Round2(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);

    public static decimal HoursBetween(DateTimeOffset entry, DateTimeOffset exit) =>
        Round2((decimal)(exit - entry).TotalHours);

    public static BillBreakdown Calculate(decimal actualHours, decimal rate, int overtimeLimitHrs, decimal overtimeCharge)
    {
        var billed = actualHours < 1 ? 1m : actualHours;
        var baseAmount = billed * rate;
        decimal otHours = 0, otAmount = 0;
        if (overtimeLimitHrs > 0 && billed > overtimeLimitHrs)
        {
            otHours = billed - overtimeLimitHrs;
            otAmount = otHours * overtimeCharge;
        }
        return new BillBreakdown(actualHours, billed, rate, Round2(baseAmount), Round2(otHours), Round2(otAmount), Round2(baseAmount + otAmount));
    }
}
