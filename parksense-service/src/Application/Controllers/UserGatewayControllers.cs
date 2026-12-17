using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ParkSense.Api.Infrastructure;
using ParkSense.Application.Dtos;
using ParkSense.Application.Services;
namespace ParkSense.Api.Controllers;
[ApiController, Authorize(Policy=Policies.Driver), Route("api/user")]
public sealed class UserController(IUserService users):ControllerBase { [HttpGet("me")] public async Task<ActionResult<DriverDto>> Me(CancellationToken ct)=>await users.GetMeAsync(ct); [HttpGet("booking-profile-status")] public async Task<ActionResult<BookingProfileStatusDto>> BookingProfileStatus(CancellationToken ct)=>await users.BookingProfileStatusAsync(ct); [HttpPut("me")] public async Task<ActionResult<DriverDto>> UpdateMe(UpdateUserRequest request,CancellationToken ct)=>await users.UpdateMeAsync(request,ct); [HttpPost("vehicles")] public async Task<ActionResult<DriverDto>> AddVehicle(AddVehicleRequest r,CancellationToken ct)=>await users.AddVehicleAsync(r,ct); [HttpDelete("vehicles/{vehicleNo}")] public async Task<IActionResult> RemoveVehicle(string vehicleNo,CancellationToken ct) { await users.RemoveVehicleAsync(vehicleNo,ct); return NoContent(); } [HttpGet("bills")] public async Task<ActionResult<List<BillDto>>> Bills([FromQuery] int page = 1, [FromQuery] int pageSize = 0, CancellationToken ct = default)=>await users.BillsAsync(page, pageSize, ct); [HttpPost("bills/{billId}/pay")] public async Task<ActionResult<BillDto>> PayBill(string billId, CancellationToken ct)=>await users.PayBillAsync(billId, ct); }
