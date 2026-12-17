using ParkSense.Application.Dtos;

namespace ParkSense.Application.Services;

public interface IUuidGenerator
{
    string NewId();
}

/// <summary>Identity of the caller, taken from the verified JWT only.</summary>
public interface ICurrentUser
{
    string? Id { get; }
    string? Role { get; }
    bool IsAgency { get; }
    bool IsDriver { get; }
    string RequireAgencyId();
    string RequireDriverId();
}

public interface IPasswordHasher
{
    string Hash(string secret);
    bool Verify(string secret, string? stored);
}

public interface ITokenService
{
    AuthResponse Create(string id, string role, string name);
}
