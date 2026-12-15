# Team Duck Technical — áreas privadas (staging)

Status: foundation only. DO NOT merge, deploy the Edge Function or link the
staged UI on production until the coordinated access-control cutover below is
complete. The existing production database and accounts are untouched.

## Product rules, confirmed by the owner

- An account is a private workspace for a **Técnico**. Existing "Parceiro" and
  "Substituto" accounts become Técnicos; keep user IDs and credentials unchanged.
  An administrator may have their own private technician workspace, but never
  gets privileged access to another workspace through the app.
- A separate administration screen shows users, registration/account status and
  presence. Presence means the app was active over the last three minutes, not
  precise tracking or a strict proof that the person is at their device.
- No administrative or technician access to another technician's agenda,
  customers, private profile documents, income, receipts, invoices or totals.
- The separate "add substitute" form and bundled financial split are replaced by
  opt-in substitute settings, job-based availability and explicit requests.
- Search reveals only enabled candidates with a matching function, and a binary
  availability result for the chosen upcoming job. No schedule reasons or
  other events are exposed. A requester must own that job.
- The requesting technician enters the **offered cachet (EUR)** before sending.
  The recipient sees that amount, never the source cachet. Acceptance creates
  a detached, private work record with the offered amount as its own fee.
  No original fee, billing details, financial notes or external calendar IDs
  are copied. The source technician sees their own client fee and their own
  accepted outgoing substitution offer; incorporate the latter in their own
  accounting without sharing the original fee.
- Active acceptance grants the recipient a read-only technical artist area:
  rider/audio/image/stage plot/technical files (automatically), plus explicitly
  selected generic documents. Artist name and technical photo only, no
  original artist billing fields. Generic files need explicit selection
  because the current categories can contain invoices; filenames/categories
  cannot establish a file's content. The UI warns the requester not to select
  financial documents. Only approved files from the exact artist are signed
  by the server, with short-lived 300-second URLs. Newly uploaded technical
  files are visible during the active grant. Downloads already made cannot
  be remotely recalled; existing signed URLs remain valid until expiry.
- Access ends at the work's end, account deactivation, source cancellation,
  recipient withdrawal, or material event changes. If a date, venue or other
  essential work detail changes, the old proposal/accepted recipient copy
  is cancelled and a new proposal is required, rather than silently booking
  the recipient at a changed time. Historical private accounting is retained.
- The pending offer shares its operational event details only between its two
  participants. No admin exception. The staged foundation cancels stale proposals and shows the updated status. Actual push/email notification delivery after changes is still to be integrated/tested.

## Existing data and compatibility

An initial count on 2026-12-15 found 73 works, none missing all possible owner references; three had a substitute and none had conflicting non-null owner/principal IDs. A subsequent artist-link audit found one work referencing an artist with a different owner, and 27 works referencing artists with a secondary owner. The cutover guard blocks the release until mismatched ownership is reconciled. Preserve each technician's own records and reconcile shared materials without exposing original financial fields. This is a read-only observation, not a migrated dataset.
Recheck at cutover. Resolve the ownership of each legacy artist, work, document
and legacy assignment; retain historic finance in the rightful private space.
Handle the three legacy substitutions with participant-specific snapshots, not
copies of the original total. Keep old credentials, device IDs, calendar tokens
and app origin; treat existing signed invitations according to the new privacy
policy. For compatibility initially map the technical UI label to the existing
internal partner role; convert existing substitute accounts and their
permissions without broadening access to other users.

## Security cutover: required before enabling staged UI

1. Export encrypted backup/restore point using authorised project tooling.
   Check constraints, triggers, ownership and legacy rows in an isolated
   staging copy; record counts and reconcile per-owner, never print financial
   data in logs.
2. Enforce ownership in BOTH RLS access and write checks for concerts and artists.
   Do not grant the admin role a blanket exception. The original owner retains
   own finances; assigned technicians only see the private, sanitised copy,
   not the underlying financial row. Remove old shared-owner/assigned read and
   admin-all policies. Prevent ownership reassignment, cross-owner artist links
   and edits of another user's role, permissions, activation or ownership via
   directly editable profile columns. All active users must be able to manage
   own workspace. Remove obsolete manual substitute fields and legacy links.
