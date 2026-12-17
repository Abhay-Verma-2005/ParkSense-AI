using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using ParkSense.Application.Services;
using ParkSense.Application.Dtos;
using ParkSense.Infrastructure.Configuration;

namespace ParkSense.Infrastructure.Auth;

public sealed class JwtTokenService(IOptions<JwtSettings> options, TimeProvider time) : ITokenService
{
    public AuthResponse Create(string id, string role, string name)
    {
        var o = options.Value;
        var now = time.GetUtcNow();
        var expires = now.AddMinutes(o.ExpiryMinutes);
        var claims = new[]
        {
            new Claim("sub", id), new Claim("name", name), new Claim("role", role),
            new Claim("jti", Guid.NewGuid().ToString("N"))
        };
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.Key)), SecurityAlgorithms.HmacSha256);
        var jwt = new JwtSecurityToken(o.Issuer, o.Audience, claims, now.UtcDateTime, expires.UtcDateTime, creds);
        return new AuthResponse(new JwtSecurityTokenHandler().WriteToken(jwt), expires, new SessionDto(role, id, name));
    }
}
