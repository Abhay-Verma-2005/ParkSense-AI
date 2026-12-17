using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ParkSense.Application.Dtos;
using ParkSense.Application.Services;

namespace ParkSense.Api.Controllers;

[ApiController, AllowAnonymous, EnableRateLimiting("auth"), Route("api/auth")]
public sealed class AuthController(IAuthService auth) : ControllerBase
{
    [HttpPost("agency/signup")]
    public async Task<ActionResult<AuthResponse>> AgencySignup(AgencySignupRequest r, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await auth.SignupAgencyAsync(r, ct));

    [HttpPost("agency/login")]
    public async Task<ActionResult<AuthResponse>> AgencyLogin(LoginRequest r, CancellationToken ct) =>
        await auth.LoginAgencyAsync(r, ct);

    [HttpPost("user/signup")]
    public async Task<ActionResult<AuthResponse>> UserSignup(UserSignupRequest r, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await auth.SignupUserAsync(r, ct));

    [HttpPost("user/login")]
    public async Task<ActionResult<AuthResponse>> UserLogin(LoginRequest r, CancellationToken ct) =>
        await auth.LoginUserAsync(r, ct);
}
