-- CreateEnum
CREATE TYPE "PmMaintenanceType" AS ENUM ('PREVENTIVE', 'CORRECTIVE', 'PREDICTIVE', 'INSPECTION', 'CALIBRATION', 'OVERHAUL');

-- CreateEnum
CREATE TYPE "PmFrequencyType" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'CUSTOM_DAYS');

-- CreateEnum
CREATE TYPE "PmTemplateStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PmChecklistItemType" AS ENUM ('PASS_FAIL', 'NUMERIC', 'TEXT', 'PHOTO');

-- CreateEnum
CREATE TYPE "PmScheduleStatus" AS ENUM ('ACTIVE', 'PENDING_APPROVAL', 'PAUSED', 'CANCELLED');

-- CreateTable
CREATE TABLE "pm_templates" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "equipment_type_id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "PmTemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "maintenance_type" "PmMaintenanceType" NOT NULL DEFAULT 'PREVENTIVE',
    "priority" "WoPriority" NOT NULL DEFAULT 'MEDIUM',
    "estimated_duration" INTEGER,
    "requires_shutdown" BOOLEAN NOT NULL DEFAULT false,
    "operational_impact" BOOLEAN NOT NULL DEFAULT false,
    "instructions" TEXT,
    "safety_instructions" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" INTEGER NOT NULL,
    "updated_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_template_items" (
    "id" SERIAL NOT NULL,
    "template_id" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "item_type" "PmChecklistItemType" NOT NULL DEFAULT 'PASS_FAIL',
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "unit" TEXT,
    "min_value" DECIMAL(14,4),
    "max_value" DECIMAL(14,4),
    "expected_observation" TEXT,
    "safety_instruction" TEXT,

    CONSTRAINT "pm_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_schedules" (
    "id" SERIAL NOT NULL,
    "template_id" INTEGER NOT NULL,
    "asset_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "frequency_type" "PmFrequencyType" NOT NULL DEFAULT 'MONTHLY',
    "frequency_value" INTEGER,
    "next_due" TIMESTAMP(3) NOT NULL,
    "last_completed_at" TIMESTAMP(3),
    "last_generated_at" TIMESTAMP(3),
    "priority" "WoPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "PmScheduleStatus" NOT NULL DEFAULT 'ACTIVE',
    "requires_shutdown" BOOLEAN NOT NULL DEFAULT false,
    "operational_impact" BOOLEAN NOT NULL DEFAULT false,
    "assigned_to_id" INTEGER,
    "pending_change" JSONB,
    "pending_reason" TEXT,
    "pending_requested_by_id" INTEGER,
    "pending_requested_at" TIMESTAMP(3),
    "pending_base_status" "PmScheduleStatus",
    "pending_requires_chief" BOOLEAN NOT NULL DEFAULT false,
    "pending_requires_bm" BOOLEAN NOT NULL DEFAULT false,
    "pending_chief_approved_by_id" INTEGER,
    "pending_chief_approved_at" TIMESTAMP(3),
    "pending_bm_approved_by_id" INTEGER,
    "pending_bm_approved_at" TIMESTAMP(3),
    "created_by_id" INTEGER NOT NULL,
    "updated_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pm_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pm_schedule_logs" (
    "id" SERIAL NOT NULL,
    "schedule_id" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "from_status" "PmScheduleStatus",
    "to_status" "PmScheduleStatus",
    "from_date" TIMESTAMP(3),
    "to_date" TIMESTAMP(3),
    "reason" TEXT,
    "metadata" JSONB,
    "actor_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pm_schedule_logs_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN "pm_due_date" TIMESTAMP(3),
ADD COLUMN "pm_template_version" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "pm_templates_code_version_key" ON "pm_templates"("code", "version");
CREATE INDEX "pm_templates_equipment_type_id_idx" ON "pm_templates"("equipment_type_id");
CREATE INDEX "pm_templates_status_idx" ON "pm_templates"("status");
CREATE UNIQUE INDEX "pm_template_items_template_id_sort_order_key" ON "pm_template_items"("template_id", "sort_order");
CREATE INDEX "pm_schedules_next_due_status_idx" ON "pm_schedules"("next_due", "status");
CREATE INDEX "pm_schedules_asset_id_idx" ON "pm_schedules"("asset_id");
CREATE INDEX "pm_schedules_building_id_status_idx" ON "pm_schedules"("building_id", "status");
CREATE INDEX "pm_schedules_template_id_idx" ON "pm_schedules"("template_id");
CREATE INDEX "pm_schedule_logs_schedule_id_created_at_idx" ON "pm_schedule_logs"("schedule_id", "created_at");
CREATE UNIQUE INDEX "work_orders_pm_window_key" ON "work_orders"("pm_schedule_id", "pm_due_date");

-- AddForeignKey
ALTER TABLE "pm_templates" ADD CONSTRAINT "pm_templates_equipment_type_id_fkey" FOREIGN KEY ("equipment_type_id") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_templates" ADD CONSTRAINT "pm_templates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_templates" ADD CONSTRAINT "pm_templates_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_template_items" ADD CONSTRAINT "pm_template_items_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "pm_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "pm_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_pending_requested_by_id_fkey" FOREIGN KEY ("pending_requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_pending_chief_approved_by_id_fkey" FOREIGN KEY ("pending_chief_approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_pending_bm_approved_by_id_fkey" FOREIGN KEY ("pending_bm_approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedules_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedule_logs" ADD CONSTRAINT "pm_schedule_logs_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "pm_schedules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pm_schedule_logs" ADD CONSTRAINT "pm_schedule_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_pm_schedule_id_fkey" FOREIGN KEY ("pm_schedule_id") REFERENCES "pm_schedules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Sanity constraints
ALTER TABLE "pm_templates" ADD CONSTRAINT "pm_template_duration_ck" CHECK ("estimated_duration" IS NULL OR "estimated_duration" > 0);
ALTER TABLE "pm_schedules" ADD CONSTRAINT "pm_schedule_frequency_ck" CHECK (
  ("frequency_type" <> 'CUSTOM_DAYS' OR ("frequency_value" IS NOT NULL AND "frequency_value" > 0))
);
ALTER TABLE "pm_template_items" ADD CONSTRAINT "pm_template_item_range_ck" CHECK (
  "min_value" IS NULL OR "max_value" IS NULL OR "min_value" <= "max_value"
);
