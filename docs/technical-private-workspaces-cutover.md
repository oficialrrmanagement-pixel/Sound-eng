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
- An accepted request creates a new, private work record for the recipient with
  only the event details necessary to do the work. No fees, financial notes,
  client billing data, documents or calendar identifiers are copied. Any
  payment/fee agreed privately is recorded separately by each technician.
- The pending offer shares its operational event details only between its two
  participants. No admin exception. Future workflows for accepted-event
  changes/cancellation must explicitly notify both participants; the initial
  foundation prevents accepting stale or duplicate requests.

## Existing data and compatibility

An initial count on 2026-12-15 found 73 works, none missing all possible owner
references; three had a substitute and none had conflicting non-null
owner/principal IDs. This is a read-only observation, not a migrated dataset.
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
  settings, presence and requests; availability and atomic private-copy
  acceptance. This is additive and is not the complete privacy cutover.
- supabase/functions/technical-private-workspace/index.ts: staged Auth-checked
  minimal-output API. Future audit required before live deployment.
- technical-private-workspace.js: staged UI module; NOT linked to live HTML.
- tests/technical-private-workspace.test.mjs: PGlite synthetic fixture exercising
  owner-only search, direct client denial, busy candidates, admin rejection,
  recipient acceptance and zero source fee transfer. Install
  @electric-sql/pglite@0.3.15 in an isolated test directory to run. The test
  fixture is not a full clone of production triggers or policies.

