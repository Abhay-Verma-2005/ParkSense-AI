using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParkSense.Migrations
{
    /// <inheritdoc />
    public partial class AddDriverDrivingLicenseNo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "driving_license_no",
                table: "drivers",
                type: "text",
                nullable: false,
                defaultValue: "");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "driving_license_no",
                table: "drivers");
        }
    }
}
