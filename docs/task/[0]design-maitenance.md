# Engineer.PU — CMMS Dashboard
## Professional UI/UX Design Specification

**Project:** Engineer.PU  
**Module:** Maintenance Management  
**Product:** Computerized Maintenance Management System (CMMS)  
**Document Type:** UI/UX Design Specification  
**Status:** Design Implementation Guideline

---

# 1. Design Objective

Develop a professional, enterprise-grade Maintenance Management Dashboard for Engineer.PU.

The interface must support engineering and facility management teams in monitoring, planning, coordinating, and controlling maintenance activities across buildings, facilities, and engineering assets.

The dashboard must prioritize:

- Operational visibility.
- Information hierarchy.
- Data clarity.
- Workflow efficiency.
- Maintenance status monitoring.
- Role-based user experience.
- Consistent interaction patterns.
- Responsive usability.
- Accessibility.
- Enterprise application consistency.

The design must not look like a generic admin template or a marketing website.

It should feel like a dedicated engineering operations platform used by facility managers, maintenance supervisors, engineers, and technicians.

## Core Design Principles

1. **Operational First** — prioritize actionable maintenance information.
2. **Data Driven** — visualize real system data, never fabricated metrics.
3. **Clear Hierarchy** — distinguish critical alerts, KPIs, schedules, and historical records.
4. **Progressive Disclosure** — show essential information first and expose advanced details when needed.
5. **Consistent Interaction** — reuse familiar patterns across all Maintenance pages.
6. **Permission Aware** — only display actions the current user is authorized to perform.
7. **Traceable Operations** — make maintenance plans, schedules, and Work Orders easy to trace.
8. **Responsive by Design** — maintain usability across desktop, tablet, and mobile.

---

# 2. Application Design Direction

## 2.1 Visual Identity

Use a modern enterprise engineering dashboard aesthetic.

Visual characteristics:

- Clean and structured layouts.
- Neutral background surfaces.
- Strong typographic hierarchy.
- Subtle borders.
- Restrained shadows.
- Compact but readable data presentation.
- Minimal decorative elements.
- Consistent spacing.
- Functional status colors.
- Clear iconography.

Avoid:

- Excessive gradients.
- Excessive rounded cards.
- Oversized KPI cards.
- Unnecessary illustrations.
- Decorative charts without operational value.
- Excessive animations.
- Excessive use of saturated colors.
- Inconsistent component styling.

## 2.2 Color System

Use semantic design tokens instead of hardcoding colors throughout components.

| Token | Suggested Color | Usage |
|---|---|---|
| Primary | Navy / Deep Blue | Primary actions, navigation, focus |
| Primary Hover | Dark Blue | Hover and active states |
| Background | Slate 50 | Main application background |
| Surface | White | Cards, tables, dialogs |
| Border | Slate 200 | Dividers and component boundaries |
| Text Primary | Slate 900 | Headings and primary content |
| Text Secondary | Slate 600 | Supporting information |
| Text Muted | Slate 500 | Metadata and helper text |
| Success | Green | Active, completed, healthy |
| Warning | Amber | Due soon, pending, attention |
| Danger | Red | Overdue, critical, failed |
| Info | Blue | Informational and scheduled |
| Neutral | Slate | Draft, inactive, archived |

### Semantic Status Colors

Status color must always communicate meaning consistently.

| Status | Color |
|---|---|
| Active | Green |
| Approved | Green |
| Completed | Green |
| Scheduled | Blue |
| Due | Amber |
| Pending Approval | Amber |
| Suspended | Orange |
| Overdue | Red |
| Missed | Red |
| Rejected | Red |
| Cancelled | Slate |
| Draft | Slate |
| Archived | Slate |

Do not rely on color alone. Every status indicator must include readable text or an accessible label.

## 2.3 Typography

Use the existing project font if one is already configured.

Otherwise, use a clean sans-serif typeface such as Inter.

Recommended hierarchy:

| Element | Style |
|---|---|
| Page Title | 24–28px / Semibold |
| Section Heading | 16–18px / Semibold |
| Card Title | 14–15px / Medium |
| Body | 14px / Regular |
| Table Content | 13–14px / Regular |
| Metadata | 12px / Regular |
| KPI Value | 26–32px / Semibold |
| Button | 13–14px / Medium |

Use consistent typography across all Maintenance Management pages.

## 2.4 Spacing and Shape

Recommended spacing system:

