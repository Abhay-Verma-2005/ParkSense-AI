using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParkSense.Migrations
{
    /// <inheritdoc />
    public partial class AddDriverGender : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "gender",
                table: "drivers",
                type: "text",
                nullable: false,
                defaultValue: "NA");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "gender",
                table: "drivers");
        }
    }
}
