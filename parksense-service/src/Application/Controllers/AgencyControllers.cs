using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParkSense.Api.Infrastructure;
using ParkSense.Application.Dtos;
using ParkSense.Application.Services;
using ParkSense.Models.Enums;

namespace ParkSense.Api.Controllers;

[ApiController, Authorize(Policy = Policies.Agency), Route("api/agency")]
public sealed class AgencyController(IAgencyService agency) : ControllerBase
{
    [HttpGet("me")]
    public async Task<ActionResult<AgencyDto>> Me(CancellationToken ct) => await agency.GetMeAsync(ct);

    /// <summary>Update pricing / slot configuration (rates, slots, overtime rules).</summary>
    [HttpPut("me")]
    public async Task<ActionResult<AgencyDto>> Update(UpdateAgencyRequest r, CancellationToken ct) => await agency.UpdateAsync(r, ct);

    [HttpGet("overview")]
    public async Task<ActionResult<OverviewDto>> Overview(CancellationToken ct) => await agency.OverviewAsync(ct);

    [HttpGet("bookings")]
    public async Task<ActionResult<List<AgencyBookingDto>>> Bookings(CancellationToken ct) => await agency.BookingsAsync(ct);
}

[ApiController, Authorize(Policy = Policies.Agency), Route("api/agency/vehicles")]
public sealed class VehiclesController(IVehicleService vehicles) : ControllerBase
{
    [HttpGet("active")]
    public async Task<ActionResult<List<TicketDto>>> Active(CancellationToken ct) => await vehicles.ActiveAsync(ct);

    [HttpGet("history")]
    public async Task<ActionResult<List<TicketDto>>> History([FromQuery] int limit = 50, CancellationToken ct = default) =>
        await vehicles.HistoryAsync(limit, ct);

    [HttpPost("entry")]
    public async Task<ActionResult<TicketDto>> Entry(EntryRequest r, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await vehicles.EntryAsync(r, ct));

    /// <summary>Closes the ticket and generates the bill.</summary>
    [HttpPost("{ticketId:long}/exit")]
    public async Task<ActionResult<BillDto>> Exit(long ticketId, CancellationToken ct) => await vehicles.ExitAsync(ticketId, ct);
}

[ApiController, Authorize(Policy = Policies.Agency), Route("api/agency/bills")]
public sealed class BillsController(IBillingService billing) : ControllerBase
{
    /// <summary>Bills ordered by creation date descending with optional pagination (8, 20, or 0 for all).</summary>
    [HttpGet]
    public async Task<ActionResult<List<BillDto>>> List([FromQuery] PayStatus? status, [FromQuery] int page = 1, [FromQuery] int pageSize = 0, CancellationToken ct = default) =>
        await billing.ListAsync(status, page, pageSize, ct);

    /// <summary>Full verified breakdown: timestamps, hours, rate, overtime, total.</summary>
    [HttpGet("{id}")]
    public async Task<ActionResult<BillDto>> Get(string id, CancellationToken ct) => await billing.GetAsync(id, ct);

    [HttpPost("{id}/receive")]
    public async Task<ActionResult<BillDto>> Receive(string id, MarkReceivedRequest r, CancellationToken ct) =>
        await billing.MarkReceivedAsync(id, r.Method, ct);
}
