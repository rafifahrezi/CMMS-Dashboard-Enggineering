-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "created_by_id" INTEGER,
ADD COLUMN     "retire_request_reason" TEXT,
ADD COLUMN     "retire_requested_at" TIMESTAMP(3),
ADD COLUMN     "retire_requested_by_id" INTEGER,
ADD COLUMN     "retired_at" TIMESTAMP(3),
ADD COLUMN     "updated_by_id" INTEGER;

-- CreateIndex
CREATE INDEX "assets_building_id_status_idx" ON "assets"("building_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "floors_id_building_id_key" ON "floors"("id", "building_id");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_id_floor_id_key" ON "rooms"("id", "floor_id");

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_retire_requested_by_id_fkey" FOREIGN KEY ("retire_requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Composite location integrity (manual): floor must belong to the asset building, room must belong to the floor.
ALTER TABLE "assets" ADD CONSTRAINT "assets_floor_building_fk"
  FOREIGN KEY ("floor_id", "building_id") REFERENCES "floors" ("id", "building_id");

ALTER TABLE "assets" ADD CONSTRAINT "assets_room_floor_fk"
  FOREIGN KEY ("room_id", "floor_id") REFERENCES "rooms" ("id", "floor_id");
