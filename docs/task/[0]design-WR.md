# design.md --- Engineer.PU / Work Request

Version 1.0 \| Design specification \| Review required before implementation

## 1. Purpose and authority

Work Request (WR) is the centralized intake, triage, approval and tracking surface for engineering service requests, equipment problems and facility complaints. It is not a Work Order (WO) execution system.

Source: Engineer.PU --- Work Request Management, Agent Execution Boundaries & Meta Prompting Specification, especially §§1.1--1.32, 4--9. This document translates those requirements into UI/UX contracts. Business rules marked proposed in the source remain proposed. All layout dimensions, route names, display labels and interaction defaults below are design recommendations, not verified existing implementation.

Approved business/security policies and the existing validated design system take precedence. Reconcile with the Asset Management design before implementation. No application code, database changes or new dependencies are authorized by this document.

## 2. Product principles

-   Queue first: help operators identify what needs attention and take the next authorized action.
-   Progressive disclosure: show essential context in the register; reveal evidence, decisions and history in detail.
-   Preserve original reports separately from verified engineering findings.
-   Make status, priority, ownership and next action independently understandable.
-   Never imply approval authorizes physical work, expenditure or shutdown beyond approved policy.
-   No fake statistics, activity, placeholder actions or permission leaks.
-   Prefer predictable enterprise controls over decorative dashboards, excessive cards, gradients and animation.

## 3. Users and jobs to be done

  --------------------------------------------------------------------------------------------------------------------------------
  Persona                 Primary job                                        Landing emphasis
  ----------------------- -------------------------------------------------- -----------------------------------------------------
  ADMIN                   Administrative visibility and authorized support   Register, history; no implicit operational approval

  CHIEF                   Oversee engineering and authorized decisions       Review/approval queues, escalation

  BUILDING_MANAGER        Manage requests within assigned buildings          Building backlog and approvals where authorized

  SUPERVISOR              Triage and validate assigned requests              Assigned review queue

  TECHNICIAN              Report issues and track authorized context         My Requests and linked assigned WO context
  --------------------------------------------------------------------------------------------------------------------------------

No new REQUESTER role. All views are derived from existing permission, ownership, building, team and equipment scope. Division is not a scope unless approved.

## 4. Information architecture

Proposed routes; adapt to existing App Router conventions.

  ------------------------------------------------------------------------------------------------
  Surface                 Route                          Purpose
  ----------------------- ------------------------------ -----------------------------------------
  Register / overview     /work-requests                 Operational summary and searchable list

  Create                  /work-requests/new             Draft or submit

  Detail                  /work-requests/:id             Context, actions, history

  Edit draft              /work-requests/:id/edit        Authorized draft editing

  My Requests             /work-requests?view=mine       Own requests

  Assigned Requests       /work-requests?view=assigned   Assigned context

  Review Queue            /work-requests?view=review     Eligible review tasks

  Approval Queue          /work-requests?view=approval   Actual pending authorized decisions
  ------------------------------------------------------------------------------------------------

Use one shared register with scoped view presets rather than duplicate screens. Hide unavailable views. Overview is embedded in register by default; detailed analytics belong to Reporting/Dashboard if approved. Preserve filters when returning from detail. Sidebar entry Work Request adjacent to Work Order; breadcrumb Engineering / Work Request / request number.

## 5. Visual foundation

Reuse existing Engineer.PU shell and semantic tokens. The following fallback baseline matches the previous Asset Management direction; reconcile actual values before adoption.

  Token              Light     Dark
  ------------------ --------- ---------
  Canvas             #F8FAFC   #0F172A
  Surface            #FFFFFF   #1E293B
  Text primary       #0F172A   #F8FAFC
  Text secondary     #475569   #CBD5E1
  Divider            #E2E8F0   #334155
  Control border     #64748B   #94A3B8
  Primary action     #1D4ED8   #93C5FD
  On primary         #FFFFFF   #0F172A
  Primary hover      #1E40AF   #BFDBFE
  Focus ring         #2563EB   #93C5FD
  Selected surface   #EFF6FF   #172554
  Hover surface      #F1F5F9   #334155
  Danger action      #B91C1C   #FCA5A5

