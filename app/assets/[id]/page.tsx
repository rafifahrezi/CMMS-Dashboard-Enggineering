import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { assetScopeWhere } from "@/lib/authorization/access-control";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { ASSET_STATUS_META } from "@/lib/assets/status";

const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });

type AssetDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function AssetDetailPage({
  params,
}: AssetDetailPageProps) {
  const auth = await requirePageAuth();
  const { id } = await params;
  const assetId = Number.parseInt(id, 10);
  if (!Number.isInteger(assetId) || assetId <= 0) notFound();

  const asset = await prisma.asset.findFirst({
    where: { id: assetId, ...assetScopeWhere(auth) },
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      noAsset: true,
      status: true,
      description: true,
      manufacturer: true,
      model: true,
      serialNumber: true,
      installationDate: true,
      building: { select: { buildingName: true } },
      floor: { select: { floorName: true } },
      room: { select: { roomName: true } },
      category: { select: { categoryName: true } },
      equipmentType: {
        select: { equipmentTypeName: true, equipmentFamily: true },
      },
      division: { select: { divisionName: true } },
    },
  });

  if (!asset) notFound();

  const status =
    ASSET_STATUS_META[asset.status as keyof typeof ASSET_STATUS_META] ?? {
      label: asset.status,
      className: "status-retired",
    };

  return (
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> /{" "}
        <Link href="/assets">Asset Management</Link> /{" "}
        <span aria-current="page">{asset.assetName}</span>
      </nav>

      <div className="asset-detail-header">
        <div className="detail-title-row">
          <div>
            <h1>{asset.assetName}</h1>
            <p>
              ID Asset: <strong>{asset.assetCode}</strong>
            </p>
          </div>

          <span className={`status-badge ${status.className}`}>
            {status.label}
          </span>
        </div>

        <div className="detail-actions">
          <Link href="/assets" className="secondary-button">
            ← Kembali
          </Link>
        </div>
      </div>

      <section className="detail-grid">
        <div className="asset-panel detail-card">
          <div className="detail-card-header">
            <h2>Basic Information</h2>
          </div>

          <div className="detail-fields">
            <div>
              <span>Asset Name</span>
              <strong>{asset.assetName}</strong>
            </div>

            <div>
              <span>ID Asset</span>
              <strong>{asset.assetCode}</strong>
            </div>

            <div>
              <span>No Asset</span>
              <strong>{asset.noAsset || "—"}</strong>
            </div>

            <div>
              <span>Category</span>
              <strong>{asset.category.categoryName}</strong>
            </div>

            <div>
              <span>Equipment Type</span>
              <strong>{asset.equipmentType.equipmentTypeName}</strong>
            </div>

            <div>
              <span>Equipment Family</span>
              <strong>{asset.equipmentType.equipmentFamily || "—"}</strong>
            </div>

            <div>
              <span>Division</span>
              <strong>{asset.division.divisionName}</strong>
            </div>

            <div>
              <span>Status</span>
              <strong>{status.label}</strong>
            </div>
          </div>
        </div>

        <div className="asset-panel detail-card">
          <div className="detail-card-header">
            <h2>Location</h2>
          </div>

          <div className="detail-fields">
            <div>
              <span>Building</span>
              <strong>{asset.building.buildingName}</strong>
            </div>

            <div>
              <span>Floor</span>
              <strong>{asset.floor.floorName}</strong>
            </div>

            <div>
              <span>Room</span>
              <strong>{asset.room?.roomName || "—"}</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="asset-panel detail-card">
        <div className="detail-card-header">
          <div>
            <h2>Technical Information</h2>
            <p>Equipment technical specification</p>
          </div>
        </div>

        <div className="detail-fields technical-fields">
          <div>
            <span>Manufacturer</span>
            <strong>{asset.manufacturer || "—"}</strong>
          </div>

          <div>
            <span>Model</span>
            <strong>{asset.model || "—"}</strong>
          </div>

          <div>
            <span>Serial Number</span>
            <strong>{asset.serialNumber || "—"}</strong>
          </div>

          <div>
            <span>Installation Date</span>
            <strong>
              {asset.installationDate
                ? dateFormat.format(asset.installationDate)
                : "—"}
            </strong>
          </div>
        </div>
      </section>

      {asset.description && (
        <section className="asset-panel detail-card">
          <div className="detail-card-header">
            <h2>Description</h2>
          </div>
          <p className="detail-description">{asset.description}</p>
        </section>
      )}
    </main>
  );
}
