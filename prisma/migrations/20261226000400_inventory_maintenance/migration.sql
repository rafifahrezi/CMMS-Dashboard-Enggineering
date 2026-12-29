-- CreateEnum
CREATE TYPE "InventoryItemType" AS ENUM ('SPARE_PART', 'CONSUMABLE', 'TOOL', 'MATERIAL', 'OTHER');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('IN', 'OUT', 'ADJUST');

-- CreateEnum
CREATE TYPE "StockMovementStatus" AS ENUM ('PENDING', 'POSTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StockAdjustmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'FULFILLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'FULFILLED', 'RELEASED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockTransferStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'PARTIALLY_RECEIVED', 'COMPLETED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockCountStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "spare_parts" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "item_type" "InventoryItemType" NOT NULL DEFAULT 'SPARE_PART',
    "unit" TEXT NOT NULL,
    "brand" TEXT,
    "part_number" TEXT,
    "min_stock" INTEGER NOT NULL DEFAULT 0,
    "max_stock" INTEGER,
    "reorder_point" INTEGER,
    "default_building_id" INTEGER,
    "storage_location" TEXT,
    "unit_cost" DECIMAL(14,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "barcode" TEXT,
    "created_by_id" INTEGER,
    "updated_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "spare_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "id" SERIAL NOT NULL,
    "part_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL DEFAULT 0,
    "reserved_qty" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" SERIAL NOT NULL,
    "part_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "status" "StockMovementStatus" NOT NULL DEFAULT 'POSTED',
    "qty" INTEGER NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "reference_number" TEXT,
    "supplier" TEXT,
    "source_location" TEXT,
    "destination_location" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT,
    "created_by_id" INTEGER NOT NULL,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "part_equipment_types" (
    "part_id" INTEGER NOT NULL,
    "equipment_type_id" INTEGER NOT NULL,

    CONSTRAINT "part_equipment_types_pkey" PRIMARY KEY ("part_id","equipment_type_id")
);

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" SERIAL NOT NULL,
    "building_id" INTEGER NOT NULL,
    "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by_id" INTEGER NOT NULL,
    "needed_by" TIMESTAMP(3),
    "notes" TEXT,
    "required_role" TEXT,
    "total_estimated_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_items" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "part_id" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,
    "unit_cost" DECIMAL(14,2),
    "notes" TEXT,

    CONSTRAINT "purchase_request_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" SERIAL NOT NULL,
    "part_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "previous_qty" INTEGER NOT NULL,
    "adjustment_qty" INTEGER NOT NULL,
    "new_qty" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "status" "StockAdjustmentStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" INTEGER NOT NULL,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "movement_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" SERIAL NOT NULL,
    "part_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "work_order_id" INTEGER,
    "qty" INTEGER NOT NULL,
    "remaining_qty" INTEGER NOT NULL DEFAULT 0,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "created_by_id" INTEGER NOT NULL,
    "released_by_id" INTEGER,
    "released_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" SERIAL NOT NULL,
    "from_building_id" INTEGER NOT NULL,
    "to_building_id" INTEGER NOT NULL,
    "status" "StockTransferStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by_id" INTEGER NOT NULL,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "dispatched_by_id" INTEGER,
    "dispatched_at" TIMESTAMP(3),
    "received_by_id" INTEGER,
    "received_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_items" (
    "id" SERIAL NOT NULL,
    "transfer_id" INTEGER NOT NULL,
    "part_id" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,

    CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_counts" (
    "id" SERIAL NOT NULL,
    "building_id" INTEGER NOT NULL,
    "status" "StockCountStatus" NOT NULL DEFAULT 'SUBMITTED',
    "requested_by_id" INTEGER NOT NULL,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_count_items" (
    "id" SERIAL NOT NULL,
    "stock_count_id" INTEGER NOT NULL,
    "part_id" INTEGER NOT NULL,
    "system_qty" INTEGER NOT NULL,
    "counted_qty" INTEGER NOT NULL,
    "variance_qty" INTEGER NOT NULL,
    "notes" TEXT,

    CONSTRAINT "stock_count_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wo_parts_used" (
    "id" SERIAL NOT NULL,
    "work_order_id" INTEGER NOT NULL,
    "part_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "qty" INTEGER NOT NULL,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wo_parts_used_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "spare_parts_code_key" ON "spare_parts"("code");

-- CreateIndex
CREATE UNIQUE INDEX "spare_parts_barcode_key" ON "spare_parts"("barcode");

-- CreateIndex
CREATE INDEX "spare_parts_name_idx" ON "spare_parts"("name");

-- CreateIndex
CREATE INDEX "spare_parts_category_idx" ON "spare_parts"("category");

-- CreateIndex
CREATE INDEX "spare_parts_part_number_idx" ON "spare_parts"("part_number");

-- CreateIndex
CREATE INDEX "spare_parts_is_active_idx" ON "spare_parts"("is_active");

-- CreateIndex
CREATE INDEX "stock_balances_building_id_idx" ON "stock_balances"("building_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_balances_part_id_building_id_key" ON "stock_balances"("part_id", "building_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_idempotency_key_key" ON "stock_movements"("idempotency_key");

-- CreateIndex
CREATE INDEX "stock_movements_part_id_building_id_occurred_at_idx" ON "stock_movements"("part_id", "building_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_building_id_occurred_at_idx" ON "stock_movements"("building_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_type_status_idx" ON "stock_movements"("type", "status");

-- CreateIndex
CREATE INDEX "stock_movements_ref_type_ref_id_idx" ON "stock_movements"("ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "part_equipment_types_equipment_type_id_idx" ON "part_equipment_types"("equipment_type_id");

-- CreateIndex
CREATE INDEX "purchase_requests_building_id_status_idx" ON "purchase_requests"("building_id", "status");

-- CreateIndex
CREATE INDEX "purchase_requests_status_created_at_idx" ON "purchase_requests"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_request_items_request_id_part_id_key" ON "purchase_request_items"("request_id", "part_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_movement_id_key" ON "stock_adjustments"("movement_id");

-- CreateIndex
CREATE INDEX "stock_adjustments_building_id_status_idx" ON "stock_adjustments"("building_id", "status");

-- CreateIndex
CREATE INDEX "stock_adjustments_status_created_at_idx" ON "stock_adjustments"("status", "created_at");

-- CreateIndex
CREATE INDEX "stock_reservations_part_id_building_id_status_idx" ON "stock_reservations"("part_id", "building_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_building_id_status_idx" ON "stock_reservations"("building_id", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_work_order_id_idx" ON "stock_reservations"("work_order_id");

-- CreateIndex
CREATE INDEX "stock_transfers_from_building_id_status_idx" ON "stock_transfers"("from_building_id", "status");

-- CreateIndex
CREATE INDEX "stock_transfers_to_building_id_status_idx" ON "stock_transfers"("to_building_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_items_transfer_id_part_id_key" ON "stock_transfer_items"("transfer_id", "part_id");

-- CreateIndex
CREATE INDEX "stock_counts_building_id_status_idx" ON "stock_counts"("building_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_count_items_stock_count_id_part_id_key" ON "stock_count_items"("stock_count_id", "part_id");

-- CreateIndex
CREATE INDEX "wo_parts_used_part_id_idx" ON "wo_parts_used"("part_id");

-- CreateIndex
CREATE INDEX "wo_parts_used_building_id_idx" ON "wo_parts_used"("building_id");

-- CreateIndex
CREATE UNIQUE INDEX "wo_parts_used_work_order_id_part_id_key" ON "wo_parts_used"("work_order_id", "part_id");

-- AddForeignKey
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_default_building_id_fkey" FOREIGN KEY ("default_building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spare_parts" ADD CONSTRAINT "spare_parts_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_equipment_types" ADD CONSTRAINT "part_equipment_types_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_equipment_types" ADD CONSTRAINT "part_equipment_types_equipment_type_id_fkey" FOREIGN KEY ("equipment_type_id") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_movement_id_fkey" FOREIGN KEY ("movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_released_by_id_fkey" FOREIGN KEY ("released_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_from_building_id_fkey" FOREIGN KEY ("from_building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_to_building_id_fkey" FOREIGN KEY ("to_building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_dispatched_by_id_fkey" FOREIGN KEY ("dispatched_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_stock_count_id_fkey" FOREIGN KEY ("stock_count_id") REFERENCES "stock_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_parts_used" ADD CONSTRAINT "wo_parts_used_work_order_id_fkey" FOREIGN KEY ("work_order_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_parts_used" ADD CONSTRAINT "wo_parts_used_part_id_fkey" FOREIGN KEY ("part_id") REFERENCES "spare_parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_parts_used" ADD CONSTRAINT "wo_parts_used_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_parts_used" ADD CONSTRAINT "wo_parts_used_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Stock integrity constraints (defense in depth; service also checks in transaction)
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_qty_nonnegative" CHECK ("qty" >= 0);
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_reserved_nonnegative" CHECK ("reserved_qty" >= 0);
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_reserved_lte_qty" CHECK ("reserved_qty" <= "qty");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_qty_nonzero" CHECK ("qty" <> 0);
ALTER TABLE "wo_parts_used" ADD CONSTRAINT "wo_parts_used_qty_positive" CHECK ("qty" > 0);
ALTER TABLE "purchase_request_items" ADD CONSTRAINT "purchase_request_items_qty_positive" CHECK ("qty" > 0);
ALTER TABLE "stock_count_items" ADD CONSTRAINT "stock_count_items_counted_nonnegative" CHECK ("counted_qty" >= 0);
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_adjustment_nonzero" CHECK ("adjustment_qty" <> 0);

-- Inventory permissions (inv:*). Idempotent; no legacy code deletion.
INSERT INTO "permissions" ("code", "module", "action", "description", "created_at", "updated_at")
VALUES
  ('inv:read', 'inventory', 'read', 'View inventory items, stock balances and movements within scope', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:part-manage', 'inventory', 'part-manage', 'Create, update and deactivate inventory master items', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:stock-in', 'inventory', 'stock-in', 'Post stock receiving transactions', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:adjust', 'inventory', 'adjust', 'Request stock adjustments', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:adjust-approve', 'inventory', 'adjust-approve', 'Approve or reject stock adjustments and physical counts', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:opname', 'inventory', 'opname', 'Create physical stock count sessions', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:pr-create', 'inventory', 'pr-create', 'Create purchase requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:pr-read', 'inventory', 'pr-read', 'View purchase requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('inv:pr-approve', 'inventory', 'pr-approve', 'Approve or reject purchase requests', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM (VALUES
  ('ADMIN', 'inv:read'),
  ('ADMIN', 'inv:part-manage'),
  ('ADMIN', 'inv:stock-in'),
  ('ADMIN', 'inv:adjust'),
  ('ADMIN', 'inv:opname'),
  ('ADMIN', 'inv:pr-create'),
  ('ADMIN', 'inv:pr-read'),
  ('CHIEF', 'inv:read'),
  ('CHIEF', 'inv:stock-in'),
  ('CHIEF', 'inv:adjust'),
  ('CHIEF', 'inv:adjust-approve'),
  ('CHIEF', 'inv:opname'),
  ('CHIEF', 'inv:pr-create'),
  ('CHIEF', 'inv:pr-read'),
  ('CHIEF', 'inv:pr-approve'),
  ('BUILDING_MANAGER', 'inv:read'),
  ('BUILDING_MANAGER', 'inv:pr-read'),
  ('BUILDING_MANAGER', 'inv:pr-approve'),
  ('SUPERVISOR', 'inv:read'),
  ('SUPERVISOR', 'inv:stock-in'),
  ('SUPERVISOR', 'inv:adjust'),
  ('SUPERVISOR', 'inv:opname'),
  ('SUPERVISOR', 'inv:pr-create'),
  ('SUPERVISOR', 'inv:pr-read'),
  ('TECHNICIAN', 'inv:read')
) AS m("role_code", "perm_code")
JOIN "roles" r ON r."code" = m."role_code"
JOIN "permissions" p ON p."code" = m."perm_code"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
