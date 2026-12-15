# Team Duck Technical — native macOS beta 1.0.0

A single macOS app with the existing Team Duck Technical website and an integrated EventKit calendar workspace. No helper, custom URL scheme, Google OAuth, clipboard setup, or calendar profile is needed. The web edition and existing production data remain unchanged.

## Flow
1. Open Team Duck Technical and sign in using the existing Team Duck account.
2. Select **Ligar agenda** in the application. In this admin beta, the web page requests a device-bound, one-use association securely in the existing authenticated session. Native code consumes it directly; there are no manual fields.
3. Grant the Mac calendar permission once when prompted. Select an artist and the existing calendar from the Mac (account names are shown locally).
4. Compare dates before importing. Confirm the association and import the previewed missing dates. Enable automatic original-to-Team-Duck updates if desired. Changes written to the original calendar always require separate confirmation, conflicts and removals are kept for review, and no deletion is implemented.

The native app uses the same service and user ownership as the web app. Keychain credentials and local mappings are scoped to the signed-in account; main-frame HTTPS origin checks gate native messages. Logout stops local synchronization. Calendar lists are displayed locally; only selected calendars are used for comparison. Automatic sync runs while the app is open and authenticated. Admin-only native beta until physical-Mac tests pass; technicians retain the existing web-device option.

## Distribution
The build creates a universal Intel / Apple Silicon app targeting macOS 13+. The beta is ad-hoc signed and **not notarized**. A public release requires Developer ID signing and Apple notarization (or App Store distribution); do not disable Gatekeeper globally. The current installed web shortcut is not automatically converted to a native app. Users install the single new app once; the existing account and server data remain unchanged.

## Tests
The workflow runs reconciliation tests, JavaScript bridge tests, universal macOS compilation, signature verification, a launch smoke test on the CI runner and disk image verification. A launch smoke test is not a test of the user's real calendars; real EventKit permission and selected shared-calendar workflows must be tested on a physical Mac.
