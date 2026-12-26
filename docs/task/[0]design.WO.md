# design.md --- Work Order Management \| Engineer.PU

Version: 1.0 --- Proposed design specification\
Scope: Work Order module only\
Status: Design handoff; implementation and validation pending

## 1. Authority and product intent

This document translates the Work Order master meta prompt into UI/UX
requirements. It does not authorize changes to business rules,
permissions, schema, or application architecture. Existing approved
design tokens, routes, enums and authorization policies take precedence
over proposed defaults here. Security, integrity and workflow
correctness outrank visual completion. No fabricated production data or
replacement dependency modules.

The product is an operational maintenance workspace, not a generic CRUD
dashboard. Users must understand what needs attention, who owns the
work, what blocks progress, and what action they may perform next.

## 2. Design principles

-   Queue-first: actionable work precedes decorative analytics.
-   Progressive disclosure: summary first, detailed evidence and history
    on demand.
-   Separate status, priority, SLA, approval and assignment; never
    encode them as one badge.
-   Preserve source Work Request information separately from technician
    findings.
-   Show the next permitted action and explain workflow blockers.
-   Use real scoped records, explicit units, consistent dates and
    meaningful empty states.
-   Avoid optimistic success for consequential mutations.
-   Maintain separation of duties even when users hold broad read
    access.

## 3. Information architecture

Proposed paths, subject to existing routing: \| Surface \| Path \|
Purpose \| \|---\|---\|---\| \| Register \| `/work-orders` \| Search,
KPI, queues, export \| \| Create \| `/work-orders/new` \| Authorized
direct creation \| \| Detail \| `/work-orders/:id` \| Operational
workspace \| \| Edit \| `/work-orders/:id/edit` \| Permitted operational
fields \| \| Execution \| Detail / Execution tab \| Assigned technician
tasks \| \| Approval \| Detail / Approval tab \| Review decision and
evidence \| \| History \| Detail / Activity tab \| Status, assignment,
correction and audit \|

Reuse the existing sidebar Work Order item and effective `wo:read`
visibility. No duplicate menu. Breadcrumb: Maintenance / Work Orders /
WO number. Keep register filters when returning from detail.

## 4. Visual system

Proposed fallback tokens only; prefer existing shared tokens.

  Token            Light     Dark
  ---------------- --------- ---------
  Canvas           #F8FAFC   #0F172A
  Surface          #FFFFFF   #1E293B
  Text primary     #0F172A   #F8FAFC
  Text secondary   #475569   #CBD5E1
  Border           #E2E8F0   #334155
  Control border   #64748B   #94A3B8
  Primary action   #1D4ED8   #93C5FD
  On primary       #FFFFFF   #0F172A
  Primary hover    #1E40AF   #BFDBFE
  Focus ring       #2563EB   #93C5FD
  Danger text      #B91C1C   #FCA5A5
  Success text     #166534   #86EFAC
  Warning text     #92400E   #FCD34D

Use semantic tokens rather than hardcoded component colors. Validate
actual contrast in both themes before release. Dark mode only if
supported by shared shell. Typography: Inter or existing sans; JetBrains
Mono or existing monospace for identifiers. Page title 24/32 semibold;
section 18/28 semibold; card label 13/20 medium; body 14/22; metadata
12/18; KPI 28/36 tabular numerals. Spacing scale: 4, 8, 12, 16, 20, 24,
32, 40, 48 px. Cards radius 12, controls 8, badges pill. Subtle border
and minimal shadow; no decorative gradients. Icons 16--20 px,
accompanied by labels for unfamiliar actions. Shell: sidebar 240 px
expanded / 72 collapsed; topbar 64; content max 1440; desktop padding
32, tablet 24, mobile 16. These are fallback dimensions, not mandatory
replacements.

## 5. Register blueprint

