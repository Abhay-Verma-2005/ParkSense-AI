using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParkSense.Migrations
{
    /// <inheritdoc />
    public partial class AddDriverVehicleKind : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "kind",
                table: "driver_vehicles",
                type: "text",
                nullable: false,
                defaultValue: "Car");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "kind",
                table: "driver_vehicles");
        }
    }
}