Use semantic aliases, not per-screen arbitrary hex. Verify contrast for actual combinations and all interaction states before release.

Typography: existing sans font, fallback Inter; monospace for WR/WO/asset identifiers only (JetBrains Mono fallback). Page heading 24/32 semibold; section 16/24 semibold; body 14/20; metadata 12/16; KPI 26/32 semibold tabular numbers. Do not use tiny text for essential data.

Spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 48 px. Cards radius 12, controls 8, badges 6 or existing system. Borders over shadows; shadow reserved for overlays. Icons 16--20 px, labeled actions; icon-only controls require accessible names.

Shell: sidebar 240 px expanded / 72 collapsed, topbar 64, content max 1440, padding 32 desktop / 24 tablet / 16 mobile. Controls 40 px desktop, 44 px touch; row height 64 default, compact 48 optional. No nested scrolling for ordinary forms.

## 6. Register --- primary screen blueprint

``` text
Breadcrumb: Engineering / Work Request
Work Request                         [Export] [+ New Request]
Manage and track engineering service requests.

[Open backlog] [Awaiting review] [Needs information] [Emergency open]
[All requests | My requests | Assigned | Review queue | Approval queue]
[Search number, title, asset...] [Building] [Status] [Priority] [Filters]
[Active filter chips] [Clear all]                    [Sort / Columns]
Showing 1–25 of N authorized requests
--------------------------------------------------------------------
Request / title | Location / asset | Status | Priority | Reviewer | Submitted | Actions
--------------------------------------------------------------------
[Server-side rows]
--------------------------------------------------------------------
Rows per page: 25                         Previous | Page | Next
```

Wireframe is illustrative, not production data. One primary CTA per page: New Request if permitted. Export secondary. No large hero banner or chart above operational queue. KPI cards are compact and clickable only when backed by equivalent scoped filters; selected filter is visible. On queue views prioritize relevant task counts over global summary.

### 6.1 KPI contract

All metrics use actual authorized records. Proposed operational cards:

  -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Card                                Definition
  ----------------------------------- -------------------------------------------------------------------------------------------------------------------------------------------------------------
  Open backlog                        Submitted, under review, need information, approved, converted; exclude drafts and terminal states; treatment of resolved pending closure requires approval

  Awaiting review                     SUBMITTED

  Needs information                   NEED_INFORMATION

  Emergency open                      Open requests with effective emergency priority; validated priority when available, otherwise requested; retain visible reported safety concern
  -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

Awaiting approval is a queue predicate based on real approval requirements and pending decisions, not an invented status. Counts use current scope and selected view, with explicit period if applied; ordinary table filters affect table count, not KPI counts unless labeled otherwise. KPI click applies corresponding filter, retaining compatible filters. Never display missing data as zero. Draft count separate. No SLA card until policy exists.

### 6.2 Table anatomy

  -------------------------------------------------------------------------------------------------------------------------------------------------
  Column                  Presentation                                           Behavior
  ----------------------- ------------------------------------------------------ ------------------------------------------------------------------
  Request                 WR number + title, two lines                           Link to detail; number stable

  Location / Asset        Building, floor/room; asset code or No related asset   Historical location, not live relocation

  Status                  Text badge                                             Exact lifecycle state

  Priority                Validated value, or requested with label               Show discrepancy indicator and reported emergency where relevant

  Reviewer                Name or Unassigned                                     No fabricated assignment

  Submitted               Local date/time; Not submitted for draft               Sortable

  Actions                 Overflow menu                                          Authorized actions only
  -------------------------------------------------------------------------------------------------------------------------------------------------

Optional columns: requester, type, category, requested priority, approver, updated/resolved time, linked WO status, SLA (conditional). Never truncate critical status or priority. Title truncation has accessible full text. Default sorting proposed: latest submission descending, drafts by updated time in draft view, stable ID tie-breaker. Queue ordering may prioritize emergency and oldest waiting only after operational agreement; disclose active sort. No bulk approval, rejection, conversion, deletion or status editing.

