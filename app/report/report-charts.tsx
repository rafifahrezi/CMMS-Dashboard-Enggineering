import type { ReportSeries, ReportTable } from "@/lib/reports/types";
import { formatCell } from "./format";

const SERIES_CLASS = ["rp-series-1", "rp-series-2", "rp-series-3"];

function tickLabel(label: string, index: number, total: number): string {
  if (total <= 8) return label;
  const step = Math.ceil(total / 6);
  return index % step === 0 || index === total - 1 ? label : "";
}

export function SeriesChart({ series }: { series: ReportSeries[] }) {
  if (series.length === 0) return null;
  const points = series[0].points;
  const width = 720;
  const height = 240;
  const padLeft = 48;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const maxValue = Math.max(
    1,
    ...series.flatMap((s) => s.points.map((p) => p.value ?? 0)),
  );
  const count = Math.max(1, points.length);
  const slot = plotW / count;
  const xFor = (index: number) => padLeft + slot * index + slot / 2;
  const yFor = (value: number) => padTop + plotH - (value / maxValue) * plotH;
  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxValue * f));
  const unit = series[0].unit;
  const barSeries = series.filter((s) => s.chart === "bar");
  const barIndex = (key: string) => barSeries.findIndex((s) => s.key === key);
  const barGap = 2;
  const barWidth = Math.max(1, Math.min(24, (slot * 0.7 - barGap * Math.max(0, barSeries.length - 1)) / Math.max(1, barSeries.length)));

  return (
    <figure className="rp-chart">
      <div className="rp-chart-legend" aria-label="Legenda grafik">
        {series.map((s, index) => (
          <span key={s.key} className={`rp-legend-item ${SERIES_CLASS[index % 3]}`}>
            <i aria-hidden="true" /> {s.name}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Grafik ${series.map((s) => s.name).join(", ")} (${unit})`}
        className="rp-chart-svg"
      >
        {gridValues.map((value) => (
          <g key={value}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={yFor(value)}
              y2={yFor(value)}
              className="rp-chart-grid"
            />
            <text x={padLeft - 8} y={yFor(value) + 4} textAnchor="end" className="rp-chart-axis">
              {value.toLocaleString("id-ID")}
            </text>
          </g>
        ))}
        {series.map((s, seriesIndex) => {
          const mod = seriesIndex % 3;
          if (s.chart === "bar") {
            const idx = barIndex(s.key);
            const groupW = barSeries.length * barWidth + barGap * Math.max(0, barSeries.length - 1);
            return (
              <g key={s.key} className={`rp-fill-${mod + 1}`}>
                {s.points.map((point, index) => {
                  const value = point.value;
                  if (value === null) return null;
                  const x = xFor(index) - groupW / 2 + idx * (barWidth + barGap);
                  const y = yFor(value);
                  return (
                    <rect
                      key={index}
                      x={Math.max(padLeft, x)}
                      y={y}
                      width={barWidth}
                      height={Math.max(0, padTop + plotH - y)}
                      rx={2}
                      className="rp-chart-bar"
                    >
                      <title>{`${s.name} · ${point.label}: ${value.toLocaleString("id-ID")} ${unit}`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          }
          const segments: string[] = [];
          let open = false;
          s.points.forEach((point, index) => {
            if (point.value === null) {
              open = false;
              return;
            }
            const cmd = open ? "L" : "M";
            segments.push(`${cmd} ${xFor(index).toFixed(1)} ${yFor(point.value).toFixed(1)}`);
            open = true;
          });
          return (
            <g key={s.key} className={`rp-stroke-${mod + 1}`}>
              <path d={segments.join(" ")} className="rp-chart-line" fill="none" />
              {s.points.map((point, index) =>
                point.value === null ? null : (
                  <circle key={index} cx={xFor(index)} cy={yFor(point.value)} r={3} className="rp-chart-point">
                    <title>{`${s.name} · ${point.label}: ${point.value.toLocaleString("id-ID")} ${unit}`}</title>
                  </circle>
                ),
              )}
            </g>
          );
        })}
        {points.map((point, index) => {
          const label = tickLabel(point.label, index, points.length);
          if (!label) return null;
          return (
            <text key={`${point.label}-${index}`} x={xFor(index)} y={height - 12} textAnchor="middle" className="rp-chart-axis">
              {label}
            </text>
          );
        })}
      </svg>
      <details className="rp-chart-data">
        <summary>Lihat data tabular</summary>
        <div className="table-wrap">
          <table className="data-table rp-table">
            <thead>
              <tr>
                <th scope="col">Periode</th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="rp-numeric">
                    {s.name} ({s.unit})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((point, index) => (
                <tr key={`${point.label}-${index}`}>
                  <td>{point.label}</td>
                  {series.map((s) => (
                    <td key={s.key} className="rp-numeric">
                      {s.points[index]?.value === null || s.points[index]?.value === undefined
                        ? "N/A"
                        : s.points[index].value!.toLocaleString("id-ID")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export function DataTable({ table }: { table: ReportTable }) {
  return (
    <section className="asset-panel rp-table-panel" aria-labelledby={`rp-table-${table.name}`}>
      <div className="rp-panel-head">
        <h2 id={`rp-table-${table.name}`}>{table.title}</h2>
        {table.total !== undefined && (
          <span className="rp-meta">Total: {table.total.toLocaleString("id-ID")}</span>
        )}
      </div>
      {table.rows.length === 0 ? (
        <div className="rp-empty">
          <strong>Belum ada data pada periode ini</strong>
          <p>Coba perluas periode atau ubah filter gedung/lokasi.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table rp-table">
            <thead>
              <tr>
                {table.columns.map((column) => (
                  <th key={column.key} scope="col" className={column.numeric ? "rp-numeric" : undefined}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {table.columns.map((column) => (
                    <td key={column.key} className={column.numeric ? "rp-numeric" : undefined}>
                      {formatCell(row[column.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {table.truncated && (
        <p className="rp-note">Ditampilkan terbatas; persempit filter untuk melihat seluruh baris.</p>
      )}
    </section>
  );
}