``` text
Maintenance / Work Orders
Work Orders                         [Export] [+ New Work Order]
Manage maintenance execution and verification
[Open] [In progress] [Pending verification] [Overdue]
[All] [Assigned to me] [Approval queue] [Verification queue]
[Search WO / asset] [Building] [Status] [Priority] [More filters]
Active filters · Clear all                 [Columns] [Density]
----------------------------------------------------------------
WO / Title | Asset / Location | Priority | Status | PIC | Due | ...
----------------------------------------------------------------
Showing 1–25 of N                              [Previous] [Next]
```

Only display authorized actions and relevant queue tabs. Tabs are views
of one register, not separate duplicated data stores. Approval and
verification queues require corresponding capabilities. Technician
default view may be Assigned to me; other roles default to All within
scope.

### KPI design

Four prominent cards on desktop, two columns on mobile when space
permits. Remaining metrics in an expandable overview. Every required
metric is available, without forcing eleven cards above the fold. \|
Metric \| Proposed calculation \| \|---\|---\| \| Total \| All scoped
records in reporting context \| \| Open Work Orders \| OPEN only; label
Open backlog separately if aggregated \| \| Assigned \| ASSIGNED \| \|
In Progress \| IN_PROGRESS \| \| On Hold \| ON_HOLD \| \| Pending
Approval \| PENDING_APPROVAL \| \| Pending Verification \|
PENDING_VERIFICATION \| \| Completed \| COMPLETED \| \| Closed \| CLOSED
\| \| Overdue \| Due date passed and eligible nonterminal status, policy
confirmed \| \| Cancelled \| CANCELLED \|

Counts must use database aggregation under the same authorization scope
as register. Do not imply totals sum across overlapping metrics.
Proposed KPI scope: active reporting context and non-status filters,
independent of selected status queue; disclose context in subtitle.
Clicking a KPI applies its matching filter, visibly. Loading is
skeleton, failure is unavailable with retry, not zero. Zero means
successful query with no matching records. No fake trends.

### Table

Default columns: WO number/title, asset/location, type, priority,
status, assigned technician, due/SLA, actions. Optional columns: related
WR, asset code/name separately, building/floor/room, supervisor,
created/scheduled/completion dates. Column chooser respects field
permissions. No cost column by default. Rows 64 px comfortable, 48
compact; sticky header, row dividers, left-aligned text, right-aligned
numbers. WO number is explicit detail link. Row menu contains permitted
actions only. Avoid nested clickable row targets. No bulk status changes
proposed. Search by WO number, asset code/name; title search optional if
supported. Debounce 300 ms. Filters include building/floor/room, asset
category, equipment type, WO type, priority, status, supervisor,
technician, created/scheduled/due date and overdue. Cascading location
selectors clear invalid descendants with explanation. Nullable room is
valid. Filter options scoped server-side. More filters drawer with Apply
and Reset; chips show active filters. Proposed server pagination 25
rows, options 25/50/100; default sort newest created with stable
tie-breaker. Reset page on filter/sort change. Preserve safe query state
in URL. Ignore stale responses. Export current authorized matching
records, not just current page, with explicit scope and format preview;
format subject to existing service. No unauthorized export controls.

## 6. Status and priority semantics

  Status                 Semantic tone   Meaning
  ---------------------- --------------- ----------------------------------
  DRAFT                  Neutral         Not opened
  OPEN                   Blue            Available for routing
  PENDING_APPROVAL       Amber           Awaiting authorized decision
  APPROVED               Teal            Required approval recorded
  ASSIGNED               Indigo          Technician assigned
  IN_PROGRESS            Blue            Execution underway
  ON_HOLD                Amber           Execution paused
  PENDING_VERIFICATION   Violet          Submitted for review
  COMPLETED              Green           Verified, not necessarily closed
  CLOSED                 Neutral         Finalized, normally immutable
  CANCELLED              Neutral         Cancelled with recorded reason

Use text plus color, never color alone. Unknown status: neutral label
and no mutation until validated. Priority values must reuse existing
enums; proposed visual mapping low neutral, medium blue, high amber,
emergency red only if corresponding values exist. Overdue is a separate
SLA indicator, not a workflow status. No linear percentage based on
lifecycle position. Checklist progress may show completed applicable
items / total, not estimated work completion.