### 6.3 Search and filtering

Search request number/title/description/asset code/asset name; debounce 300 ms proposed; Enter applies immediately. Server-side query, no client-only filtering. Preserve query, view, sort, page and filters in URL where safe; do not put sensitive descriptions in shareable URLs without policy review. Reset page on filter/sort changes. Cancel or ignore stale responses.

Quick filters: Building, Status, Priority. Advanced panel: Floor, Room, category, type, requested priority, validated priority, requester, reviewer, approver, submission date, resolution date, linked WO status, SLA status if implemented. Explicitly label priority filter semantics; quick priority uses effective priority proposal above. Cascading location options only from authorized scope; changing parent clears invalid descendants. Date ranges inclusive in approved application timezone. Filter chips removable individually. Apply advanced filters atomically; Cancel discards pending changes. Clear all retains view. Pagination default 25, options 10/25/50/100 subject to backend limits. Never reveal unauthorized totals or filter options.

Export: dialog shows current authorized filter scope, columns and format supported by existing export service. Default all matching authorized results, not just current page; label explicitly. Revalidate scope server-side, exclude restricted notes/audit fields, show real job status if asynchronous. No export button until supported.

## 7. Lifecycle and visual semantics

The following matrix is reproduced from the source as a proposed workflow, not approved policy.

Proposed transitions:

  ---------------------------------------------------------------------------------------------------
  Current Status          Next Status             Required Control
  ----------------------- ----------------------- ---------------------------------------------------
  DRAFT                   SUBMITTED               Valid request and authorized requester

  DRAFT                   CANCELLED               Authorized requester or administrator

  SUBMITTED               UNDER_REVIEW            Authorized reviewer

  SUBMITTED               CANCELLED               Approved cancellation policy

  UNDER_REVIEW            NEED_INFORMATION        Reviewer and documented reason

  NEED_INFORMATION        SUBMITTED               Requester supplies required information

  UNDER_REVIEW            APPROVED                Authorized approver

  UNDER_REVIEW            REJECTED                Authorized approver and reason

  UNDER_REVIEW            CANCELLED               Authorized cancellation

  APPROVED                CONVERTED               Authorized Work Order conversion

  APPROVED                RESOLVED                Approved non-WO resolution policy

  APPROVED                CANCELLED               Authorized cancellation and dependency validation

  CONVERTED               RESOLVED                Linked Work Order resolution criteria satisfied

  RESOLVED                CLOSED                  Authorized closure and verification
  ---------------------------------------------------------------------------------------------------

  Status             Display label (English)   Tone
  ------------------ ------------------------- ---------
  DRAFT              Draft                     Neutral
  SUBMITTED          Submitted                 Blue
  UNDER_REVIEW       Under review              Blue
  NEED_INFORMATION   Needs information         Amber
  APPROVED           Approved                  Teal
  REJECTED           Rejected                  Red
  CONVERTED          Converted to WO           Indigo
  RESOLVED           Resolved                  Green
  CLOSED             Closed                    Neutral
  CANCELLED          Cancelled                 Neutral

Priority: LOW neutral, MEDIUM blue, HIGH amber, EMERGENCY red with warning icon and text. Distinguish status from priority using labels and iconography, not color alone. Rejected is not an emergency. Closed is not a successful maintenance count by itself.

Badge fallback foreground/background pairs (light; dark): - Neutral #334155/#F1F5F9; #E2E8F0/#334155. - Blue #1E40AF/#DBEAFE; #BFDBFE/#1E3A8A. - Amber #92400E/#FEF3C7; #FDE68A/#78350F. - Red #991B1B/#FEE2E2; #FECACA/#7F1D1D. - Teal #115E59/#CCFBF1; #99F6E4/#134E4A. - Indigo #3730A3/#E0E7FF; #C7D2FE/#312E81. - Green #166534/#DCFCE7; #BBF7D0/#14532D.

