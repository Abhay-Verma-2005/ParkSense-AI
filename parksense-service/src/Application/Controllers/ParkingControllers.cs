using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParkSense.Api.Infrastructure;
using ParkSense.Application.Dtos;
using ParkSense.Application.Services;

namespace ParkSense.Api.Controllers;

/// <summary>
/// Stable client contract for location-aware parking search. The current implementation is geographic/keyword;
/// this service can be replaced by the Python RAG adapter without changing the client route or response model.
/// </summary>
[ApiController, AllowAnonymous, Route("api/search/parking")]
public sealed class ParkingSearchController(IParkingService parking) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<List<ParkingAgencyDto>>> Search(ParkingSearchRequest request, CancellationToken ct) =>
        await parking.SearchAsync(request, ct);

    [HttpGet("{agencyId}")]
    public async Task<ActionResult<ParkingAgencyDto>> Details(string agencyId, [FromQuery] double? latitude,
        [FromQuery] double? longitude, CancellationToken ct) => await parking.DetailsAsync(agencyId, latitude, longitude, ct);
}

[ApiController, Authorize(Policy = Policies.Driver), Route("api/user/bookings")]
public sealed class ParkingBookingsController(IParkingService parking) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<List<ParkingBookingDto>>> Mine([FromQuery] int page = 1, [FromQuery] int pageSize = 0, CancellationToken ct = default) =>
        await parking.MyBookingsAsync(page, pageSize, ct);

    [HttpPost]
    public async Task<ActionResult<ParkingBookingDto>> Book(CreateParkingBookingRequest request, CancellationToken ct)
    {
        var booking = await parking.BookAsync(request, ct);
        return StatusCode(StatusCodes.Status201Created, booking);
    }

    [HttpDelete("{bookingId}")]
    public async Task<IActionResult> Cancel(string bookingId, CancellationToken ct)
    {
        await parking.CancelAsync(bookingId, ct);
        return NoContent();
    }
}
