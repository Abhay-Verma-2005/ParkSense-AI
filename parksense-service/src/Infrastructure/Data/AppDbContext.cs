using Microsoft.EntityFrameworkCore;
using Npgsql;
using ParkSense.Application.Services;
using ParkSense.Models.Entities;
using ParkSense.Models.Enums;

namespace ParkSense.Infrastructure.Data;

/// <summary>
/// EF Core migrations own the database schema.
/// Tenant isolation: when the caller is an agency, EVERY agency-owned entity is filtered to that agency at the query level.
/// </summary>
public sealed class AppDbContext(DbContextOptions<AppDbContext> options, ICurrentUser currentUser, IUuidGenerator uuidGenerator)
    : DbContext(options)
{
    public DbSet<Agency> Agencies => Set<Agency>();
    public DbSet<AgencyVehicleConfig> VehicleConfigs => Set<AgencyVehicleConfig>();
    public DbSet<Driver> Drivers => Set<Driver>();
    public DbSet<DriverVehicle> DriverVehicles => Set<DriverVehicle>();
    public DbSet<Ticket> Tickets => Set<Ticket>();
    public DbSet<Bill> Bills => Set<Bill>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<ParkingBooking> ParkingBookings => Set<ParkingBooking>();

    // Evaluated per query on the context instance (EF parameterises it).
    private string? TenantId => currentUser.IsAgency ? currentUser.Id : null;

    public void ClearChanges() => ChangeTracker.Clear();

    public bool IsUniqueViolation(Exception ex) =>
        ex is DbUpdateException { InnerException: PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } };

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        ApplyEntityChanges();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        ApplyEntityChanges();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void ApplyEntityChanges()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var entry in ChangeTracker.Entries<BaseEntity<string>>())
        {
            if (entry.State == EntityState.Deleted)
            {
                entry.State = EntityState.Modified;
                entry.Entity.IsDeleted = true;
                entry.Entity.Status = "Deleted";
            }
            if (entry.State == EntityState.Added)
            {
                if (string.IsNullOrWhiteSpace(entry.Entity.Id)) entry.Entity.Id = uuidGenerator.NewId();
                if (entry.Entity.CreatedAt == default) entry.Entity.CreatedAt = now;
                entry.Entity.CreatedBy ??= currentUser.Id;
            }
            else if (entry.State == EntityState.Modified) entry.Entity.ModifiedAt = now;
        }
        foreach (var entry in ChangeTracker.Entries<BaseEntity<long>>())
        {
            if (entry.State == EntityState.Deleted)
            {
                entry.State = EntityState.Modified;
                entry.Entity.IsDeleted = true;
                entry.Entity.Status = "Deleted";
            }
            if (entry.State == EntityState.Added)
            {
                if (entry.Entity.CreatedAt == default) entry.Entity.CreatedAt = now;
                entry.Entity.CreatedBy ??= currentUser.Id;
            }
            else if (entry.State == EntityState.Modified) entry.Entity.ModifiedAt = now;
        }
    }

    protected override void OnModelCreating(ModelBuilder m)
    {
        m.Entity<Agency>(e =>
        {
            e.ToTable("agencies", t =>
            {
                t.HasCheckConstraint("ck_agencies_overtime_limit_hrs", "overtime_limit_hrs >= 0");
                t.HasCheckConstraint("ck_agencies_overtime_charge", "overtime_charge >= 0");
                t.HasCheckConstraint("ck_agencies_rating", "rating BETWEEN 0 AND 5");
                t.HasCheckConstraint("ck_agencies_review_count", "review_count >= 0");
                t.HasCheckConstraint("ck_agencies_latitude", "latitude IS NULL OR latitude BETWEEN -90 AND 90");
                t.HasCheckConstraint("ck_agencies_longitude", "longitude IS NULL OR longitude BETWEEN -180 AND 180");
            });
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.HasQueryFilter(x => !x.IsDeleted && (TenantId == null || x.Id == TenantId));
            e.Property(x => x.Description).HasDefaultValue("");
            e.Property(x => x.OwnerName).HasDefaultValue("");
            e.Property(x => x.Phone).HasDefaultValue("");
            e.Property(x => x.City).HasDefaultValue("");
            e.Property(x => x.Address).HasDefaultValue("");
            e.Property(x => x.Rating).HasPrecision(2, 1).HasDefaultValue(0m);
            e.Property(x => x.ReviewCount).HasDefaultValue(0);
            e.Property(x => x.OvertimeLimitHrs).HasDefaultValue(8);
            e.Property(x => x.OvertimeCharge).HasPrecision(12, 2);
            e.Property(x => x.OvertimeCharge).HasDefaultValue(20m);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            e.HasIndex(x => x.City).HasDatabaseName("ix_agencies_city");
            e.HasMany(x => x.VehicleConfigs).WithOne().HasForeignKey(x => x.AgencyId).OnDelete(DeleteBehavior.Cascade);
        });

        m.Entity<ParkingBooking>(e =>
        {
            e.ToTable("parking_bookings", t =>
            {
                t.HasCheckConstraint("ck_parking_bookings_kind", "kind IN ('Car','Bike','Heavy')");
                t.HasCheckConstraint("ck_parking_bookings_slot_no", "slot_no > 0");
                t.HasCheckConstraint("ck_parking_bookings_status", "status IN ('Confirmed','Cancelled','Expired','Arrived')");
            });
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.Property(x => x.BookingStatus).HasColumnName("status").HasDefaultValue("Confirmed");
            e.Property(x => x.Kind).HasConversion<string>();
            e.HasOne<Agency>().WithMany().HasForeignKey(x => x.AgencyId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Driver>().WithMany().HasForeignKey(x => x.DriverId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.AgencyId, x.Kind, x.SlotNo }).IsUnique().HasDatabaseName("ux_parking_bookings_active_slot")
                .HasFilter("status = 'Confirmed'");
            e.HasIndex(x => x.VehicleNo).IsUnique().HasDatabaseName("ux_parking_bookings_active_vehicle").HasFilter("status = 'Confirmed'");
            e.HasIndex(x => new { x.DriverId, x.BookedAt }).IsDescending(false, true).HasDatabaseName("ix_parking_bookings_driver");
            e.HasQueryFilter(x => !x.IsDeleted && (TenantId == null || x.AgencyId == TenantId));
        });

        m.Entity<AgencyVehicleConfig>(e =>
        {
            e.ToTable("agency_vehicle_configs", t =>
            {
                t.HasCheckConstraint("ck_agency_vehicle_configs_kind", "kind IN ('Car','Bike','Heavy')");
                t.HasCheckConstraint("ck_agency_vehicle_configs_slots", "slots >= 0");
                t.HasCheckConstraint("ck_agency_vehicle_configs_rate", "rate >= 0");
            });
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.HasIndex(x => new { x.AgencyId, x.Kind }).IsUnique();
            e.Property(x => x.Kind).HasConversion<string>();
            e.Property(x => x.Rate).HasPrecision(12, 2);
            e.HasQueryFilter(x => !x.IsDeleted && (TenantId == null || x.AgencyId == TenantId));
        });

        m.Entity<Driver>(e =>
        {
            e.ToTable("drivers");
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.HasQueryFilter(x => !x.IsDeleted);
            e.Property(x => x.Age).HasDefaultValue(18);
            e.Property(x => x.Gender).HasDefaultValue("NA");
            e.Property(x => x.DrivingLicenseNo).HasDefaultValue("");
            e.HasMany(x => x.Vehicles).WithOne().HasForeignKey(x => x.DriverId).OnDelete(DeleteBehavior.Cascade);
        });

        m.Entity<DriverVehicle>(e =>
        {
            e.ToTable("driver_vehicles");
            e.HasKey(x => x.Id);
            e.Property(x => x.Kind).HasConversion<string>().HasDefaultValue(VehicleKind.Car);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.HasIndex(x => x.VehicleNo).IsUnique().HasFilter("is_deleted = false");
            e.HasQueryFilter(x => !x.IsDeleted);
            e.HasIndex(x => x.DriverId).HasDatabaseName("ix_driver_vehicles_driver");
        });

        m.Entity<Ticket>(e =>
        {
            e.ToTable("tickets", t =>
            {
                t.HasCheckConstraint("ck_tickets_kind", "kind IN ('Car','Bike','Heavy')");
                t.HasCheckConstraint("ck_tickets_slot_no", "slot_no > 0");
                t.HasCheckConstraint("ck_tickets_exit_after_entry", "exit_at IS NULL OR exit_at >= entry_at");
            });
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.Property(x => x.Id).ValueGeneratedOnAdd();
            e.Property(x => x.Kind).HasConversion<string>();
            e.HasIndex(x => new { x.AgencyId, x.Kind, x.SlotNo }).IsUnique().HasDatabaseName("ux_tickets_active_slot").HasFilter("exit_at IS NULL");
            e.HasIndex(x => new { x.AgencyId, x.VehicleNo }).IsUnique().HasDatabaseName("ux_tickets_active_vehicle").HasFilter("exit_at IS NULL");
            e.HasIndex(x => new { x.AgencyId, x.EntryAt }).IsDescending(false, true).HasDatabaseName("ix_tickets_agency_entry");
            e.HasQueryFilter(x => !x.IsDeleted && (TenantId == null || x.AgencyId == TenantId));
        });

        m.Entity<Bill>(e =>
        {
            e.ToTable("bills", t =>
            {
                t.HasCheckConstraint("ck_bills_kind", "kind IN ('Car','Bike','Heavy')");
                t.HasCheckConstraint("ck_bills_status", "status IN ('Pending','Completed','Rejected')");
                t.HasCheckConstraint("ck_bills_paid_status", "(status = 'Completed') = (paid_at IS NOT NULL)");
            });
            e.HasKey(x => x.Id);
            e.Property(x => x.Kind).HasConversion<string>();
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.Property(x => x.PaymentStatus).HasConversion<string>().HasColumnName("status");
            e.Property(x => x.PaymentStatus).HasDefaultValue(PayStatus.Pending);
            e.Property(x => x.OvertimeHours).HasDefaultValue(0m);
            e.Property(x => x.OvertimeAmount).HasDefaultValue(0m);
            e.Property(x => x.CreatedAt).HasDefaultValueSql("now()");
            foreach (var p in new[] { nameof(Bill.ActualHours), nameof(Bill.BilledHours), nameof(Bill.OvertimeHours) })
                e.Property(p).HasPrecision(10, 2);
            foreach (var p in new[] { nameof(Bill.Rate), nameof(Bill.BaseAmount), nameof(Bill.OvertimeAmount), nameof(Bill.TotalAmount) })
                e.Property(p).HasPrecision(12, 2);
            // Optimistic concurrency via Postgres xmin: parallel payments on one bill can't both win.
            e.Property<uint>("xmin").HasColumnType("xid").ValueGeneratedOnAddOrUpdate().IsConcurrencyToken();
            e.HasIndex(x => x.TicketId).IsUnique().HasDatabaseName("ix_bills_ticket_id");
            e.HasIndex(x => new { x.AgencyId, x.PaymentStatus, x.CreatedAt }).IsDescending(false, false, true).HasDatabaseName("ix_bills_agency_status");
            e.HasIndex(x => x.VehicleNo).HasDatabaseName("ix_bills_vehicle");
            e.HasQueryFilter(x => !x.IsDeleted && (TenantId == null || x.AgencyId == TenantId));
        });

        m.Entity<AuditLog>(e =>
        {
            e.ToTable("audit_logs");
            e.HasKey(x => x.Id);
            e.Property(x => x.Status).HasColumnName("record_status").HasDefaultValue("Active");
            e.HasIndex(x => new { x.AgencyId, x.OccurredAt }).IsDescending(false, true).HasDatabaseName("ix_audit_logs_agency");
            e.HasQueryFilter(x => !x.IsDeleted && (TenantId == null || x.AgencyId == TenantId));
        });
    }
}