Use textual current state and next action; avoid a linear progress percentage or mandatory stepper because branches, cancellation and non-WO resolution exist. Timeline represents actual events only.

## 8. Create and edit draft

Desktop form max width 960 px, two columns only for short related fields; full-width title and description. Single-column mobile. Sticky bottom action bar only if it does not obscure fields or keyboard focus.

  ------------------------------------------------------------------------------------------------------------------------------------------------------------
  Group                               Fields and behavior
  ----------------------------------- ------------------------------------------------------------------------------------------------------------------------
  Request identification              Title, description, category, type/source where approved, requested priority

  Requester                           Read-only authenticated identity; organization/contact/on-behalf only if approved

  Location                            Building required for submission; Floor/Room conditional; specific location description

  Asset                               Optional searchable asset selector; code/name, category, equipment type, location/status preview

  Problem                             Observed symptoms, occurrence time, impact, affected area, safety concern, service interruption, notes where supported

  Evidence                            Conditional attachments with progress, retry, remove if allowed
  ------------------------------------------------------------------------------------------------------------------------------------------------------------

Required for submission: title, description, valid building, category, requested priority, conditional location references and valid asset if provided. Draft may be incomplete only within approved draft validation rules. Do not invent field lengths or attachment limits; use actual schema/policy. Request number is server-issued, read-only; if not assigned yet show Assigned on save/submission according to policy.

Asset selector: search scoped assets remotely, not load all 1,247 records into a select. Show code, name, building/floor/room and status. Offer No related asset explicitly; do not force association. If location conflicts, explain and require explicit correction; never silently relocate asset or overwrite historical location. Out-of-service assets eligible for authorized corrective requests; retired asset eligibility conditional.

Actions: Cancel (navigation), Save draft, Submit request (primary). Submit validates and shows field errors plus summary; focus first invalid field. Preserve input on recoverable failure. On success navigate to detail and show actual status/number. Disable repeated mutation while pending, but backend idempotency remains mandatory. Warn on unsaved changes before leaving; do not claim autosave unless implemented. Editing submitted requests through generic form is prohibited.

Safety concern: show calm prominent notice when reported emergency or safety flag is present: "For immediate danger, follow your organization's emergency response procedures. Submitting a request does not replace emergency response." No invented hotline, automatic downgrade or bypass.

## 9. Detail screen

``` text
Work Request / WR-...
Request title                         [Primary authorized next action] [...]
[Status] [Requested priority] [Validated priority or Not yet validated]
Requester · Submitted time · Building

[Overview | Review & approval | Work Orders | Activity]
Main column (8/12)                    Context column (4/12)
Reported problem                      Current status / next responsibility
Location & asset                      Reviewer / approval requirement
Supporting evidence                   Linked WO summary
Resolution (when present)             SLA (only if approved)
```

Mobile: single column, context summary immediately after header; tabs horizontally scroll with visible focus. On desktop context panel may be sticky only within viewport and never hide actions. Use existing tabs component; deep-link tab and retain navigation state.

Overview: original report, request metadata, location and asset snapshot, evidence, resolution. Review & approval: original vs validated classification, review notes, additional-information exchanges, duplicate references, approval history and current version. Work Orders: linked number/status/assignment/progress and verification where authorized; separate WO history link. Activity: chronological business events, newest first default; audit trail separate restricted subview with pagination. Comments/communication and SLA sections appear only when implemented and authorized. Internal notes must not be delivered to unauthorized clients. Missing optional values use "Not provided"; not applicable asset uses "No related asset"; unknown reviewer uses "Unassigned"; pending validated priority uses "Not yet validated."

No empty decorative tabs or fabricated activity. Terminal records read-only except explicitly approved exceptional actions.

## 10. Review, triage and approval workspace

Review queue uses same register with actual eligible tasks; assigned and unassigned are separate filters if assignment permissions allow. Approval queue must derive eligibility from authority, scope, version and pending approval, not status alone. Show requested and validated priority side by side, waiting duration only from real timestamps, and reviewer/approval responsibility. No auto-claim or assignment without approved routing.

