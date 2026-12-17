namespace ParkSense.Models.Entities;

/// <summary>Shared database fields. IsDeleted is enforced as a global query filter.</summary>
public abstract class BaseEntity<TId>
{
    protected BaseEntity()
    {
        if (typeof(TId) == typeof(string))
            Id = (TId)(object)Guid.NewGuid().ToString("N");
    }

    public TId Id { get; set; } = default!;
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? ModifiedAt { get; set; }
    public string Status { get; set; } = "Active";
    public string? CreatedBy { get; set; }
    public bool IsDeleted { get; set; }
}
