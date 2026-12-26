import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PM_PRIORITY_LABELS,
  PM_SCHEDULE_STATUS_LABELS,
  parsePmDate,
} from "@/lib/pm/rules";
import { lookupMasterData } from "@/lib/master/service";
import { parsePmScheduleListQuery } from "@/lib/pm/schemas";
import { calendarSchedules } from "@/lib/pm/service";
import { getEquipmentFamilyOptions } from "@/lib/pm/page-data";
import MaintenanceTabs from "../maintenance-tabs";
import { formatDate, priorityClass, scheduleStatusClass } from "../formatters";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function wibDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDays(dateStr: string, days: number): string {
  return wibDate(new Date(parsePmDate(dateStr).getTime() + days * DAY_MS));
}

function dayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function monthShift(dateStr: string, delta: number): string {
  const [y, m] = dateStr.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(parsePmDate(value).getTime());
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MaintenanceCalendarPage({ searchParams }: PageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka kalender Maintenance."
      />
    );
  }
  const raw = await searchParams;
  const viewRaw = firstParam(raw.view);
  const view = viewRaw === "day" || viewRaw === "week" ? viewRaw : "month";
  const today = wibDate(new Date());
  const dateRaw = firstParam(raw.date);
  const date = dateRaw && isValidDate(dateRaw) ? dateRaw : today;

  let gridStart = date;
  let gridEnd = date;
  let title = formatDate(parsePmDate(date).toISOString());
  let prevDate = date;
  let nextDate = date;

  if (view === "month") {
    const monthFirst = `${date.slice(0, 7)}-01`;
    const offset = (dayOfWeek(monthFirst) + 6) % 7;
    gridStart = addDays(monthFirst, -offset);
    gridEnd = addDays(gridStart, 41);
    prevDate = monthShift(date, -1);
    nextDate = monthShift(date, 1);
    title = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      month: "long",
      year: "numeric",
    }).format(parsePmDate(monthFirst));
  } else if (view === "week") {
    const offset = (dayOfWeek(date) + 6) % 7;
    gridStart = addDays(date, -offset);
    gridEnd = addDays(gridStart, 6);
    prevDate = addDays(date, -7);
    nextDate = addDays(date, 7);
    title = `${formatDate(parsePmDate(gridStart).toISOString())} – ${formatDate(
      parsePmDate(gridEnd).toISOString(),
    )}`;
  } else {
    gridStart = date;
    gridEnd = date;
    prevDate = addDays(date, -1);
    nextDate = addDays(date, 1);
  }

  const filterParams = new URLSearchParams();
  const buildingRaw = firstParam(raw.buildingId);
  const familyRaw = firstParam(raw.family);
  if (buildingRaw) filterParams.set("buildingId", buildingRaw);
  if (familyRaw) filterParams.set("family", familyRaw);
  const parsedFilters = parsePmScheduleListQuery(filterParams);
  const activeBuildingId = parsedFilters.ok ? parsedFilters.filters.buildingId : undefined;
  const activeFamily = parsedFilters.ok ? parsedFilters.filters.family : undefined;

  const [result, buildingsResult, families] = await Promise.all([
    parsedFilters.ok
      ? calendarSchedules(auth, { ...parsedFilters.filters, from: gridStart, to: gridEnd })
      : Promise.resolve({ ok: false as const, code: "INVALID_INPUT" as const }),
    lookupMasterData(auth, "buildings"),
    getEquipmentFamilyOptions(),
  ]);
  const rows = result.ok ? result.data : [];
  const buildings = buildingsResult.ok ? buildingsResult.data : [];

  const byDay = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = wibDate(new Date(row.nextDue));
    const current = byDay.get(key) ?? [];
    current.push(row);
    byDay.set(key, current);
  }

  function calendarHref(nextView: string, nextDate: string) {
    const params = new URLSearchParams({ view: nextView, date: nextDate });
    if (activeBuildingId) params.set("buildingId", String(activeBuildingId));
    if (activeFamily) params.set("family", activeFamily);
    return `/maintenance/calendar?${params.toString()}`;
  }

  const days: string[] = [];
  if (view === "month") {
    for (let i = 0; i < 42; i += 1) days.push(addDays(gridStart, i));
  } else if (view === "week") {
    for (let i = 0; i < 7; i += 1) days.push(addDays(gridStart, i));
  } else {
    days.push(date);
  }

  const dayNames = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> / <span aria-current="page">Calendar</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Maintenance Calendar</h1>
          <p>Visualisasi jadwal maintenance berdasarkan due date (WIB).</p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          <Link href={calendarHref(view, prevDate)} className="secondary-button" aria-label="Periode sebelumnya">
            ←
          </Link>
          <Link href={calendarHref(view, today)} className="secondary-button">
            Hari Ini
          </Link>
          <Link href={calendarHref(view, nextDate)} className="secondary-button" aria-label="Periode berikutnya">
            →
          </Link>
        </div>
      </div>

      <MaintenanceTabs />

      <div className="pm-calendar-head">
        <div className="wr-view-tabs" role="tablist" aria-label="Tampilan kalender">
          {(["day", "week", "month"] as const).map((item) => (
            <Link
              key={item}
              href={calendarHref(item, date)}
              className={`wr-view-tab ${view === item ? "active" : ""}`}
              aria-current={view === item ? "page" : undefined}
            >
              {item === "day" ? "Hari" : item === "week" ? "Minggu" : "Bulan"}
            </Link>
          ))}
        </div>
        <h2 className="pm-calendar-title">{title}</h2>
        <span className="form-hint">{rows.length} jadwal dalam periode</span>
      </div>

      <form method="get" action="/maintenance/calendar" className="wr-filter-bar">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="date" value={date} />
        <div className="form-field">
          <label htmlFor="pm-cal-building">Gedung</label>
          <select
            id="pm-cal-building"
            name="buildingId"
            defaultValue={activeBuildingId ?? ""}
          >
            <option value="">Semua gedung</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-cal-family">Family</label>
          <select id="pm-cal-family" name="family" defaultValue={activeFamily ?? ""}>
            <option value="">Semua family</option>
            {families.map((family) => (
              <option key={family} value={family}>
                {family}
              </option>
            ))}
          </select>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan Filter
          </button>
          <Link href={calendarHref(view, date)} className="secondary-button">
            Reset
          </Link>
        </div>
      </form>

      {!result.ok && (
        <div className="alert alert-error" role="alert">
          Parameter filter tidak valid atau gagal memuat kalender.
        </div>
      )}

      {view === "month" ? (
        <div className="asset-panel wr-panel">
          <div className="pm-calendar-grid">
            {dayNames.map((name) => (
              <div key={name} className="pm-calendar-dayname">
                {name}
              </div>
            ))}
            {days.map((day) => {
              const items = byDay.get(day) ?? [];
              const isToday = day === today;
              const inMonth = day.slice(0, 7) === date.slice(0, 7);
              return (
                <div
                  key={day}
                  className={`pm-calendar-cell ${isToday ? "pm-calendar-today" : ""} ${
                    inMonth ? "" : "pm-calendar-outside"
                  }`}
                >
                  <div className="pm-calendar-date">
                    <Link href={calendarHref("day", day)}>{Number(day.slice(8, 10))}</Link>
                  </div>
                  <div className="pm-calendar-items">
                    {items.map((row) => (
                      <Link
                        key={row.id}
                        href={`/maintenance/schedules/${row.id}`}
                        className={`pm-calendar-chip ${scheduleStatusClass(row.status)}`}
                        title={`${row.scheduleNumber} ${row.template.name} · ${row.asset.name}`}
                      >
                        <strong>{row.scheduleNumber}</strong> {row.template.name}
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="pm-calendar-list">
          {days.map((day) => {
            const items = byDay.get(day) ?? [];
            return (
              <div key={day} className="asset-panel">
                <div className="pm-panel-head">
                  <div>
                    <h3>
                      {formatDate(parsePmDate(day).toISOString())}
                      {day === today ? " · Hari Ini" : ""}
                    </h3>
                    <p>{items.length} jadwal</p>
                  </div>
                </div>
                {items.length === 0 ? (
                  <p className="form-hint">Tidak ada jadwal.</p>
                ) : (
                  <div className="wr-table-wrap">
                    <table className="asset-table pm-table">
                      <thead>
                        <tr>
                          <th>Schedule</th>
                          <th>Template</th>
                          <th>Asset / Building</th>
                          <th>Priority</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <span className="wr-number">{row.scheduleNumber}</span>
                            </td>
                            <td>
                              <strong>{row.template.name}</strong>
                              <small>
                                {row.template.code} v{row.template.version}
                              </small>
                            </td>
                            <td>
                              {row.asset.code} — {row.asset.name}
                              <small>{row.building.name}</small>
                            </td>
                            <td>
                              <span className={priorityClass(row.priority)}>
                                {PM_PRIORITY_LABELS[row.priority]}
                              </span>
                            </td>
                            <td>
                              <span className={scheduleStatusClass(row.status)}>
                                {PM_SCHEDULE_STATUS_LABELS[row.status]}
                              </span>
                            </td>
                            <td>
                              <Link
                                href={`/maintenance/schedules/${row.id}`}
                                className="secondary-button wr-detail-link"
                              >
                                Detail
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
