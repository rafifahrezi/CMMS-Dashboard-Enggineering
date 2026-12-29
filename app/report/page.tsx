import Link from "next/link";
import { Suspense } from "react";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import type { AuthContext } from "@/lib/types/auth";
import { getReportEntry, listReportCatalog, runReport, type ReportCatalogItem } from "@/lib/reports/registry";
import { defaultReportRange, parseReportQuery } from "@/lib/reports/schemas";
import { todayJakarta } from "@/lib/reports/period";
import type { ReportFilters, ReportResult } from "@/lib/reports/types";
import { ReportError } from "@/lib/reports/runner";
import ReportFilterBar from "@/app/report/report-filters";
import { getReportOptions } from "@/app/report/page-data";
import { filtersToSearchParams, formatGeneratedAt, formatMetricValue, scopeLabel, statusLabel } from "@/app/report/format";
import { DataTable, SeriesChart } from "@/app/report/report-charts";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

const CATEGORY_LABELS: Record<ReportCatalogItem["category"], string> = {
  assets: "Aset",
  "work-requests": "Work Request",
  "work-orders": "Work Order",
  maintenance: "Maintenance",
  cost: "Biaya",
  performance: "Kinerja",
  inventory: "Inventory",
};

function toUrlParams(sp: SearchParams, defaults: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (key === "key") continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value !== undefined) {
      params.set(key, value);
    }
  }
  for (const [key, value] of Object.entries(defaults)) {
    if (!params.has(key)) params.set(key, value);
  }
  return params;
}

export default async function ReportPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "report:read") && !hasPermission(auth, "report:read-self")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka modul laporan."
      />
    );
  }
  const sp = await searchParams;
  const catalog = listReportCatalog(auth);
  const requestedKey = typeof sp.key === "string" ? sp.key : undefined;
  const selected = catalog.find((item) => item.key === requestedKey) ?? catalog[0];

  if (!selected) {
    return (
      <main id="main-content" className="asset-page rp-page">
        <div className="page-heading asset-page-header">
          <div>
            <h1>Report &amp; Analytics</h1>
            <p>Laporan read-only dari data modul yang Anda miliki aksesnya.</p>
          </div>
        </div>
        <div className="rp-empty">
          <strong>Tidak ada laporan yang tersedia untuk peran Anda</strong>
          <p>Hubungi administrator bila Anda memerlukan akses laporan.</p>
        </div>
      </main>
    );
  }

  const entry = getReportEntry(selected.key)!;
  const today = todayJakarta();
  const range = defaultReportRange(today);
  const params = toUrlParams(sp, {
    from: range.from,
    to: range.to,
    buildingId: "ALL",
    bucket: "month",
  });

  const parsed = parseReportQuery(entry.input, params);
  const [options] = await Promise.all([getReportOptions(auth)]);
  const canExport = hasPermission(auth, "report:export");
  const catalogHref = (item: ReportCatalogItem) => {
    const query = new URLSearchParams();
    const keys = ["from", "to", "buildingId", "bucket"];
    keys.push(
      ...(item.category === "inventory"
        ? ["typeId", "partId", "partCategory"]
        : ["floorId", "categoryId", "typeId"]),
    );
    for (const keyName of keys) {
      const value = sp[keyName];
      if (typeof value === "string" && value !== "") query.set(keyName, value);
    }
    query.set("key", item.key);
    return `/report?${query.toString()}`;
  };

  return (
    <main id="main-content" className="asset-page rp-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Report &amp; Analytics</span> / <span aria-current="page">{selected.title}</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Report &amp; Analytics</h1>
          <p>Laporan read-only sesuai scope gedung dan izin modul Anda. Semua waktu memakai WIB.</p>
        </div>
      </div>

      <nav className="rp-catalog no-print" aria-label="Katalog laporan">
        {catalog.map((item) => (
          <Link
            key={item.key}
            href={catalogHref(item)}
            className={`rp-catalog-card${item.key === selected.key ? " rp-catalog-active" : ""}`}
            aria-current={item.key === selected.key ? "page" : undefined}
          >
            <span className="rp-catalog-cat">{CATEGORY_LABELS[item.category]}</span>
            <strong>{item.title}</strong>
            <small>{item.description}</small>
            {item.sensitive ? <span className="rp-sensitive">Sensitif · diaudit</span> : null}
          </Link>
        ))}
      </nav>

      {!parsed.ok ? (
        <div className="alert alert-error" role="alert">
          {parsed.message}
          <div>
            <Link href={`/report?key=${encodeURIComponent(selected.key)}`} className="secondary-button">
              Reset filter
            </Link>
          </div>
        </div>
      ) : (
        <>
          <ReportFilterBar
            reportKey={selected.key}
            filters={parsed.filters}
            options={options}
            mode={selected.category === "inventory" ? "inventory" : "asset"}
            showCostOptions={selected.key === "cost"}
            showRepeatOptions={selected.key === "repeat-failures"}
          />
          <Suspense
            key={params.toString()}
            fallback={<div className="asset-panel rp-loading">Memuat laporan…</div>}
          >
            <ReportResultPanel
              auth={auth}
              reportKey={selected.key}
              filters={parsed.filters}
              canExport={canExport}
            />
          </Suspense>
        </>
      )}

      <section className="asset-panel rp-definitions no-print">
        <h2>Catatan &amp; definisi</h2>
        <p className="rp-note">
          Laporan ini hanya membaca data. Tidak ada laporan builder, scheduled report, export XLSX/PDF,
          atau riwayat export; export tersedia dalam CSV dari tabel pertama. Nilai &quot;N/A&quot; berarti
          pembagi nol/tidak terdefinisi, bukan nol. &quot;—&quot; berarti data tidak diisi.
        </p>
        <p className="rp-note">
          Cakupan data: {scopeLabel(auth.globalBuildingScope ? "ALL" : auth.role === "TECHNICIAN" ? "OWN" : "BUILDINGS", auth.globalBuildingScope ? options.buildings.length : auth.buildingIds.length)}.
          Periode maksimal 366 hari.
        </p>
        {hasPermission(auth, "audit.view") ? (
          <p className="rp-note">
            <Link href="/users/audit" className="secondary-button">
              Buka Log Audit
            </Link>
          </p>
        ) : null}
      </section>
    </main>
  );
}

