# Team Duck Technical — calendar provider acceptance

**Staging only.** This package is not wired into the production application or database.
The existing Google importer and production deployment must remain unchanged during these tests.

Run:
```sh
npm ci
npm test
```

The automated fixtures cover iCloud CalDAV and Microsoft Graph discovery,
read-only retrieval, pagination, recurring event identities, all-day dates,
DST, failures, OAuth PKCE and token renewal, and conservative import planning.
Fixtures simulate provider responses; they are not live-account tests.

## Configuration gates

- Google: Google Auth Platform > Audience must be External / In production for
  independent technicians; complete applicable verification for Calendar access.
- iCloud: use a supported Apple authorization route, or a separately generated
  app-specific password in a protected product flow, never a main Apple password.
  Require explicit consent before encrypting any credential for server-side sync.
  The current production iCloud component is admin-only preview.
- Microsoft: register a dedicated application in Microsoft Entra, supporting
  organisational and personal Microsoft accounts. Configure a precise HTTPS web
  callback and delegated read scopes `User.Read`, `Calendars.Read`,
  `Calendars.Read.Shared`, plus `offline_access` and OIDC. Keep the client secret
  exclusively on the server. Account confirmation must bind the encrypted token,
  OAuth state, and PKCE verifier to the currently authenticated Team Duck user.
  The current staging adapter is not yet attached to the application OAuth route.

## Real acceptance tests (each provider)

1. An approved non-admin technician connects an account unrelated to sign-in.
2. Select a test calendar shared into that account and one owned calendar.
3. Import existing dates; add one all-day event and one timed event.
4. Close the app; verify new events arrive after the background worker runs.
5. Change time/location; check the same record is updated, not duplicated.
6. Move a recurring instance; check its stable identity and correct time zone.
7. Revoke authorization; verify an alert and no deletion; reconnect and recover.
8. Check results from another signed-in device, and a different user, to verify privacy.
9. Remove a source event: require review, do not delete work or finance data.
10. Verify dates beyond the initial snapshot horizon and pagination. If an unknown
    time zone, truncated provider response, unsupported recurrence or missing event
    occurs, do not silently advance a synchronization cursor.

## Next engineering gate

The current production tables/functions support Google only. Before enabling
the staged adapters, introduce provider-scoped identities and an authenticated
credential-confirmation flow, transactional owner-only persistence, lease/retry
handling, a full snapshot/delta strategy and user-visible review. Unknown/custom
Microsoft time zones and incomplete CalDAV expansion intentionally fail closed
rather than inventing dates. No Microsoft or Apple app credential is stored here.

Reference:
- https://support.apple.com/en-us/102654
- https://learn.microsoft.com/en-us/graph/auth-register-app-v2
- https://learn.microsoft.com/en-us/graph/api/calendar-list-calendarview
- https://learn.microsoft.com/en-us/exchange/sharing/manage-calendar-delegate-access
