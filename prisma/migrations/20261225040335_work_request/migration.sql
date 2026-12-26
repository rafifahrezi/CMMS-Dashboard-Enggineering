-- CreateEnum
CREATE TYPE "WrStatus" AS ENUM ('NEW', 'APPROVED', 'REJECTED', 'MERGED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "WrPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateTable
CREATE TABLE "work_requests" (
    "id" SERIAL NOT NULL,
    "requester_id" INTEGER NOT NULL,
    "building_id" INTEGER NOT NULL,
    "floor_id" INTEGER NOT NULL,
    "room_id" INTEGER,
    "asset_id" INTEGER,
    "location_note" TEXT,
    "description" TEXT NOT NULL,
    "priority" "WrPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "WrStatus" NOT NULL DEFAULT 'NEW',
    "decision_note" TEXT,
    "triaged_by_id" INTEGER,
    "triaged_at" TIMESTAMP(3),
    "merged_into_id" INTEGER,
    "converted_wo_id" INTEGER,
    "converted_by_id" INTEGER,
    "converted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wr_attachments" (
    "id" SERIAL NOT NULL,
    "wr_id" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "uploaded_by_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wr_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "work_requests_converted_wo_id_key" ON "work_requests"("converted_wo_id");

-- CreateIndex
CREATE INDEX "work_requests_building_id_status_idx" ON "work_requests"("building_id", "status");

-- CreateIndex
CREATE INDEX "work_requests_status_created_at_idx" ON "work_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "work_requests_requester_id_created_at_idx" ON "work_requests"("requester_id", "created_at");

-- CreateIndex
CREATE INDEX "work_requests_asset_id_idx" ON "work_requests"("asset_id");

-- CreateIndex
CREATE INDEX "work_requests_merged_into_id_idx" ON "work_requests"("merged_into_id");

-- CreateIndex
CREATE UNIQUE INDEX "wr_attachments_storage_key_key" ON "wr_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "wr_attachments_wr_id_idx" ON "wr_attachments"("wr_id");

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_triaged_by_id_fkey" FOREIGN KEY ("triaged_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_converted_by_id_fkey" FOREIGN KEY ("converted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_building_id_fkey" FOREIGN KEY ("building_id") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_floor_id_fkey" FOREIGN KEY ("floor_id") REFERENCES "floors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "work_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wr_attachments" ADD CONSTRAINT "wr_attachments_wr_id_fkey" FOREIGN KEY ("wr_id") REFERENCES "work_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wr_attachments" ADD CONSTRAINT "wr_attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Composite FKs for location consistency (using existing unique constraints on floors/rooms)
ALTER TABLE "work_requests" ADD CONSTRAINT "wr_floor_building_fk"
  FOREIGN KEY ("floor_id", "building_id") REFERENCES "floors" ("id", "building_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "work_requests" ADD CONSTRAINT "wr_room_floor_fk"
  FOREIGN KEY ("room_id", "floor_id") REFERENCES "rooms" ("id", "floor_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK constraints for status consistency
ALTER TABLE "work_requests" ADD CONSTRAINT "wr_status_fields_ck" CHECK (
      (("status" = 'MERGED')    = ("merged_into_id" IS NOT NULL))
  AND (("status" = 'CONVERTED') = ("converted_wo_id" IS NOT NULL))
  AND (("status" = 'NEW')       = ("triaged_by_id" IS NULL))
  AND ("status" <> 'REJECTED' OR "decision_note" IS NOT NULL)
  AND ("merged_into_id" IS NULL OR "merged_into_id" <> "id")
);