## 7. Detail workspace

``` text
< Work Orders
WO number · Title                   [Permitted next action] [...]
[Status] [Priority] [SLA]
Asset · Building / Floor / Room · Type
--------------------------------------------------------------
Overview | Execution | Resources | Approval & verification | Activity
--------------------------------------------------------------
Main content (8 columns)          Context rail (4 columns)
Problem / Instructions            Assignment
Source Work Request               Schedule / due
Current task / blockers           Approval requirements
Evidence / recent activity        Related records
```

On smaller screens stack context beneath summary; surface urgent
blockers before tabs. Preserve tab selection in navigation where
supported. Provide all 17 source detail sections: - Overview: general
information, source WR, asset/location, problem, instructions,
assignment. - Execution: checklist, findings, actual work, before/after
documentation. - Resources: labor, working hours, parts,
estimated/actual cost (authorized only). - Approval & verification:
approval history, verification results, closure information. - Activity:
status history, assignment changes, corrections and audit trail
(authorized only).

Distinguish unavailable, not recorded and not applicable. Do not leak
restricted values via hidden DOM, metadata, counts or download URLs.
Source WR and asset links only if authorized. Show immutable historical
references where supported, rather than silently substituting current
asset data.

## 8. Creation and editing

Sources: approved WR, authorized direct creation, PM schedule, emergency
request. Show source badge and reference; do not create unsupported
replacement workflows. Form groups: 1. Identity: title, type,
description, priority. 2. Source and asset: WR reference, asset
code/name, building, floor, optional room. 3. Work plan: maintenance
instructions, schedule start/end, due date. 4. Responsibility: eligible
supervisor/technician where permitted. 5. Approval context: estimated
cost, shutdown requirement, risk inputs where configured. 6. Review:
validation summary and next workflow action.

Use explicit labels, helper text, searchable scoped selectors and inline
errors. Required fields follow schema and approved policy, not invented
limits. Validate date ordering and location relationships. Conflicting
asset/location selections require explicit resolution; no silent
overwrite. Server generates unique WO number. WR conversion preview
shows source and existing conversion if any; prevent duplicate
submission. Do not report creation until confirmed. Preserve input on
recoverable errors, warn before leaving dirty form, focus first invalid
field. Save draft / Open only where supported. Editing closed records is
prohibited through normal form. Concurrent changes show refresh/review
conflict rather than overwriting.

## 9. Assignment workspace

Supervisor selects from server-authorized eligible technicians only.
Display name, team and permitted availability information; no invented
capacity score. Show current assignment and proposed assignment,
building/team context, and reason when required. Confirm reassignment
with impact on previous technician access. Do not expose unauthorized
candidate names. Empty state explains no eligible technician, not a
global user search. Recheck eligibility and version on submit. Record
assignment history; refresh register and detail after success.

## 10. Technician execution

Mobile-first assigned-work view: title, location, priority,
instructions, deadline, current status and one primary action. Start
work, place on hold with reason, resume, submit completion according to
transition rules. No self-assignment or asset/building changes.
Checklist: group mandatory and optional items, show saved progress,
clear labels and item-level errors. Findings and actual work are
distinct from original problem. Labor: actual start/end or duration
according to existing model, unit visible, validation for inconsistent
times. Photos: before/after categories, preview, upload progress, retry,
file policy from backend; no unrestricted public links. Parts:
authorized inventory lookup, quantity/unit, actual transaction status;
prevent duplicate consumption and show reconciliation blockers. Do not
claim offline sync or background upload unless implemented. Completion
readiness panel lists applicable checklist, findings, work performed,
hours, documentation, parts and safety requirements. Missing items link
to relevant sections. Submit for verification is not Close Work Order.
Disable repeated submission while pending and revalidate on server.

## 11. Approval and verification

