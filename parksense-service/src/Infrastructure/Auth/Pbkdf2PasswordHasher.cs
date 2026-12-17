using System.Security.Cryptography;
using ParkSense.Application.Services;

namespace ParkSense.Infrastructure.Auth;

/// <summary>PBKDF2-HMAC-SHA512, 210k iterations (OWASP), per-secret random salt. Format: v1.iter.salt.hash</summary>
public sealed class Pbkdf2PasswordHasher : IPasswordHasher
{
    private const int Iterations = 210_000, SaltSize = 16, KeySize = 32;

    public string Hash(string secret)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var key = Rfc2898DeriveBytes.Pbkdf2(secret, salt, Iterations, HashAlgorithmName.SHA512, KeySize);
        return $"v1.{Iterations}.{Convert.ToBase64String(salt)}.{Convert.ToBase64String(key)}";
    }

    public bool Verify(string secret, string? stored)
    {
        var parts = stored?.Split('.');
        if (parts is not { Length: 4 } || parts[0] != "v1" || !int.TryParse(parts[1], out var iter) || iter is < 1 or > 5_000_000)
        {
            // Unknown user / malformed hash: burn the same CPU so timing doesn't leak existence.
            _ = Rfc2898DeriveBytes.Pbkdf2(secret, new byte[SaltSize], Iterations, HashAlgorithmName.SHA512, KeySize);
            return false;
        }
        try
        {
            var salt = Convert.FromBase64String(parts[2]);
            var expected = Convert.FromBase64String(parts[3]);
            if (expected.Length == 0) return false;
            var actual = Rfc2898DeriveBytes.Pbkdf2(secret, salt, iter, HashAlgorithmName.SHA512, expected.Length);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (FormatException) { return false; }
    }
}