3. Restrict billing_details, profile_documents, artist_files, travel documents,
   calendar events and connections, archives, assignments, document-share audit,
   calendar links, other sensitive tables and all Storage paths to their
   rightful owners. Existing artist-files policies include global read;
   existing admin exceptions on documents must be replaced, not hidden in UI.
   Check private bucket flags and invalidate/expire old publicly shared links.
4. Audit all public views (including concert_financial_access,
   concert_financial_allocations, artist_directory, schedule_conflicts).
   Use security_invoker views with owner-only base policies or revoke them and
   replace with scoped RPCs. Audit/restrict SECURITY DEFINER functions,
   particularly artist_owner_candidates, partner_team_picker, old invitation
   and artist-assignment permissions. No client-callable privileged function
   may allow a caller to read/modify unrelated users.
5. Audit the existing service-role Edge Functions, including
   save-billing-details, update-team-member, create-assignment-share-link,
   create-concert-share-link, send-concert-invite, concert-invite,
   concert-response, assignment-response, send-whatsapp-concert-invite,
   Google and CalDAV/device functions, push delivery and old user/invite
   functions. These bypass RLS; require explicit authenticated ownership and
   participant checks, minimal projections, and eliminate legacy admin
   financial/document bypass. Do not remove unrelated Team Duck software
   functions. Prevent client calls to obsolete APIs, including cached versions
   of this web app. Never expose the service-role key.
6. Apply the staged foundation migration and deploy
   technical-private-workspace with verify_jwt=true. Only the authenticated
   server can access the new tables; users never send the actor identity.
   Enable presence and the staged module in index.html AFTER the legacy
   restrictions are in effect. Adapt the existing app's load/render and
   profile navigation to the new private model; remove role preview,
   administrative financial summaries, cross-team pickers, manual substitute
   insert and legacy substitution fee fields. Preserve own agenda, clients,
   financial reports, exports, devices, and own documents. The admin screen is
   only the account-status directory; account changes through a narrow admin
   API if needed, never another profile's documents or finances.
7. Actual staging integration tests: use two test technicians plus an admin,
   closed/inactive accounts, direct REST and RPC calls, Storage URLs, device
   CalDAV, Google links, stale clients, legacy invitations and all supported
   frontend sections. Test accepted requests, stale events, conflicts, parallel
   accept, cancel, changes after acceptance, deletion/archive behavior and
   backups. Test financial rollups, migration counts and ownership before
   production. Supabase service/dashboard administrators remain capable of
   database access; stronger protection from infrastructure administrators
   would require a separate client-side encryption design.
8. Keep old app domain and installation identity. Deploy UI and API in a
   coordinated release; do not announce a private production system before
   server-side tests succeed.

## Foundation files

- database/technical-private-workspaces-foundation.sql: service-only substitute
  settings, presence, proposals with fee and technical-file grants; availability,
  atomic private-copy acceptance and revocation when essential details change.
  This is additive and is not the complete privacy cutover.
- database/technical-private-workspaces-ownership-cutover.sql: tested draft of
  owner-only RLS and Storage access. Contains a preflight guard against unresolved
  cross-owner work/artist links. DO NOT apply to production until legacy data and
  privileged Edge Functions are migrated and end-to-end tested.
- supabase/functions/technical-private-workspace/index.ts: staged Auth-checked
  minimal-output API. Future audit required before live deployment.
- technical-private-workspace.js: staged UI module; NOT linked to live HTML.
- tests/technical-private-workspace.test.mjs: 16 PGlite synthetic test groups.
- tests/technical-private-workspace-api.test.mjs: 8 API test groups with mock
  Supabase/Auth/Storage injected in Node (Node 24 required for TypeScript stripping).
- tests/technical-private-workspace-ui.test.mjs: 5 jsdom interaction test groups.
- tests/technical-private-workspace-ownership.test.mjs: 5 PGlite RLS/Storage policy
  groups including the cross-owner preflight guard. The schema fixture is
  representative, not a full production clone.
- Run in tests/ with Node 24, npm ci, then npm test. 34 groups pass in staging.
  No real email, external calendar, downloaded production file, live account
  or full production migration was exercised.