Review panel: read-only original report on left/top; editable authorized validated category, priority, initial assessment, recommended action and duplicate reference on right/below. Save review only if supported; Start review is a dedicated transition. Request information opens reason dialog; requester sees outstanding question and can submit response through dedicated action, preserving original report and history. Potential duplicate warning links only authorized records; allow confirmed relationship, never auto merge/delete/reject.

Approval panel: current request version, reviewer assessment, validated priority, scope, approval requirement and prior decisions. Approve and Reject separate actions. Approval confirmation states exactly what is authorized; rejection requires reason. Self-approval unavailable even with multiple roles. Material changes invalidate stale approval per approved policy; show reapproval requirement without inventing a lifecycle state. Concurrent update: block stale decision, show "This request has changed. Refresh and review the latest version before continuing."

## 11. Action and dialog contract

  -----------------------------------------------------------------------------------------------------------
  Action                     Presentation                  Required confirmation/context
  -------------------------- ----------------------------- --------------------------------------------------
  Submit                     Primary form action           Validated request; no duplicate effects

  Assign reviewer            Secondary dialog              Eligible scoped reviewer only

  Start review               Primary when eligible         Current state and permission

  Request information        Dialog                        Required question/reason

  Respond with information   Dedicated form                Outstanding question and response

  Approve                    Primary when eligible         Current version, decision scope

  Reject                     Destructive dialog            Required reason

  Cancel request             Overflow destructive dialog   Required reason and dependency validation

  Convert to WO              Primary when eligible         Mapping preview, valid approval, WO requirements

  Resolve                    Dedicated dialog/form         Approved resolution mechanism and summary

  Close                      Confirmation                  Verification, resolution summary, dependencies
  -----------------------------------------------------------------------------------------------------------

Dialogs max width 480--640 px; complex conversion may use full page if required fields exceed simple dialog. Title names action and request number; body explains consequences; explicit verb buttons; safe cancel focus for destructive actions; Escape closes only when safe; restore focus on close. Do not use generic "Are you sure?". Show pending state, keep reason/input on failure, prevent repeated clicks. Success only after server confirmation. Hide unauthorized actions; for authorized but currently ineligible actions, explain missing prerequisite in context rather than presenting inert buttons. No generic status dropdown.

## 12. Work Order integration

Conversion preview shows source request number, title, description, location, asset, validated priority, approved classification, assessment and approval reference. Required WO-only fields come from actual WO contract; do not invent assignment or maintenance type. Proposed one primary WO per WR; multiple WO requires approval. Successful conversion displays real linked WO number and CONVERTED status. If conversion fails, retain original state; retry must not create duplicate WO. If already converted, show existing authorized link. If WO module unavailable, omit conversion control and show factual integration unavailable message to eligible operators; mark integration BLOCKED.

Display WO execution status separately from WR lifecycle. Technician completion does not automatically resolve or close WR. Cancelled/reopened WO requires approved handling; no circular updates. Resolution and closure show verified evidence and actor/timestamp where available.

## 13. Supporting features --- conditional

Attachments: labeled upload area and standard file picker; display accepted types/size from policy, progress per file, failed upload retry, authorized preview/download, filename/type/size/uploader/time. Do not expose storage paths. Preserve evidence on failed submission according to storage contract; removal only per retention rules. Mobile camera selection only if supported.

Communication: separate requester-visible messages and internal engineering notes; clearly label audience before posting. No comments as substitute for approval/history. Render user content safely. Notifications use existing infrastructure and scoped recipients; delivery failure must not be represented as transaction failure unless policy requires.

SLA: show actual policy, due timestamp, remaining/overdue duration and approved pause state; no invented deadlines, no automatic pause for NEED_INFORMATION, no fabricated compliance. Escalation is authorized action, not automatic permission grant. No SLA UI if policy unavailable.

## 14. Authorization presentation contract

The Work Request module must integrate with centralized RBAC, ABAC, and ReBAC authorization.