Approval workspace shows reason for approval, estimated/actual cost when
authorized, risk, shutdown, operational impact, configured authority and
prior decisions. No hardcoded monetary threshold. Show required stages
only from policy. Material changes invalidate or require reapproval
according to policy. Self-approval and out-of-scope approval
unavailable. Do not invent an approval rejection transition absent from
source; obtain policy first. Verification workspace: original problem,
work performed, checklist, evidence, labor, parts and unresolved
blockers. Supervisor may verify or reject completion. Rejection requires
actionable reason as proposed UX default; returns to IN_PROGRESS. Show
prior submission and verification history. Technician cannot verify own
work. Verification success means COMPLETED, not CLOSED.

## 12. Closure and correction

Closure readiness: verified, approvals complete, mandatory checklist
complete, documentation available, inventory reconciled, no unresolved
blockers, valid permission and scope. Each item shows confirmed /
missing / unavailable. Unknown readiness blocks closure. Normal eligible
closure is supervisor action; special risk/cost/shutdown closure follows
configured policy. Confirm with WO identity and consequences. CLOSED
detail becomes read-only. Chief with effective `wo:correct_closed` uses
dedicated correction dialog: field, original value, corrected value,
mandatory reason, additional approval when required. Preserve original
value and audit metadata. Correction does not reopen automatically.
Admin administrative correction is distinct from operational correction;
closed operational fields remain protected. No hard delete.

## 13. Interaction contract

  -----------------------------------------------------------------------
  Action                  UI                      Success behavior
  ----------------------- ----------------------- -----------------------
  Open draft              Confirmation if         Refresh OPEN state
                          consequential           

  Request approval        Review requirements     Show PENDING_APPROVAL

  Approve                 Decision dialog         Refresh actual policy
                                                  result

  Assign/reassign         Scoped selector         Refresh
                                                  assignment/history

  Start/resume            Explicit action         Refresh IN_PROGRESS

  Hold                    Mandatory reason        Refresh ON_HOLD

  Submit completion       Readiness review        Refresh
                                                  PENDING_VERIFICATION

  Reject completion       Reason and evidence     Refresh IN_PROGRESS

  Verify                  Evidence review         Refresh COMPLETED

  Close                   Readiness +             Refresh CLOSED
                          confirmation            

  Cancel/reopen           Reason + policy check   Refresh server-returned
                                                  state

  Correct closed          Dedicated before/after  Preserve CLOSED unless
                          form                    separate approved
                                                  action
  -----------------------------------------------------------------------

No generic editable status dropdown. Hide unauthorized actions; disable
authorized but currently invalid actions with explanation. Server must
return effective capability and current eligibility or equivalent
existing contract. No frontend role-only grant. Pending actions show
progress, prevent duplicate clicks, and retain context on failure. Toast
is supplemental; persistent inline result for critical operations.
Dialogs have descriptive titles, explicit verbs, cancel and focus
restoration.

## 14. Source workflow and authority

The following source excerpts retain conceptual workflow and role
restrictions; map to existing enums and permission definitions before
implementation.

## 8.1 Proposed Lifecycle

Map the following conceptual statuses to the existing database enum:

-   DRAFT
-   OPEN
-   PENDING_APPROVAL
-   APPROVED
-   ASSIGNED
-   IN_PROGRESS
-   ON_HOLD
-   PENDING_VERIFICATION
-   COMPLETED
-   CLOSED
-   CANCELLED

Do not introduce a parallel status system.

## 8.2 Status Transition Rules

-   Authorized creator: DRAFT to OPEN.
-   Authorized actor: OPEN to PENDING_APPROVAL when required.
-   Authorized approver: PENDING_APPROVAL to APPROVED.
-   Supervisor: OPEN or APPROVED to ASSIGNED, subject to approval
    policy.
-   Assigned Technician: ASSIGNED to IN_PROGRESS.
-   Assigned Technician: IN_PROGRESS to ON_HOLD, with reason.
-   Assigned Technician: ON_HOLD to IN_PROGRESS.
-   Assigned Technician: IN_PROGRESS to PENDING_VERIFICATION.
-   Supervisor: PENDING_VERIFICATION to IN_PROGRESS when rejected.
-   Supervisor: PENDING_VERIFICATION to COMPLETED when verified.
-   Supervisor: COMPLETED to CLOSED for eligible normal Work Orders.