async function ReportResultPanel({
  auth,
  reportKey,
  filters,
  canExport,
}: {
  auth: AuthContext;
  reportKey: string;
  filters: ReportFilters;
  canExport: boolean;
}) {
  let result: ReportResult | null = null;
  let error: ReportError | null = null;
  try {
    result = await runReport(reportKey, auth, filters);
  } catch (caught) {
    error =
      caught instanceof ReportError
        ? caught
        : new ReportError("INVALID_INPUT", "Gagal memuat laporan");
  }

  if (error || !result) {
    return (
      <div className="alert alert-error" role="alert">
        {error?.message ?? "Gagal memuat laporan."} ({error?.code ?? "ERROR"})
      </div>
    );
  }

  const exportParams = filtersToSearchParams(filters);
  const reportTitle = getReportEntry(reportKey)?.title ?? reportKey;
  return (
    <>
      <div className="rp-result-head">
        <div>
          <h2>{reportTitle}</h2>
          <p className="rp-meta">
            Dibuat pada {formatGeneratedAt(result.meta.generatedAt)} · versi definisi {result.meta.definitionVersion} ·{" "}
            {result.meta.period.from} s.d. {result.meta.period.to}
          </p>
        </div>
        {canExport && result.data.tables.length > 0 ? (
          <a
            href={`/api/reports/${encodeURIComponent(reportKey)}/export?${exportParams.toString()}`}
            className="secondary-button"
          >
            Export CSV
          </a>
        ) : null}
      </div>

      <section className="kpi-grid rp-kpi-grid" aria-label="Ringkasan metrik">
        {result.data.summary.map((metric) => (
          <div className="kpi-card" key={metric.key} title={metric.hint ?? statusLabel(metric)}>
            <span>{metric.label}</span>
            <strong className={metric.value === null || metric.state === "undefined" ? "rp-na" : undefined}>
              {formatMetricValue(metric)}
            </strong>
            <small>
              {metric.state === "undefined"
                ? "Tidak terdefinisi (pembagi nol)"
                : metric.hint ?? statusLabel(metric)}
            </small>
          </div>
        ))}
      </section>

      {result.data.series && result.data.series.length > 0 ? (
        <section className="asset-panel rp-chart-panel">
          <h2>Tren periode</h2>
          <SeriesChart series={result.data.series} />
        </section>
      ) : null}

      {result.data.tables.length > 0 ? (
        result.data.tables.map((table) => <DataTable key={table.name} table={table} />)
      ) : (
        <div className="rp-empty">
          <strong>Belum ada tabel data</strong>
          <p>Laporan ini tidak menghasilkan baris pada filter terpilih.</p>
        </div>
      )}

      {result.meta.notes.length > 0 ? (
        <section className="asset-panel rp-definitions">
          <h2>Catatan interpretasi</h2>
          <ul>
            {result.meta.notes.map((note, index) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {Object.keys(result.meta.definitions).length > 0 ? (
        <section className="asset-panel rp-definitions">
          <h2>Definisi metrik</h2>
          <dl className="rp-def-list">
            {Object.entries(result.meta.definitions).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="rp-note">
            Zona waktu: {result.meta.timezone} · Cakupan: {scopeLabel(result.meta.scope.kind, result.meta.scope.buildingCount)}.
          </p>
        </section>
      ) : null}
    </>
  );
}