Proposed permission matrix:

  ------------------------------------------------------------------------------------------------------------------------------------
  Action                  ADMIN                   CHIEF         BUILDING_MANAGER    SUPERVISOR                  TECHNICIAN
  ----------------------- ----------------------- ------------- ------------------- --------------------------- ----------------------
  View Work Request       Global administrative   Global        Assigned building   Assigned scope              Own/assigned context

  Create Request          Authorized              Authorized    Scoped              Scoped                      Scoped

  Edit Own Draft          Authorized              Authorized    Authorized          Authorized                  Authorized

  Submit Request          Authorized              Authorized    Authorized          Authorized                  Authorized

  Review Request          No by default           Yes           Conditional         Scoped                      No

  Assign Reviewer         No by default           Yes           Scoped              Conditional                 No

  Validate Priority       No by default           Yes           Scoped              Scoped                      No

  Request Information     No by default           Yes           Scoped              Scoped                      No

  Approve Request         No                      Authorized    Conditional         Routine only, if approved   No

  Reject Request          No                      Authorized    Conditional         Conditional                 No

  Convert to Work Order   No by default           Authorized    Conditional         Conditional                 No

  Cancel Own Request      Conditional             Conditional   Conditional         Conditional                 Conditional

  Resolve Request         No by default           Authorized    Conditional         Conditional                 No

  Close Request           No by default           Authorized    Conditional         Conditional                 No

  Export Requests         Authorized              Authorized    Scoped              Conditional                 No by default

  View Audit History      Authorized              Authorized    Scoped              Conditional                 No

  Hard Delete             No                      No            No                  No                          No
  ------------------------------------------------------------------------------------------------------------------------------------

Definitions:

-   Authorized: Requires explicit permission.
-   Scoped: Requires permission and valid resource scope.
-   Conditional: Requires approved workflow and authority policy.
-   Own/assigned context: Limited to requests owned by or explicitly associated with the user's authorized responsibilities.

This matrix is proposed and must not override the approved Engineer.PU role and permission matrix.

The UI consumes server-authorized capabilities for each record and action; role labels alone are insufficient. Scope applies to register, counts, search, filters, detail, related links, comments, attachments, export, audit and notifications. Default deny; never fetch restricted data merely to hide it. Building primary scope, approved team/equipment/ownership restrictions apply; null asset/room must not hide valid requests or grant unrestricted access. Permission revoked mid-session: stop mutation, refresh capabilities, clear restricted data and show safe message. No hard delete action anywhere.

## 15. Component inventory and states

  ----------------------------------------------------------------------------------------------------------
  Component                           Required states
  ----------------------------------- ----------------------------------------------------------------------
  Button / icon button                Default, hover, focus, pressed, disabled, pending

  Input / textarea                    Empty, filled, focus, invalid, read-only, disabled

  Search combobox                     Loading, results, no results, error, selected, keyboard navigation

  Filter panel                        Clean, pending edits, applied, no options, error

  Data table                          Initial loading, refreshing, populated, empty, filtered empty, error

  Status / priority badge             Every approved value, unknown fallback

  KPI                                 Loading, actual value including zero, unavailable, error

  Timeline                            Loading, events, no events, restricted, error

  Dialog                              Open, invalid, pending, success close, recoverable error

  Attachment                          Queued, uploading, uploaded, failed, restricted

  Toast / inline alert                Success, warning, error, informational
  ----------------------------------------------------------------------------------------------------------

Skeletons match final geometry; no fake numbers. Keep existing rows during background refresh with subtle indicator, except scope changes require clearing restricted data. Empty register: "No work requests yet" with create action if permitted. Filtered empty: "No requests match these filters" + Clear filters. Empty queue: "No requests awaiting your action." Error: concise explanation and retry; authorization error must not expose record existence. Unknown enum: neutral "Unknown status" and no unsafe actions. Session expiry preserves draft only through approved safe mechanism. Never expose stack traces or raw database errors.