- Base spacing: 4px.
- Common spacing: 8px, 12px, 16px, 20px, 24px.
- Section spacing: 24px–32px.
- Card padding: 16px–20px.
- Input height: 40px.
- Standard button height: 36px–40px.
- Border radius: 6px–10px.

Use subtle borders and restrained elevation.

Avoid excessive card nesting.

---

# 3. Application Layout

## 3.1 Main Application Shell

Preserve the existing application shell and navigation architecture.

The Maintenance module must integrate into the existing Engineer.PU layout.

### Desktop Layout

Use a three-part application structure:

1. Sidebar navigation.
2. Top application header.
3. Main content area.

Recommended layout:

```text
+----------------------------------------------------------+
| Sidebar       | Top Header                               |
|               |------------------------------------------|
| Engineer.PU   | Breadcrumbs / User / Notifications       |
|               |------------------------------------------|
| Dashboard     |                                          |
| Assets        | Page Title                 Primary Action|
| Maintenance   | Description                              |
| Work Orders   |                                          |
| Inventory     | KPI / Summary                            |
| Reports       |                                          |
|               | Tables / Calendar / Charts               |
|               |                                          |
+----------------------------------------------------------+
```

### Sidebar

Requirements:

- Preserve existing sidebar implementation.
- Display Maintenance only when the user has effective `maintenance:read` permission or the project's equivalent.
- Use consistent iconography.
- Highlight the current active route.
- Support collapsed and expanded states if already supported.
- Support mobile drawer navigation.
- Avoid duplicate Maintenance menu entries.

### Top Header

Include:

- Breadcrumb navigation.
- Current building or scope indicator when applicable.
- Notification entry point if supported.
- User profile menu.
- Role or designation where useful.

Do not display unauthorized building or asset information.

### Main Content

Requirements:

- Consistent maximum content width based on the existing application.
- Responsive page padding.
- Clear page title and supporting description.
- Consistent section spacing.
- Avoid unnecessary horizontal scrolling.

---

# 4. Maintenance Information Architecture

Organize the Maintenance Management module into the following navigation structure.

```text
Maintenance
│
├── Overview
│
├── Maintenance Plans
│
├── Schedules
│
├── Calendar
│
├── Checklist Templates
│
├── Maintenance History
│
└── Compliance & Reliability
```

## Navigation Descriptions

### Overview

Operational summary, maintenance KPIs, alerts, upcoming activities, and recent maintenance activity.

### Maintenance Plans

Manage preventive maintenance strategies, frequencies, assets, responsibilities, and lifecycle.

### Schedules

Monitor generated maintenance occurrences, due dates, postponements, missed activities, and Work Order generation.

### Calendar

Visualize maintenance activities by day, week, and month.

### Checklist Templates

Manage checklist standards, ordered inspection items, and version history.

### Maintenance History

Trace historical maintenance records through their originating plans, schedules, assets, and Work Orders.

### Compliance & Reliability

Monitor preventive maintenance compliance, schedule adherence, backlog, and validated reliability indicators.

---

# 5. Maintenance Overview Dashboard

## 5.1 Page Objective

The Overview page must answer five operational questions:

1. How many maintenance plans are currently active?
2. What maintenance activities are due or overdue?
3. What activities are scheduled next?
4. How well is the maintenance program performing?
5. Which assets do not have active maintenance coverage?

## 5.2 Page Header

Title:

**Maintenance Overview**

Description:

"Monitor maintenance plans, scheduled activities, preventive maintenance compliance, and asset maintenance performance."

Optional contextual information:

- Selected reporting period.
- Building scope.
- Last data refresh.

Primary actions must depend on the current user's permissions.

Example actions:

- Create Maintenance Plan.
- View Schedules.
- Open Calendar.

Do not show unauthorized actions.

## 5.3 KPI Cards

Use compact KPI cards with clear labels, values, and supporting context.

Recommended layout:

```text
+------------------+------------------+------------------+------------------+
| Total Plans      | Active Plans     | Upcoming         | Overdue          |
| 128              | 96               | 18               | 7                |
| Maintenance      | Operational      | Next 30 days     | Requires action  |
+------------------+------------------+------------------+------------------+

+------------------+------------------+------------------+------------------+
| Due Today        | Generated WOs    | Completed        | PM Compliance    |
| 5                | 24               | 42               | 94.2%            |
+------------------+------------------+------------------+------------------+
```

The values above are layout examples only.

