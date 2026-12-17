using System.Security.Claims;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using ParkSense.Application.Services;

namespace ParkSense.Api.Infrastructure;

public static class Policies
{
    public const string Agency = "AgencyOnly";
    public const string Driver = "DriverOnly";
}

/// <summary>Reads the caller from the validated JWT. Never from request bodies or headers.</summary>
public sealed class CurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    private ClaimsPrincipal? Principal => accessor.HttpContext?.User;
    public string? Id => Principal?.FindFirst("sub")?.Value;
    public string? Role => Principal?.FindFirst("role")?.Value;
    public bool IsAgency => Role == Roles.Agency && Id is not null;
    public bool IsDriver => Role == Roles.Driver && Id is not null;
    public string RequireAgencyId() => IsAgency ? Id! : throw AppException.Forbidden("Agency login required.");
    public string RequireDriverId() => IsDriver ? Id! : throw AppException.Forbidden("User login required.");
}

public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        var (status, title) = ex switch
        {
            AppException a => (a.StatusCode, a.Message),
            DbUpdateConcurrencyException => (409, "Record modified concurrently. Retry."),
            DbUpdateException { InnerException: PostgresException pg } => (500, $"DB {pg.SqlState}: {pg.MessageText}"),
            PostgresException pg => (500, $"DB {pg.SqlState}: {pg.MessageText}"),
            _ => (500, $"{ex.GetType().Name}: {ex.Message}")
        };
        if (status >= 500) log.LogError(ex, "Unhandled exception on {Path}", ctx.Request.Path);

        ctx.Response.StatusCode = status;
        await ctx.Response.WriteAsJsonAsync(new ProblemDetails { Status = status, Title = title }, options: null,
            contentType: "application/problem+json", cancellationToken: ct);
        return true;
    }
}
