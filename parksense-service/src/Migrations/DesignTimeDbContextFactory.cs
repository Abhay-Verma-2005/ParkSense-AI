using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.Extensions.Configuration;
using ParkSense.Application.Services;
using ParkSense.Infrastructure.Data;

namespace ParkSense.Migrations;

/// <summary>Lets dotnet-ef create the application's DbContext without starting the API or requiring a live database.</summary>
public sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var configuration = new ConfigurationBuilder()
            .AddJsonFile("src/Application/appsettings.json", optional: true)
            .AddEnvironmentVariables()
            .Build();
        var connectionString = configuration.GetConnectionString("Postgres")
            ?? "Host=localhost;Port=5432;Database=parksense;Username=postgres;Password=postgres";
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connectionString, postgres => postgres.MigrationsAssembly("ParkSense.Migrations"))
            .UseSnakeCaseNamingConvention()
            .Options;
        return new AppDbContext(options, new DesignTimeCurrentUser(), new DesignTimeUuidGenerator());
    }

    private sealed class DesignTimeCurrentUser : ICurrentUser
    {
        public string? Id => null;
        public string? Role => null;
        public bool IsAgency => false;
        public bool IsDriver => false;
        public string RequireAgencyId() => throw new InvalidOperationException("No user is available at design time.");
        public string RequireDriverId() => throw new InvalidOperationException("No user is available at design time.");
    }

    private sealed class DesignTimeUuidGenerator : IUuidGenerator
    {
        public string NewId() => Guid.NewGuid().ToString("N");
    }
}