High-risk, high-cost, or shutdown Work Order closure must follow
configured approval and closure policies.

Cancellation and reopening require explicit permission and a documented
reason.

Every transition must be validated on the server.

### Source role and permission matrix

## 5.1 ADMIN

Scope:

-   Global.

Allowed:

-   Read all Work Orders.
-   View administrative information.
-   Perform authorized administrative data corrections.
-   View audit records.
-   Export authorized records.

Default permissions:

-   `wo:read`
-   `wo:correct`
-   `wo:view_audit`
-   `wo:export`

Restrictions:

-   Cannot execute Work Orders.
-   Cannot assign operational tasks.
-   Cannot approve operational Work Orders.
-   Cannot approve maintenance expenses.
-   Cannot verify technician completion.
-   Cannot perform operational closure.
-   Cannot modify closed operational records directly.

## 5.2 CHIEF

Scope:

-   Global.

Allowed:

-   Read all Work Orders.
-   Create Work Orders.
-   Update operational information.
-   Approve Work Orders within approval authority.
-   Approve high-cost maintenance.
-   Approve shutdown activities.
-   Perform authorized closed Work Order correction.
-   View operational cost and audit information.
-   Export authorized records.

Default permissions:

-   `wo:read`
-   `wo:create`
-   `wo:update`
-   `wo:approve`
-   `wo:approve_high_cost`
-   `wo:approve_shutdown`
-   `wo:correct_closed`
-   `wo:view_cost`
-   `wo:view_audit`
-   `wo:export`

Restrictions:

-   Cannot approve own Work Order.
-   Cannot bypass mandatory approval stages.
-   Cannot silently overwrite closed Work Order records.

## 5.3 BUILDING_MANAGER

Scope:

-   Assigned buildings.
-   Own records within authorized building scope.

Allowed:

-   Read Work Orders within assigned buildings.
-   Review maintenance activities.
-   Approve high-cost Work Orders within configured authority.
-   Approve shutdown activities within configured authority.
-   View authorized maintenance costs.

Default permissions:

-   `wo:read`
-   `wo:approve_high_cost`
-   `wo:approve_shutdown`
-   `wo:view_cost`

Restrictions:

-   Cannot access unauthorized buildings.
-   Cannot approve own Work Order.
-   Cannot exceed approval limits.
-   Cannot execute technician tasks.
-   Cannot bypass Chief approval when escalation is required.

Ownership must not automatically grant cross-building access.

## 5.4 SUPERVISOR

Scope:

-   Assigned buildings.
-   Assigned teams.
-   Equipment family restrictions, where configured.

Allowed:

-   Read Work Orders within operational scope.
-   Create Work Orders.
-   Update operational information.
-   Assign eligible technicians.
-   Reassign eligible technicians.
-   Monitor execution.
-   Verify technician completion.
-   Reject incomplete execution.
-   Close verified normal Work Orders.

Default permissions:

-   `wo:read`
-   `wo:create`
-   `wo:update`
-   `wo:assign`
-   `wo:reassign`
-   `wo:verify`
-   `wo:reject_completion`
-   `wo:close`

Restrictions:

-   Cannot access unauthorized buildings or teams.
-   Cannot assign technicians outside authorized scope.
-   Cannot approve high-cost maintenance.
-   Cannot approve shutdown activities.
-   Cannot close Work Orders with unresolved approval requirements.
-   Cannot modify closed Work Orders.

## 5.5 TECHNICIAN / PETUGAS

Scope:

-   Own assigned Work Orders only.

Allowed:

-   Read assigned Work Orders.
-   Update permitted execution status.
-   Complete maintenance checklist.
-   Record findings.
-   Upload before and after photos.
-   Record spare parts usage.
-   Record working hours.
-   Submit completion for verification.

Default permissions:

