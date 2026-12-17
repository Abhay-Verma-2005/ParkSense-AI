using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace ParkSense.Migrations
{
    /// <inheritdoc />
    public partial class InitialSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "agencies",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    description = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                    city = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                    address = table.Column<string>(type: "text", nullable: false, defaultValue: ""),
                    latitude = table.Column<double>(type: "double precision", nullable: true),
                    longitude = table.Column<double>(type: "double precision", nullable: true),
                    rating = table.Column<decimal>(type: "numeric(2,1)", precision: 2, scale: 1, nullable: false, defaultValue: 0m),
                    review_count = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    password_hash = table.Column<string>(type: "text", nullable: false),
                    overtime_limit_hrs = table.Column<int>(type: "integer", nullable: false, defaultValue: 8),
                    overtime_charge = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false, defaultValue: 20m),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()"),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_agencies", x => x.id);
                    table.CheckConstraint("ck_agencies_latitude", "latitude IS NULL OR latitude BETWEEN -90 AND 90");
                    table.CheckConstraint("ck_agencies_longitude", "longitude IS NULL OR longitude BETWEEN -180 AND 180");
                    table.CheckConstraint("ck_agencies_overtime_charge", "overtime_charge >= 0");
                    table.CheckConstraint("ck_agencies_overtime_limit_hrs", "overtime_limit_hrs >= 0");
                    table.CheckConstraint("ck_agencies_rating", "rating BETWEEN 0 AND 5");
                    table.CheckConstraint("ck_agencies_review_count", "review_count >= 0");
                });

            migrationBuilder.CreateTable(
                name: "audit_logs",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    agency_id = table.Column<string>(type: "text", nullable: true),
                    actor_id = table.Column<string>(type: "text", nullable: false),
                    actor_role = table.Column<string>(type: "text", nullable: false),
                    action = table.Column<string>(type: "text", nullable: false),
                    entity_type = table.Column<string>(type: "text", nullable: true),
                    entity_id = table.Column<string>(type: "text", nullable: true),
                    occurred_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_audit_logs", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "bills",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    agency_id = table.Column<string>(type: "text", nullable: false),
                    ticket_id = table.Column<long>(type: "bigint", nullable: false),
                    owner_name = table.Column<string>(type: "text", nullable: false),
                    vehicle_no = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    entry_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    exit_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    actual_hours = table.Column<decimal>(type: "numeric(10,2)", precision: 10, scale: 2, nullable: false),
                    billed_hours = table.Column<decimal>(type: "numeric(10,2)", precision: 10, scale: 2, nullable: false),
                    rate = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    base_amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    overtime_hours = table.Column<decimal>(type: "numeric(10,2)", precision: 10, scale: 2, nullable: false, defaultValue: 0m),
                    overtime_amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false, defaultValue: 0m),
                    total_amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "Pending"),
                    paid_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    txn_id = table.Column<string>(type: "text", nullable: true),
                    xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()"),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_bills", x => x.id);
                    table.CheckConstraint("ck_bills_kind", "kind IN ('Car','Bike','Heavy')");
                    table.CheckConstraint("ck_bills_paid_status", "(status = 'Completed') = (paid_at IS NOT NULL)");
                    table.CheckConstraint("ck_bills_status", "status IN ('Pending','Completed','Rejected')");
                });

            migrationBuilder.CreateTable(
                name: "drivers",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    name = table.Column<string>(type: "text", nullable: false),
                    phone = table.Column<string>(type: "text", nullable: false),
                    password_hash = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_drivers", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "tickets",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    agency_id = table.Column<string>(type: "text", nullable: false),
                    owner_name = table.Column<string>(type: "text", nullable: false),
                    vehicle_no = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    slot_no = table.Column<int>(type: "integer", nullable: false),
                    entry_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    exit_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_tickets", x => x.id);
                    table.CheckConstraint("ck_tickets_exit_after_entry", "exit_at IS NULL OR exit_at >= entry_at");
                    table.CheckConstraint("ck_tickets_kind", "kind IN ('Car','Bike','Heavy')");
                    table.CheckConstraint("ck_tickets_slot_no", "slot_no > 0");
                });

            migrationBuilder.CreateTable(
                name: "agency_vehicle_configs",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    agency_id = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    slots = table.Column<int>(type: "integer", nullable: false),
                    rate = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_agency_vehicle_configs", x => x.id);
                    table.CheckConstraint("ck_agency_vehicle_configs_kind", "kind IN ('Car','Bike','Heavy')");
                    table.CheckConstraint("ck_agency_vehicle_configs_rate", "rate >= 0");
                    table.CheckConstraint("ck_agency_vehicle_configs_slots", "slots >= 0");
                    table.ForeignKey(
                        name: "fk_agency_vehicle_configs_agencies_agency_id",
                        column: x => x.agency_id,
                        principalTable: "agencies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "driver_vehicles",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    vehicle_no = table.Column<string>(type: "text", nullable: false),
                    driver_id = table.Column<string>(type: "text", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_driver_vehicles", x => x.id);
                    table.ForeignKey(
                        name: "fk_driver_vehicles_drivers_driver_id",
                        column: x => x.driver_id,
                        principalTable: "drivers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "parking_bookings",
                columns: table => new
                {
                    id = table.Column<string>(type: "text", nullable: false),
                    agency_id = table.Column<string>(type: "text", nullable: false),
                    driver_id = table.Column<string>(type: "text", nullable: false),
                    vehicle_no = table.Column<string>(type: "text", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    slot_no = table.Column<int>(type: "integer", nullable: false),
                    booked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "text", nullable: false, defaultValue: "Confirmed"),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    modified_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    record_status = table.Column<string>(type: "text", nullable: false, defaultValue: "Active"),
                    created_by = table.Column<string>(type: "text", nullable: true),
                    is_deleted = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_parking_bookings", x => x.id);
                    table.CheckConstraint("ck_parking_bookings_kind", "kind IN ('Car','Bike','Heavy')");
                    table.CheckConstraint("ck_parking_bookings_slot_no", "slot_no > 0");
                    table.CheckConstraint("ck_parking_bookings_status", "status IN ('Confirmed','Cancelled','Expired','Arrived')");
                    table.ForeignKey(
                        name: "fk_parking_bookings_agencies_agency_id",
                        column: x => x.agency_id,
                        principalTable: "agencies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_parking_bookings_drivers_driver_id",
                        column: x => x.driver_id,
                        principalTable: "drivers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_agencies_city",
                table: "agencies",
                column: "city");

            migrationBuilder.CreateIndex(
                name: "ix_agency_vehicle_configs_agency_id_kind",
                table: "agency_vehicle_configs",
                columns: new[] { "agency_id", "kind" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_audit_logs_agency",
                table: "audit_logs",
                columns: new[] { "agency_id", "occurred_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ix_bills_agency_status",
                table: "bills",
                columns: new[] { "agency_id", "status", "created_at" },
                descending: new[] { false, false, true });

            migrationBuilder.CreateIndex(
                name: "ix_bills_ticket_id",
                table: "bills",
                column: "ticket_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_bills_vehicle",
                table: "bills",
                column: "vehicle_no");

            migrationBuilder.CreateIndex(
                name: "ix_driver_vehicles_driver",
                table: "driver_vehicles",
                column: "driver_id");

            migrationBuilder.CreateIndex(
                name: "ix_driver_vehicles_vehicle_no",
                table: "driver_vehicles",
                column: "vehicle_no",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_parking_bookings_driver",
                table: "parking_bookings",
                columns: new[] { "driver_id", "booked_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ux_parking_bookings_active_slot",
                table: "parking_bookings",
                columns: new[] { "agency_id", "kind", "slot_no" },
                unique: true,
                filter: "status = 'Confirmed'");

            migrationBuilder.CreateIndex(
                name: "ux_parking_bookings_active_vehicle",
                table: "parking_bookings",
                column: "vehicle_no",
                unique: true,
                filter: "status = 'Confirmed'");

            migrationBuilder.CreateIndex(
                name: "ix_tickets_agency_entry",
                table: "tickets",
                columns: new[] { "agency_id", "entry_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ux_tickets_active_slot",
                table: "tickets",
                columns: new[] { "agency_id", "kind", "slot_no" },
                unique: true,
                filter: "exit_at IS NULL");

            migrationBuilder.CreateIndex(
                name: "ux_tickets_active_vehicle",
                table: "tickets",
                columns: new[] { "agency_id", "vehicle_no" },
                unique: true,
                filter: "exit_at IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "agency_vehicle_configs");

            migrationBuilder.DropTable(
                name: "audit_logs");

            migrationBuilder.DropTable(
                name: "bills");

            migrationBuilder.DropTable(
                name: "driver_vehicles");

            migrationBuilder.DropTable(
                name: "parking_bookings");

            migrationBuilder.DropTable(
                name: "tickets");

            migrationBuilder.DropTable(
                name: "agencies");

            migrationBuilder.DropTable(
                name: "drivers");
        }
    }
}
