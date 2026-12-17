using System.Text.Json;
using System.Text.Json.Serialization;

namespace ParkSense.Models.Enums;

/// <summary>Serialises enums as lower/upper-case strings so the Angular client sees 'car' / 'PENDING' / 'UPI'.</summary>
public abstract class CasedEnumConverter<T> : JsonConverter<T> where T : struct, Enum
{
    private readonly bool _upper;
    protected CasedEnumConverter(bool upper) => _upper = upper;

    public override T Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType != JsonTokenType.String)
            throw new JsonException($"{typeof(T).Name} must be a string.");
        var s = reader.GetString();
        if (Enum.TryParse<T>(s, true, out var v) && Enum.IsDefined(v)) return v;
        throw new JsonException($"Invalid {typeof(T).Name}: '{s}'.");
    }

    public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options) =>
        writer.WriteStringValue(_upper ? value.ToString().ToUpperInvariant() : value.ToString().ToLowerInvariant());
}

public sealed class LowerEnumConverter<T> : CasedEnumConverter<T> where T : struct, Enum
{
    public LowerEnumConverter() : base(false) { }
}

public sealed class UpperEnumConverter<T> : CasedEnumConverter<T> where T : struct, Enum
{
    public UpperEnumConverter() : base(true) { }
}

[JsonConverter(typeof(LowerEnumConverter<VehicleKind>))]
public enum VehicleKind { Car, Bike, Heavy }

[JsonConverter(typeof(UpperEnumConverter<PayStatus>))]
public enum PayStatus { Pending, Completed, Rejected }