Production values must come from actual database records.

### KPI Requirements

- Total Maintenance Plans.
- Active Maintenance Plans.
- Upcoming Maintenance.
- Overdue Maintenance.
- Maintenance Due Today.
- Generated Work Orders.
- Completed Maintenance.
- Preventive Maintenance Compliance.

Each KPI should include:

- Label.
- Actual value.
- Optional comparison period.
- Short explanatory caption.
- Click-through navigation where useful.

Avoid arbitrary trend indicators.

Only display percentage changes when the comparison period and calculation are valid.

## 5.4 Overview Content Sections

Recommended dashboard composition:

### Section A — Maintenance Attention

Display operational alerts:

- Overdue maintenance.
- Maintenance due today.
- Pending plan approvals.
- Plans approaching effective end date.
- Assets without active maintenance plans.

Use clear severity indicators.

Prioritize overdue and critical maintenance.

### Section B — Upcoming Maintenance

Display the next maintenance occurrences.

Columns:

| Column | Description |
|---|---|
| Schedule ID | Unique schedule identifier |
| Maintenance Plan | Originating plan |
| Asset | Related asset |
| Building | Asset location |
| Scheduled Date | Planned maintenance date |
| Priority | Maintenance priority |
| Status | Current schedule status |
| Action | Open detail |

Use a compact table with a "View All" action.

### Section C — Maintenance Performance

Visualizations:

- Preventive vs Corrective Maintenance.
- Maintenance compliance trend.
- Maintenance schedule status distribution.

Use charts only when sufficient actual records are available.

Recommended chart types:

- Donut chart for maintenance type distribution.
- Line chart for compliance trends.
- Horizontal bar chart for schedule status.

### Section D — Recent Maintenance Activity

Show recent operational events:

- Maintenance plan created.
- Plan approved.
- Plan activated.
- Schedule generated.
- Work Order generated.
- Maintenance completed.

Actual execution events must be sourced from authoritative Work Order records.

---

# 6. Maintenance Plans

## 6.1 Page Objective

Provide a centralized workspace for defining and managing maintenance strategies.

## 6.2 Page Header

Title:

**Maintenance Plans**

Description:

"Define maintenance strategies, assign assets, configure frequencies, and manage maintenance plan lifecycles."

Primary action:

**Create Maintenance Plan**

Show only when the user has the relevant permission.

## 6.3 Plan List

Use a professional data table.

Recommended columns:

| Column | Description |
|---|---|
| Plan Code | Unique plan code |
| Plan Name | Maintenance strategy |
| Asset | Related equipment |
| Building | Asset building |
| Maintenance Type | Preventive, Inspection, etc. |
| Frequency | Monthly, Quarterly, etc. |
| Next Due | Next scheduled date |
| Priority | Maintenance priority |
| Owner | Responsible supervisor |
| Status | Plan lifecycle status |
| Actions | Authorized operations |

Features:

- Search.
- Server-side pagination.
- Column sorting.
- Filter by building.
- Filter by asset.
- Filter by maintenance type.
- Filter by frequency.
- Filter by priority.
- Filter by lifecycle status.
- Clear filters.
- Row navigation to detail.
- Permission-aware actions.

Do not implement client-side filtering as an authorization mechanism.

## 6.4 Plan Detail Page

Use a structured detail layout.

### Header

Display:

- Plan Code.
- Plan Name.
- Lifecycle Status.
- Maintenance Type.
- Building / Asset context.
- Responsible Owner.

Actions depend on lifecycle state and permission.

### Detail Tabs

Recommended tabs:

1. Overview.
2. Assets.
3. Schedule Configuration.
4. Responsibilities.
5. Checklist.
6. Tools & Spare Parts.
7. Safety & Instructions.
8. Approval History.
9. Audit History.

### Overview Tab

Display:

- Description.
- Maintenance objective.
- Maintenance type.
- Priority.
- Criticality.
- Effective period.
- Estimated duration.
- Estimated labor.
- Estimated cost, only for authorized users.
- Last maintenance date.
- Next maintenance date.

### Schedule Configuration

Fields:

- Frequency.
- Scheduling method.
- Effective start date.
- Effective end date.
- Lead time.
- Estimated duration.
- Timezone context.

Scheduling methods:

- Fixed Interval.
- Completion Based.

Meter-based and condition-based options must only be shown when their required data infrastructure exists.

### Responsibilities

Fields:

