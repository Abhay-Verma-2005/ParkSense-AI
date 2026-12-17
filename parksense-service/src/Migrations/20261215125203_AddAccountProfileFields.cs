using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParkSense.Migrations
{
    /// <inheritdoc />
    public partial class AddAccountProfileFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_driver_vehicles_vehicle_no",
                table: "driver_vehicles");

            migrationBuilder.AddColumn<int>(
                name: "age",
                table: "drivers",
                type: "integer",
                nullable: false,
                defaultValue: 18);

            migrationBuilder.AddColumn<string>(
                name: "owner_name",
                table: "agencies",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "phone",
                table: "agencies",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateIndex(
                name: "ix_driver_vehicles_vehicle_no",
                table: "driver_vehicles",
                column: "vehicle_no",
                unique: true,
                filter: "is_deleted = false");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_driver_vehicles_vehicle_no",
                table: "driver_vehicles");

            migrationBuilder.DropColumn(
                name: "age",
                table: "drivers");

            migrationBuilder.DropColumn(
                name: "owner_name",
                table: "agencies");

            migrationBuilder.DropColumn(
                name: "phone",
                table: "agencies");

            migrationBuilder.CreateIndex(
                name: "ix_driver_vehicles_vehicle_no",
                table: "driver_vehicles",
                column: "vehicle_no",
                unique: true);
        }
    }
}
