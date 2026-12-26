-- CreateEnum
CREATE TYPE "WoType" AS ENUM ('PM', 'CM', 'INSPECTION');

-- CreateEnum
CREATE TYPE "WoPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "WoStatus" AS ENUM ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_PART', 'DONE', 'VERIFIED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "WoPhotoKind" AS ENUM ('BEFORE', 'AFTER', 'OTHER');

-- CreateTable
CREATE TABLE "work_orders" (
    "id" SERIAL NOT NULL,
    "type" "WoType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "asset_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "wr_id" INTEGER,
    "pm_schedule_id" INTEGER,
    "assignee_id" INTEGER,
    "created_by_id" INTEGER NOT NULL,
    "priority" "WoPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "WoStatus" NOT NULL DEFAULT 'OPEN',
    "is_emergency" BOOLEAN NOT NULL DEFAULT false,
    "requires_shutdown" BOOLEAN NOT NULL DEFAULT false,
    "estimated_cost" DECIMAL(14,2),
    "actual_cost" DECIMAL(14,2),
    "due_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3),
    "verified_by_id" INTEGER,
    "closed_at" TIMESTAMP(3),
    "closed_by_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "waiting_reason" TEXT,
    "completion_note" TEXT,
    "rework_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wo_tasks" (
    "id" SERIAL NOT NULL,
    "wo_id" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "is_done" BOOLEAN NOT NULL DEFAULT false,
    "done_at" TIMESTAMP(3),
    "done_by_id" INTEGER,
    "note" TEXT,

    CONSTRAINT "wo_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wo_attachments" (
    "id" SERIAL NOT NULL,
    "wo_id" INTEGER NOT NULL,
    "kind" "WoPhotoKind" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "uploaded_by_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wo_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wo_status_logs" (
    "id" SERIAL NOT NULL,
    "wo_id" INTEGER NOT NULL,
    "from_status" "WoStatus",
    "to_status" "WoStatus" NOT NULL,
    "actor_id" INTEGER NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wo_status_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wo_approvals" (
    "id" SERIAL NOT NULL,
    "wo_id" INTEGER NOT NULL,
    "required_role" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" INTEGER,
    "decided_at" TIMESTAMP(3),
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wo_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_wr_id_key" ON "work_orders"("wr_id");

-- CreateIndex
CREATE INDEX "work_orders_building_id_status_idx" ON "work_orders"("building_id", "status");

-- CreateIndex
CREATE INDEX "work_orders_assignee_id_status_idx" ON "work_orders"("assignee_id", "status");

-- CreateIndex
CREATE INDEX "work_orders_asset_id_created_at_idx" ON "work_orders"("asset_id", "created_at");

-- CreateIndex
CREATE INDEX "work_orders_status_due_at_idx" ON "work_orders"("status", "due_at");

-- CreateIndex
CREATE INDEX "work_orders_type_status_idx" ON "work_orders"("type", "status");

-- CreateIndex
CREATE UNIQUE INDEX "wo_tasks_wo_id_seq_key" ON "wo_tasks"("wo_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "wo_attachments_storage_key_key" ON "wo_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "wo_attachments_wo_id_kind_idx" ON "wo_attachments"("wo_id", "kind");

-- CreateIndex
CREATE INDEX "wo_status_logs_wo_id_created_at_idx" ON "wo_status_logs"("wo_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wo_approvals_wo_id_required_role_key" ON "wo_approvals"("wo_id", "required_role");

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_wr_id_fkey" FOREIGN KEY ("wr_id") REFERENCES "work_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_tasks" ADD CONSTRAINT "wo_tasks_wo_id_fkey" FOREIGN KEY ("wo_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_tasks" ADD CONSTRAINT "wo_tasks_done_by_id_fkey" FOREIGN KEY ("done_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_attachments" ADD CONSTRAINT "wo_attachments_wo_id_fkey" FOREIGN KEY ("wo_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_attachments" ADD CONSTRAINT "wo_attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_status_logs" ADD CONSTRAINT "wo_status_logs_wo_id_fkey" FOREIGN KEY ("wo_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_status_logs" ADD CONSTRAINT "wo_status_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_approvals" ADD CONSTRAINT "wo_approvals_wo_id_fkey" FOREIGN KEY ("wo_id") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wo_approvals" ADD CONSTRAINT "wo_approvals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- WR.converted_wo_id now has a real target
ALTER TABLE "work_requests" ADD CONSTRAINT "wr_converted_wo_fk"
  FOREIGN KEY ("converted_wo_id") REFERENCES "work_orders" ("id");

-- State and cost consistency
ALTER TABLE "work_orders" ADD CONSTRAINT "wo_state_ck" CHECK (
      (("status" IN ('OPEN','CANCELLED')) OR "assignee_id" IS NOT NULL)
  AND (("status" = 'CLOSED') = ("closed_at" IS NOT NULL))
  AND (("status" = 'CANCELLED') = ("cancel_reason" IS NOT NULL))
  AND ("status" NOT IN ('VERIFIED','CLOSED') OR "verified_by_id" IS NOT NULL)
  AND ("estimated_cost" IS NULL OR "estimated_cost" >= 0)
  AND ("actual_cost" IS NULL OR "actual_cost" >= 0)
);