- Responsible Supervisor.
- Responsible Team.
- Assigned maintenance owner.
- Applicable building scope.

### Tools & Spare Parts

Allow configuration of:

- Required tools.
- Spare part references.
- Estimated quantities.
- Notes.

Use existing Inventory and Master Data references.

Do not create duplicate inventory records.

### Safety & Instructions

Provide:

- Maintenance instructions.
- Safety precautions.
- Shutdown requirement.
- Required approvals.
- Supporting documents where supported.

## 6.5 Create/Edit Form

Use a guided multi-section form rather than an excessively long unstructured form.

Suggested sections:

1. Basic Information.
2. Asset & Location.
3. Maintenance Strategy.
4. Frequency & Scheduling.
5. Responsibilities.
6. Checklist & Resources.
7. Safety & Approval.
8. Review & Submit.

Requirements:

- Clear labels.
- Required field indicators.
- Inline validation.
- Helpful descriptions.
- Logical grouping.
- Save as Draft.
- Submit for Approval.
- Review summary before submission.

Do not create a new approval policy through UI assumptions.

---

# 7. Maintenance Schedules

## 7.1 Page Objective

Provide operational visibility into planned maintenance occurrences.

## 7.2 Schedule Overview

Display summary metrics:

- Scheduled.
- Due Today.
- Upcoming.
- Overdue.
- Work Order Generated.
- Completed.
- Missed.

These values must be calculated from actual schedule and Work Order records.

## 7.3 Schedule Table

Recommended columns:

| Column | Description |
|---|---|
| Schedule ID | Unique occurrence |
| Plan | Originating maintenance plan |
| Asset | Related asset |
| Building | Building location |
| Original Date | Original scheduled date |
| Current Date | Current planned date |
| Due Date | Maintenance deadline |
| Work Order | Related WO reference |
| Priority | Maintenance priority |
| Status | Schedule status |
| Actions | Authorized operations |

### Schedule Filters

- Date range.
- Building.
- Asset.
- Maintenance type.
- Supervisor.
- Priority.
- Schedule status.
- Work Order status.

### Schedule Actions

Depending on permission and business rules:

- View Detail.
- Generate Work Order.
- Reschedule.
- Request Postponement.
- Cancel Schedule.

Rescheduling must display:

- Original date.
- New date.
- Reason.
- Actor.
- Timestamp.

The original scheduled date must never disappear from the historical record.

## 7.4 Schedule Detail

Display:

- Schedule identity.
- Originating plan.
- Related asset.
- Current and original scheduled dates.
- Due date.
- Schedule lifecycle.
- Related Work Order.
- Checklist version.
- Assignment information.
- Rescheduling history.
- Audit trail.

Use a timeline for significant schedule transitions.

---

# 8. Maintenance Calendar

## 8.1 Page Objective

Provide a visual overview of maintenance workload across time.

## 8.2 Calendar Views

Support:

- Day.
- Week.
- Month.

Default view:

**Month**

## 8.3 Calendar Header

Include:

- Calendar title.
- Previous / Next navigation.
- Today shortcut.
- Current date range.
- View selector.
- Filter controls.

## 8.4 Calendar Event Design

Each event should display:

- Maintenance plan or asset name.
- Maintenance type.
- Scheduled date/time where applicable.
- Priority.
- Schedule status.

Use compact event chips.

Status colors:

- Blue: Scheduled.
- Amber: Due.
- Red: Overdue.
- Green: Completed.
- Slate: Cancelled.

Never rely on color alone.

## 8.5 Calendar Filters

- Building.
- Asset.
- Maintenance Type.
- Supervisor.
- Status.
- Priority.

All calendar data must be filtered through server-side authorization and resource scope.

## 8.6 Event Detail

Clicking an event should open a side panel or detail dialog containing:

- Schedule information.
- Asset details.
- Originating plan.
- Related Work Order.
- Current status.
- Authorized actions.

Provide direct navigation to the related Work Order.

---

# 9. Checklist Templates

## 9.1 Page Objective

Manage standardized maintenance and inspection checklists.

## 9.2 Checklist Template List

Columns:

| Column | Description |
|---|---|
| Template Code | Unique code |
| Template Name | Template title |
| Equipment Type | Applicable equipment |
| Current Version | Published version |
| Items | Number of checklist items |
| Updated At | Last update |
| Status | Active / Inactive |
| Actions | Authorized actions |

Filters:

- Equipment Type.
- Status.
- Version.
- Search.

