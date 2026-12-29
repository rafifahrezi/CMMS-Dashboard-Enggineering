import Link from "next/link";
import type { ReportFilters } from "@/lib/reports/types";
import { addDays, todayJakarta } from "@/lib/reports/period";
import { defaultReportRange, previousMonthRange } from "@/lib/reports/schemas";
import { filtersToSearchParams } from "./format";

export type FilterOption = { id: number; label: string };

export type ReportFilterOptions = {
  buildings: FilterOption[];
  floors: (FilterOption & { buildingId: number })[];
  categories: FilterOption[];
  types: FilterOption[];
};

type Props = {
  reportKey: string;
  filters: ReportFilters;
  options: ReportFilterOptions;
  mode: "asset" | "inventory" | "basic";
  showCostOptions?: boolean;
  showRepeatOptions?: boolean;
};

function quarterStart(today: string): string {
  const [y, m] = today.split("-").map(Number);
  const startMonth = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${String(startMonth).padStart(2, "0")}-01`;
}

function presetLinks(reportKey: string, filters: ReportFilters) {
  const today = todayJakarta();
  const current = defaultReportRange(today);
  const prev = previousMonthRange(today);
  const last30 = { from: addDays(today, -29), to: today };
  const quarter = { from: quarterStart(today), to: today };
  const build = (range: { from: string; to: string }) => {
    const params = filtersToSearchParams({ ...filters, ...range });
    params.set("key", reportKey);
    return params.toString();
  };
  return [
    { label: "Bulan ini", query: build(current) },
    { label: "Bulan lalu", query: build(prev) },
    { label: "30 hari", query: build(last30) },
    { label: "Kuartal ini", query: build(quarter) },
  ];
}

export default function ReportFilters({
  reportKey,
  filters,
  options,
  mode,
  showCostOptions,
  showRepeatOptions,
}: Props) {
  const visibleFloors =
    typeof filters.buildingId === "number"
      ? options.floors.filter((floor) => floor.buildingId === filters.buildingId)
      : options.floors;

  return (
    <section className="asset-panel rp-filter-panel no-print" aria-label="Filter laporan">
      <div className="rp-presets">
        <span className="rp-presets-label">Periode cepat</span>
        {presetLinks(reportKey, filters).map((preset) => (
          <Link key={preset.label} href={`/report?${preset.query}`} className="rp-preset-link">
            {preset.label}
          </Link>
        ))}
      </div>
      <form action="/report" method="get" className="rp-filter-form">
        <input type="hidden" name="key" value={reportKey} />
        <div className="form-field">
          <label htmlFor="rp-from">Dari tanggal (WIB)</label>
          <input id="rp-from" name="from" type="date" required defaultValue={filters.from} />
        </div>
        <div className="form-field">
          <label htmlFor="rp-to">Sampai tanggal (WIB)</label>
          <input id="rp-to" name="to" type="date" required defaultValue={filters.to} />
        </div>
        <div className="form-field">
          <label htmlFor="rp-building">Gedung</label>
          <select id="rp-building" name="buildingId" defaultValue={String(filters.buildingId)}>
            <option value="ALL">Semua gedung saya</option>
            {options.buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="rp-bucket">Pengelompokan</label>
          <select id="rp-bucket" name="bucket" defaultValue={filters.bucket}>
            <option value="day">Harian</option>
            <option value="week">Mingguan</option>
            <option value="month">Bulanan</option>
          </select>
        </div>
        {mode === "asset" ? (
          <>
            <div className="form-field">
              <label htmlFor="rp-floor">Lantai</label>
              <select id="rp-floor" name="floorId" defaultValue={filters.floorId ?? ""}>
                <option value="">Semua lantai</option>
                {visibleFloors.map((floor) => (
                  <option key={floor.id} value={floor.id}>
                    {floor.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="rp-category">Kategori aset</label>
              <select id="rp-category" name="categoryId" defaultValue={filters.categoryId ?? ""}>
                <option value="">Semua kategori</option>
                {options.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="rp-type">Tipe peralatan</label>
              <select id="rp-type" name="typeId" defaultValue={filters.typeId ?? ""}>
                <option value="">Semua tipe</option>
                {options.types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : null}
        {mode === "inventory" ? (
          <>
            <div className="form-field">
              <label htmlFor="rp-part-category">Kategori part</label>
              <input
                id="rp-part-category"
                name="partCategory"
                maxLength={80}
                defaultValue={filters.partCategory ?? ""}
                placeholder="mis. Bearing"
              />
            </div>
            <div className="form-field">
              <label htmlFor="rp-type-inv">Tipe peralatan terkait</label>
              <select id="rp-type-inv" name="typeId" defaultValue={filters.typeId ?? ""}>
                <option value="">Semua tipe</option>
                {options.types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : null}
        {showCostOptions ? (
          <div className="form-field">
            <label htmlFor="rp-top">Top aset (1–100)</label>
            <input id="rp-top" name="top" type="number" min={1} max={100} defaultValue={filters.top ?? 20} />
          </div>
        ) : null}
        {showRepeatOptions ? (
          <div className="form-field">
            <label htmlFor="rp-min-count">Ambang minimum (2–20)</label>
            <input
              id="rp-min-count"
              name="minCount"
              type="number"
              min={2}
              max={20}
              defaultValue={filters.minCount ?? 3}
            />
          </div>
        ) : null}
        <div className="rp-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan filter
          </button>
          <Link href={`/report?key=${encodeURIComponent(reportKey)}`} className="secondary-button">
            Reset
          </Link>
        </div>
      </form>
      <p className="rp-note">
        Periode maksimal 366 hari. Filter lantai membutuhkan gedung tertentu dan harus milik gedung tersebut.
      </p>
    </section>
  );
}
