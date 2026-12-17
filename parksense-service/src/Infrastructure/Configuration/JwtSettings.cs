namespace ParkSense.Infrastructure.Configuration;

public sealed class JwtSettings
{
    public string Issuer { get; set; } = "parksense-api";
    public string Audience { get; set; } = "parksense-client";
    public string Key { get; set; } = "";
    public int ExpiryMinutes { get; set; } = 60;
}