## 9.3 Checklist Detail

Display:

- Template information.
- Equipment Type.
- Current version.
- Publication status.
- Ordered checklist items.
- Change history.
- Created By.
- Updated By.

## 9.4 Checklist Item Builder

Support these item types:

- Pass / Fail.
- Numeric Measurement.
- Text Observation.
- Photo Documentation.

Each item may include:

- Item title.
- Instructions.
- Required / Optional.
- Measurement unit.
- Minimum acceptance value.
- Maximum acceptance value.
- Expected observation.
- Safety instruction.

Only configure acceptance limits from approved engineering standards.

## 9.5 Version Management

Use explicit version labels.

Example:

- v1 — Published.
- v2 — Draft.
- v3 — Archived.

This is an illustrative display only.

Rules:

- Published versions are immutable.
- Changes create a new version.
- Generated Work Orders retain their applicable version or immutable snapshot.
- Historical checklist results remain unchanged.

Use a clear version comparison interface where possible.

---

# 10. Maintenance History

## 10.1 Page Objective

Provide a traceable record of historical maintenance activities.

Use Work Order records as the authoritative source for actual execution.

## 10.2 History Table

Recommended columns:

| Column | Description |
|---|---|
| Work Order | Execution reference |
| Maintenance Plan | Originating plan |
| Asset | Related equipment |
| Building | Location |
| Maintenance Type | Type of maintenance |
| Scheduled Date | Original schedule |
| Actual Start | Execution start |
| Completed At | Completion date |
| Technician | Responsible technician |
| Result | Execution result |
| Verification | Verification status |

Features:

- Search.
- Date range.
- Building filter.
- Asset filter.
- Maintenance type filter.
- Technician filter.
- Verification filter.
- Pagination.
- Export, subject to permission.

## 10.3 History Detail

Use a structured record with sections:

1. Work Order Information.
2. Maintenance Plan Reference.
3. Asset Information.
4. Schedule Information.
5. Execution Summary.
6. Checklist Results.
7. Spare Parts Consumption.
8. Labor & Downtime.
9. Findings.
10. Follow-up Recommendations.
11. Verification.
12. Audit History.

Display original schedule dates and actual execution dates separately.

Do not create an independent conflicting execution history.

---

# 11. Compliance & Reliability

## 11.1 Page Objective

Provide a data-driven overview of maintenance effectiveness and asset reliability.

## 11.2 KPI Cards

Recommended metrics:

- PM Compliance.
- PM Completion Rate.
- Overdue Maintenance Rate.
- Schedule Adherence.
- Planned vs Unplanned Maintenance.
- Maintenance Backlog.
- Maintenance Cost.
- Labor Hours.
- Downtime.
- MTBF.
- MTTR.

Only display metrics when their underlying data is available and validated.

## 11.3 Compliance Formula

On-Time PM Compliance:

`On-Time Completed PM / Eligible PM Due × 100%`

The interface must expose the reporting period and metric definition.

Display N/A if the denominator is zero.

Approved postponements, cancellations, and historical due dates must follow documented reporting rules.

## 11.4 Charts

Recommended visualizations:

- Monthly PM Compliance — Line Chart.
- Planned vs Unplanned Maintenance — Donut Chart.
- Maintenance Backlog by Priority — Horizontal Bar Chart.
- Maintenance Status Distribution — Donut Chart.
- Maintenance Cost Trend — Line Chart.
- Asset Maintenance Coverage — Horizontal Bar Chart.

Use chart legends, labels, and tooltips.

Avoid excessive chart density.

## 11.5 Reporting Filters

- Reporting Period.
- Building.
- Asset Category.
- Maintenance Type.
- Priority.
- Responsible Team.

All report queries must enforce server-side scope.

---

# 12. Global Interaction Patterns

## 12.1 Data Tables

Use a consistent table component throughout the module.

Required features:

- Search.
- Filters.
- Sorting.
- Server-side pagination.
- Loading state.
- Empty state.
- Error state.
- Row actions.
- Responsive handling.
- Permission-aware action menus.

Use sticky headers when beneficial.

Do not squeeze every column into small screens.

For mobile, use compact record cards or a controlled horizontal table view.

## 12.2 Forms

Form standards:

- Visible labels.
- Clear validation messages.
- Required field indicators.
- Logical field grouping.
- Accessible keyboard navigation.
- Consistent input sizing.
- Disabled state for unavailable operations.
- Loading state on submission.

