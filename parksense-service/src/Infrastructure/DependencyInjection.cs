using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using ParkSense.Application.Services;
using ParkSense.Infrastructure.Configuration;
using ParkSense.Infrastructure.Data;
using ParkSense.Infrastructure.Auth;
namespace ParkSense.Infrastructure;
public static class DependencyInjection { public static IServiceCollection AddInfrastructure(this IServiceCollection s, IConfiguration c) { var cs=PostgresConnection.Normalize(c.GetConnectionString("Postgres") ?? throw new InvalidOperationException("ConnectionStrings:Postgres is not configured.")); s.AddDbContext<AppDbContext>(o=>o.UseNpgsql(cs, p => p.MigrationsAssembly("ParkSense.Migrations")).UseSnakeCaseNamingConvention());  s.Configure<JwtSettings>(c.GetSection("Jwt")); s.AddSingleton(TimeProvider.System); s.AddSingleton<IUuidGenerator,UuidGenerator>(); s.AddSingleton<IPasswordHasher,Pbkdf2PasswordHasher>(); s.AddSingleton<ITokenService,JwtTokenService>(); return s; } }