## 16. Responsive behavior

  ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Width                               Behavior
  ----------------------------------- ------------------------------------------------------------------------------------------------------------------------------------------
  \<640 px                            Drawer sidebar; stacked header; KPI 2-column or stacked; compact request cards; full-screen filters; single-column forms; touch controls

  640--1023 px                        Collapsed shell; two-column KPI; table horizontal scroll or reduced columns; detail single column where needed

  1024--1439 px                       Desktop table, 4 KPI columns if space permits, detail 8/4 split

  \>=1440 px                          Expanded shell, max content 1440, comfortable spacing
  ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

Mobile request card preserves number/title, status, priority, location, reviewer/submission and accessible action menu. Do not hide critical workflow information. Table remains semantic when used; scroll region labeled and keyboard accessible. No whole-page horizontal overflow at 320 CSS px except intrinsically two-dimensional table within its own region.

## 17. Accessibility and motion

Target WCAG 2.2 AA; verify actual rendered implementation. Text contrast \>=4.5:1 normal, \>=3:1 large; meaningful non-text controls \>=3:1. Visible focus, no focus obscured by sticky bars, keyboard access to every action, logical tab order, semantic headings and table headers, aria-sort, accessible names and error associations. Announce asynchronous results and mutation feedback without stealing focus. Dialog focus trap and restoration. Touch targets prefer 44 px, meet 24 px minimum or valid WCAG exceptions. Support 200% zoom and 320 CSS px reflow. Never use color alone. Reduced motion respected; 120--200 ms transitions for overlays/hover, no animated counters or flashing emergency indicators.

## 18. Content and localization

Use existing application language consistently. English labels above are canonical display proposals; Indonesian examples below for an id-ID interface. Do not mix languages within a control. Keep stable domain identifiers in English. Use approved timezone and locale; show absolute timestamp in detail, optional relative time alongside it. Never represent null timestamps as zero duration.

  --------------------------------------------------------------------------------------------------------
  Context                             Indonesian copy
  ----------------------------------- --------------------------------------------------------------------
  New request                         Buat Work Request

  Draft saved                         Draf berhasil disimpan.

  Submitted                           Work Request berhasil diajukan.

  Needs information                   Informasi tambahan diperlukan.

  No asset                            Tidak terkait aset

  Unassigned                          Belum ditugaskan

  Invalid location                    Ruangan tidak sesuai dengan lantai yang dipilih.

  Stale version                       Permintaan telah berubah. Muat ulang sebelum melanjutkan.

  Conversion success                  Work Order berhasil dibuat dan ditautkan.

  Conversion failure                  Work Order belum berhasil dibuat. Status permintaan tidak berubah.

  No permission                       Anda tidak memiliki akses untuk melakukan tindakan ini.
  --------------------------------------------------------------------------------------------------------

Use specific verbs and plain language; avoid technical error codes as primary message. Provide correlation reference for support when available.

## 19. Analytics and performance

Operational register is not a reporting wall. Optional analytics: horizontal bar by building/category, line trend by submission period, priority distribution with accessible data table. Use actual scoped data and documented period. Distinguish drafts, rejected/cancelled, resolved and closed. Missing timestamps excluded from duration averages and sample count shown. WR duration is not MTTR; request counts are not equipment failure counts. SLA compliance and conversion rate require approved denominators and policy.

Use server pagination, scoped aggregation, selective relations, lazy history/evidence loading, authorization-aware caching and invalidation after mutation. Proposed UX feedback threshold: show pending indicator promptly for non-instant operations; measure actual latency before setting performance budgets. No claimed benchmark.