Do not use placeholder text as the only field label.

## 12.3 Dialogs and Drawers

Use dialogs for:

- Confirmation.
- Short forms.
- Destructive or sensitive actions.

Use side drawers for:

- Record previews.
- Schedule detail.
- Quick contextual information.

Use full pages for complex creation and editing workflows.

## 12.4 Confirmation

Sensitive actions must require confirmation where appropriate.

Examples:

- Activate Maintenance Plan.
- Suspend Maintenance Plan.
- Archive Maintenance Plan.
- Publish Checklist.
- Cancel Schedule.
- Generate Work Order.

For actions requiring a reason, provide a dedicated input field.

Never hide the consequences of an action.

## 12.5 Toast Notifications

Use concise notifications for:

- Successful save.
- Successful approval.
- Failed operation.
- Permission denied.
- Validation errors.
- Network or server failures.

Do not rely on toast messages alone for important workflow outcomes.

---

# 13. Loading, Empty, Error & Access States

Every Maintenance page must handle all application states.

## Loading

- Use skeleton placeholders.
- Preserve the page layout during loading.
- Avoid unnecessary layout shifts.

## Empty

Examples:

- No maintenance plans found.
- No schedules for the selected period.
- No checklist templates available.
- No maintenance history available.

Provide contextual actions when authorized.

## Error

Display:

- Clear error title.
- Short explanation.
- Retry action where appropriate.

Do not expose stack traces, SQL errors, or sensitive internal information.

## Access Denied

Display a clear permission message.

Do not expose restricted record details.

## Partial Data

When optional information is unavailable, show a neutral placeholder such as "—".

Do not fabricate values.

---

# 14. Role-Based User Experience

The interface must adapt to effective permissions and resource scope.

| Role | UI Experience |
|---|---|
| ADMIN | Global monitoring, audit visibility, authorized corrections, reporting |
| CHIEF | Maintenance strategy, plan approval, activation, standards, compliance |
| BUILDING_MANAGER | Assigned building monitoring, eligible approval, costs, history |
| SUPERVISOR | Plan drafts, scheduling, assignments, team monitoring |
| TECHNICIAN | Assigned activities, instructions, checklist viewing, Work Order navigation |

Requirements:

- Hide unauthorized actions.
- Do not display irrelevant navigation entries.
- Show only accessible records.
- Preserve server-side authorization.
- Do not infer permissions from role labels alone.
- Respect building, team, equipment family, and assignment scope.

Frontend authorization is a presentation layer, not a security boundary.

---

# 15. Responsive Design

## Desktop — 1280px and Above

- Persistent sidebar.
- Multi-column KPI cards.
- Full data tables.
- Multi-section dashboard.
- Expanded filters.
- Full calendar.

## Tablet — 768px to 1279px

- Collapsible sidebar.
- Reduced KPI columns.
- Adaptive table layout.
- Responsive filters.
- Compact calendar.

## Mobile — Below 768px

- Mobile navigation drawer.
- Single-column dashboard.
- Stacked KPI cards.
- Compact record cards.
- Filter drawer.
- Full-screen forms where necessary.
- Touch-friendly controls.
- No accidental horizontal overflow.

Mobile functionality must remain complete for authorized operational workflows.

---

# 16. Accessibility

Follow practical WCAG 2.2 AA principles where applicable.

Requirements:

- Semantic HTML.
- Sufficient color contrast.
- Visible keyboard focus.
- Accessible labels.
- Keyboard-accessible dialogs.
- Clear error associations.
- Descriptive button labels.
- Screen-reader-friendly status indicators.
- Do not communicate status through color alone.
- Respect reduced-motion preferences.

---

# 17. Component Architecture

Reuse the existing design system and component architecture.

Suggested component organization:

```text
components/
└── maintenance/
    ├── layout/
    │   ├── maintenance-page-header.tsx
    │   ├── maintenance-tabs.tsx
    │   └── maintenance-breadcrumb.tsx
    │
    ├── overview/
    │   ├── maintenance-kpi-card.tsx
    │   ├── maintenance-attention.tsx
    │   ├── upcoming-maintenance.tsx
    │   └── maintenance-performance.tsx
    │
    ├── plans/
    │   ├── maintenance-plan-table.tsx
    │   ├── maintenance-plan-form.tsx
    │   ├── maintenance-plan-detail.tsx
    │   └── maintenance-plan-status.tsx
    │
    ├── schedules/
    │   ├── maintenance-schedule-table.tsx
    │   ├── maintenance-schedule-detail.tsx
    │   ├── schedule-reschedule-dialog.tsx
    │   └── schedule-filters.tsx
    │
    ├── calendar/
    │   ├── maintenance-calendar.tsx
    │   ├── calendar-toolbar.tsx
    │   └── maintenance-event-detail.tsx
    │
    ├── checklists/
    │   ├── checklist-template-table.tsx
    │   ├── checklist-builder.tsx
    │   ├── checklist-item-editor.tsx
    │   └── checklist-version-history.tsx
    │
    ├── history/
    │   ├── maintenance-history-table.tsx
    │   └── maintenance-history-detail.tsx
    │
    └── compliance/
        ├── compliance-kpi.tsx
        ├── compliance-charts.tsx
        └── reliability-report.tsx
```

This is a proposed organization, not a mandatory directory replacement.

Preserve existing naming conventions and avoid duplicating existing shared components.

---

# 18. Technical UI Implementation Rules

Technology stack:

- Next.js 16 App Router.
- React 19.
- TypeScript.
- Tailwind CSS 4.
- Prisma ORM 7.
- PostgreSQL.

Implementation guidelines:

1. Prefer Server Components for data-oriented pages.
2. Use Client Components only for interactive elements.
3. Reuse existing data access and service layers.
4. Do not access Prisma directly from Client Components.
5. Use existing API handlers or Server Actions according to project conventions.
6. Validate all mutations on the server.
7. Enforce authorization and resource scope before querying sensitive data.
8. Use server-side pagination and filtering.
9. Use typed data contracts.
10. Keep components modular and reusable.
11. Use the existing icon library.
12. Use the existing charting library if available.
13. Do not install new dependencies without approval.
14. Do not introduce mock production metrics.
15. Do not change authentication or authorization architecture for UI convenience.

---

# 19. Design Quality Acceptance Criteria

The Maintenance Management UI is considered design-ready when:

- [ ] Existing application shell is preserved.
- [ ] Maintenance navigation is integrated correctly.
- [ ] All seven Maintenance pages have defined layouts.
- [ ] Typography is consistent.
- [ ] Semantic colors are consistent.
- [ ] KPI hierarchy is clear.
- [ ] Tables are readable and consistent.
- [ ] Filters and pagination are standardized.
- [ ] Plan creation workflow is logically grouped.
- [ ] Schedule actions communicate their consequences.
- [ ] Calendar views are responsive.
- [ ] Checklist version history is understandable.
- [ ] Maintenance history is traceable to Work Orders.
- [ ] Compliance metrics have clear definitions.
- [ ] Unauthorized actions are hidden.
- [ ] Loading states are implemented.
- [ ] Empty states are implemented.
- [ ] Error states are implemented.
- [ ] Access-denied states are implemented.
- [ ] Mobile layouts remain usable.
- [ ] Keyboard accessibility is supported.
- [ ] No fabricated production metrics are displayed.
- [ ] No duplicate Work Order execution UI is introduced.

---

# 20. Final Design Instruction for AI Coding Agent

Act as a Senior Product Designer and Senior Frontend Engineer specializing in enterprise CMMS and facility management applications.

Your task is to implement the Engineer.PU Maintenance Management UI according to this design specification.

Before implementation:

1. Inspect the existing repository.
2. Inspect the existing application shell.
3. Inspect the current Maintenance routes.
4. Inspect existing shared components.
5. Inspect the current Prisma schema and data relationships.
6. Inspect existing authentication and authorization integration.
7. Identify reusable components and design tokens.

During implementation:

- Preserve existing application architecture.
- Preserve existing design conventions where appropriate.
- Avoid unnecessary refactoring.
- Do not rebuild the application.
- Do not fabricate database records.
- Do not introduce unauthorized workflow behavior.
- Do not duplicate Work Order execution functionality.
- Use real data through existing authorized server-side services.
- Ensure all UI actions reflect actual backend capabilities.
- Keep the interface consistent across all Maintenance pages.

Prioritize:

**Information Architecture > Usability > Data Clarity > Workflow Consistency > Responsive Design > Visual Polish.**

The final result must look and behave like a professional enterprise engineering management system, not a generic admin dashboard.

**Design outcome:** A consistent, responsive, permission-aware Maintenance Management interface that provides clear operational visibility and supports reliable maintenance planning and control.