-   `wo:read`
-   `wo:execute`
-   `wo:update_status`
-   `wo:checklist`
-   `wo:upload_photo`
-   `wo:use_parts`
-   `wo:submit_completion`

Restrictions:

-   Cannot read another technician's Work Orders unless explicitly
    assigned.
-   Cannot self-assign.
-   Cannot reassign Work Orders.
-   Cannot approve.
-   Cannot verify own execution.
-   Cannot close Work Orders.
-   Cannot modify approval records.
-   Cannot modify closed Work Orders.
-   Cannot change building or asset relationships.

------------------------------------------------------------------------

## 15. Role-aware presentation and security boundary

  -----------------------------------------------------------------------
  Role                    Primary workspace       Scope
  ----------------------- ----------------------- -----------------------
  ADMIN                   Register,               Global read subject to
                          administrative          permission
                          correction,             
                          audit/export            

  CHIEF                   Approval and authorized Global subject to
                          correction              authority

  BUILDING_MANAGER        Building maintenance    Authorized buildings
                          review, eligible        
                          high-cost/shutdown      
                          approvals               

  SUPERVISOR              Assignment,             Building + team +
                          verification, normal    configured equipment
                          closure                 family

  TECHNICIAN / PETUGAS    Assigned work and       Active assignments only
                          execution               
  -----------------------------------------------------------------------

Database grants and denials are authoritative. Static fallback only for
absent permission definition, never missing grant, revoked permission or
query failure. Default deny. Scope applies to KPI, table, filters,
search, detail, export, attachments, related records and every mutation.
Revocation takes effect on subsequent requests; clear stale protected
content on denial. Unknown role or invalid scope must not reveal data.
Division is not scope unless approved. Ownership cannot bypass building
restrictions. UI visibility is not a security boundary.

## 16. Component states and microcopy

  -----------------------------------------------------------------------
  State                               Treatment
  ----------------------------------- -----------------------------------
  Initial loading                     Stable skeleton matching layout;
                                      accessible loading text

  Refresh                             Keep authorized existing data only
                                      when context unchanged; indicate
                                      refresh

  Empty register                      "Belum ada Work Order." Authorized
                                      create action if relevant

  No search results                   "Tidak ada hasil yang sesuai."
                                      Reset filters

  Missing scope/access                "Anda tidak memiliki akses ke
                                      halaman ini." No record details

  Not found or inaccessible detail    Neutral message consistent with
                                      security policy

  Network/server error                "Data belum dapat dimuat." Retry

  Stale version                       "Work Order telah diperbarui.
                                      Tinjau perubahan sebelum
                                      melanjutkan."

  Missing dependency                  Explain unavailable integration
                                      without fabricated records

  Success                             "Work Order berhasil ditugaskan."
                                      Only after confirmation
  -----------------------------------------------------------------------

Use Indonesian microcopy if existing locale is Indonesian; English
equivalents if existing application uses English. Keep terminology
consistent: Work Order, Work Request, Supervisor, Technician, Approval,
Verification. Never expose stack traces, secrets or unauthorized
identifiers.

## 17. Responsive and accessibility

Breakpoints proposed: mobile \<640, tablet 640--1023, desktop
1024--1439, wide \>=1440 px. Mobile uses compact cards with title,
status, priority, asset/location, due and next action; secondary fields
in detail. Filters in accessible drawer. KPI grid two columns where
readable, one at narrow widths. Detail single column; no page-wide
horizontal overflow. Desktop tables may scroll within labelled region.
Sticky mobile action area must not obscure content or keyboard focus.
WCAG 2.2 AA target: normal text contrast 4.5:1, large text 3:1,
meaningful control boundaries 3:1. Prefer 44 px touch targets, minimum
24 px subject to standard exceptions. Keyboard navigation, visible
focus, logical heading order, semantic tables, labelled inputs,
announced sort/filter/result updates, dialog focus trap/restore, reduced
motion, no hover-only actions. Support 200% zoom and 320 CSS px reflow.
Actual accessibility testing remains required.

## 18. Reporting, motion and performance