## 20. Design QA and acceptance mapping

  ---------------------------------------------------------------------------------------------------------------------------------------
  Design test                        Expected outcome                                                             Source acceptance
  ---------------------------------- ---------------------------------------------------------------------------- -----------------------
  Create/edit draft and submit       Valid fields, identity read-only, real number/status, duplicate click safe   WR-AC01--10

  Non-asset request                  Valid nullable asset/room supported; location validated                      WR-AC06--08

  Review and information loop        Original report preserved, response/history visible                          WR-AC11--16

  Priority discrepancy               Requested and validated distinct; change audited                             WR-AC13--14

  Approval roles and stale version   Self-approval/admin/technician denied; stale action blocked                  WR-AC17--23

  Conversion success/failure/retry   Real WO link only after success; no duplicates; state retained on failure    WR-AC24--30

  Resolution and closure             Verification required, closed read-only                                      WR-AC31--32

  Scope isolation                    Direct link, counts, filters, export and details scoped                      WR-AC33--35, 41

  Conditional features               Evidence/comments/SLA/notifications enforce policy                           WR-AC36--39

  Metrics and history                Real scoped data, immutable historical records                               WR-AC40--43

  Regression                         Existing Asset, Master Data, User Management remain consistent               WR-AC44--46

  Responsive/accessibility           Keyboard, screen reader, contrast, zoom, mobile, all UI states               Additional design QA
  ---------------------------------------------------------------------------------------------------------------------------------------

All source WR-AC01--55 and WR-T01--110 remain applicable according to approved scope; this mapping does not replace backend, concurrency, migration, build or security testing. Test actual permissions with multiple roles and buildings, revoked permissions, slow network, empty data, stale response, long text, concurrent approvals, failed conversion, keyboard-only and mobile. Verification status: NOT TESTED.

## 21. Design delivery sequence

P0: reconcile existing tokens, routes, roles, workflow and data contracts; register, detail, draft/create, submission, search/filter/pagination, accessibility and scoped states. P1: review/assigned/approval queues, triage, additional information, approval/rejection/cancellation, history and authorized export. These are mandatory source capabilities, not optional because phased. P2: WO conversion, resolution/closure integration and synchronization; mandatory where approved prerequisites exist, otherwise BLOCKED. Conditional: SLA, notifications, attachments, comments, expanded analytics and duplicate detection according to approved scope. Do not ship inert UI for missing functionality.

Handoff: screen inventory, component state matrix, token mapping, role/state/action matrix, field validation contract, responsive layouts, error copy, actual test evidence and decision log. Reuse existing Next.js 16 / React 19 / Tailwind 4 components; no dependency changes. Design specification only.

## 22. Decision log and approval gates

  -------------------------------------------------------------------------------------------------------------------------------------------------------
  Decision / unresolved issue                Recommendation and impact                                                            Status
  ------------------------------------------ ------------------------------------------------------------------------------------ -----------------------
  Register-first vs separate overview        Shared queue/register reduces navigation and duplicate UI; no data/security change   Design proposal

  Four compact KPIs                          Operational focus; backlog and effective priority definitions require validation     Proposed

  Queue presets and routes                   Shared register instead of duplicated pages; reconcile existing URLs                 Proposed

  Table defaults and breakpoints             25 rows, latest submission, mobile cards; validate performance and existing shell    Proposed

  Colors, fonts, copy                        Reuse existing system; fallback tokens only; contrast not tested                     Proposed

  Number issuance/format                     WR-YYYYMM-NNNNN source proposal; creation vs submission timing unresolved            Approval required

  Lifecycle/approval routing                 Confirm statuses, authority, thresholds, assignment, reapproval and cancellation     Approval required

  Requester and null scope                   Confirm ownership and equipment fallback, no new role                                Approval required

  Required fields and asset eligibility      Confirm floor/room, retired asset, field limits and Master Data                      Approval required

  Work Order integration                     Verify service, cardinality, required fields, resolution/closure mapping             Dependency unverified

  Emergency procedures                       Confirm organization-specific instructions and escalation                            Approval required

  SLA / notification / evidence / comments   Confirm inclusion, policies, retention, storage and recipients                       Conditional

  Export and KPI definitions                 Confirm formats, field permissions, date semantics, backlog and denominators         Approval required

  Locale/timezone                            Reuse approved settings; do not assume timezone                                      Unverified
  -------------------------------------------------------------------------------------------------------------------------------------------------------

No repository, Prisma schema, actual UI, permission configuration, WO service or rendered accessibility test was available for this design exercise. No business policy has been approved by this document. No implementation or verification is claimed. Stop affected implementation if requirements conflict or dependencies are missing; independent approved work may continue.

End of design specification.
