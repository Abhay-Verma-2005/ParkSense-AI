using Microsoft.Extensions.DependencyInjection;
using ParkSense.Application.Services;
namespace ParkSense.Application;
public static class DependencyInjection { public static IServiceCollection AddApplication(this IServiceCollection s) { s.AddScoped<IAuthService, AuthService>(); s.AddScoped<IAgencyService, AgencyService>(); s.AddScoped<IVehicleService, VehicleService>(); s.AddScoped<IBillingService, BillingService>(); s.AddScoped<IUserService, UserService>(); s.AddScoped<IParkingService, ParkingService>(); return s; } }