Operational charts optional below register or separate existing
reporting surface. If supported: status distribution, due-date backlog,
verified/closed trend. Use actual scoped aggregates, accessible data
table alternative, explicit date range and timezone. No invented MTTR,
SLA compliance or utilization definitions. Avoid pie charts with many
categories. Use restrained 120--200 ms transitions; reduced motion
removes nonessential animation. Server pagination and lazy loading of
evidence/history where supported. Avoid loading large attachment
galleries by default. Preserve layout during refresh. Performance
budgets require real measurements.

## 19. Design QA and acceptance

  -----------------------------------------------------------------------
  ID                                  Acceptance scenario
  ----------------------------------- -----------------------------------
  UI-01                               All eleven required KPIs available,
                                      scoped and accurate

  UI-02                               All source list fields accessible
                                      through authorized columns/detail

  UI-03                               All required filters work without
                                      unauthorized options

  UI-04                               Pagination/sort/filter and back
                                      navigation preserve context

  UI-05                               All 17 detail sections represented
                                      with field permissions

  UI-06                               Direct creation and source
                                      conversion handle
                                      validation/duplicates

  UI-07                               Nullable room remains valid

  UI-08                               Assignment candidates and
                                      reassignment respect scope

  UI-09                               Technician can complete assigned
                                      execution on mobile

  UI-10                               Mandatory completion blockers are
                                      actionable

  UI-11                               Approval authority, self-approval
                                      and reapproval restrictions
                                      respected

  UI-12                               Verification rejection and success
                                      reflect actual state

  UI-13                               Closure blocked until all
                                      applicable requirements pass

  UI-14                               Closed correction preserves
                                      original values and history

  UI-15                               Revocation removes access and stale
                                      protected data

  UI-16                               Export, attachments and cost/audit
                                      data respect permissions

  UI-17                               Loading, empty, denied, error and
                                      conflict states distinguishable

  UI-18                               Keyboard, screen reader, contrast,
                                      zoom and responsive checks pass

  UI-19                               No duplicate sidebar, status system
                                      or replacement dependency

  UI-20                               No simulated production data or
                                      unconfirmed success
  -----------------------------------------------------------------------

Source security suites WO-AUTHZ-001--008, WO-RBAC-001--016 and
WO-SCOPE-001--016 remain mandatory alongside source workflow tests. UI
QA does not replace backend tests. All acceptance scenarios are NOT
TESTED at design stage.

## 20. Handoff and implementation priority

P0: inspect shared shell, routes, tokens, permission catalog, scope,
enums and schema; confirm effective capabilities. Build scoped register,
detail and core states only after security contracts are available. P1:
creation/edit, assignment, technician execution and evidence. P2:
approval, verification, closure and authorized correction; do not
release workflow with missing mandatory controls. P3: export, reporting
refinements, density and optional integrations where approved. Use
existing Next.js 16 App Router, React 19, TypeScript and Tailwind CSS 4
conventions. Reuse components and existing dependencies. No application
code is included in this document.

## 21. Decisions requiring confirmation

-   Existing routes, token names, supported themes and component
    library.
-   Existing priority/type/status enums and unique numbering format.
-   Open backlog definition, overdue eligibility, SLA clock and
    timezone.
-   Required form fields, evidence formats/limits and safety
    documentation.
-   Approval thresholds, hierarchy, emergency policy,
    rejection/cancellation/reopening transitions.
-   Special closure authority, administrative correction boundaries and
    correction approval.
-   Assignment cardinality, eligibility and inventory reconciliation
    behavior.
-   Export format, field-level access and audit visibility.
-   PM, WR, inventory and attachment integration availability.

Proposed defaults (not production policy): four prominent KPI cards,
25-row page, newest-first sort, 300 ms debounce, detail tabs, responsive
breakpoints, fallback visual tokens, Indonesian sample microcopy. No
repository, live schema, permission engine or running UI was inspected.
Contrast, usability and workflow tests have not been executed. This
specification is a design deliverable, not evidence of implementation
PASS.
