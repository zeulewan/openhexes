# Optional accounts

Local guest play works with static files alone. A signed-in player can save an editable flag, castle color and named maps. The account tracks games, wins, win rate, average and best scores, the longest road at the end of a game, resources collected, knights played and the last ten scores. Spectators and unfinished matches earn no results. The login name is separate from the public player name. The game sends the displayed flag and color to the room. The account API keeps the login and personal totals separate from room traffic.

## Local development

Run `npm run dev` on Node.js 24 or newer. Open [the local game](http://127.0.0.1:8000/) and choose **Personal settings**. The server binds only to the IPv4 loopback interface. It stores a SQLite database and a randomly generated key in `~/.openhexes/local`. Keep both files together across restarts. Set `OPENHEXES_DATA_DIR` to use a separate test directory or `PORT` to change the listening port. Use test passwords here. Only this adapter translates the secure session cookie for loopback HTTP.

To test cross-platform sync, run a Debug build on a booted iPhone simulator. Launch it against the local server with the following command.

```sh
SIMCTL_CHILD_OPENHEXES_DEV_PORT=8000 xcrun simctl launch --terminate-running-process booted com.openhexes.ios
```

## My maps

Use **Map editor** to name, save and edit boards. Guests save maps on the current device. Signed-in players save up to 100 named boards in a separate, private account library. A shared link contains a copy of the map name and tiles. Anyone with that link can view it and save a copy. Editing or deleting a map leaves previously shared copies unchanged. The iPhone editor accepts links through **Import map**. Both editors also read older map codes.

## Friends

The local server adds Friends on restart. For an existing hosted account service, apply just the five new `CREATE ... IF NOT EXISTS` statements in [accounts.sql](accounts.sql), from `friendships` through `invitation_expiry`, to the account database. The table and four indexes are additive. Keep the existing account Worker route, bindings, secrets and compatibility settings. Bundle [accounts.mjs](accounts.mjs) with [friends.mjs](friends.mjs) and its existing shared map validation imports. Roll back by restoring the prior Worker version and retaining the table. Room services and existing invitation links require no changes.

Use authenticated `POST /api/account/friends` with the session cookie, `X-OpenHexes: 1` and a JSON body containing the signed-in player's exact `username` and `generation` (an empty string for legacy accounts). Both fields are required. The default action `list` returns `friends`, `incoming`, `outgoing`, `blocked` and `invites`. Each entry contains the canonical account username. Received invitations also include `code` and `expires` in Unix seconds. The lightweight action `count` returns only the combined number of incoming requests and active received invitations as `{count}`.

Use `action: "search"` on explicit submission with one complete account username as `target`. The service matches case-insensitively and returns only `{username}`. Existing names of up to 24 characters remain searchable. A missing account or a block in either direction returns the same `404 unavailable`. A self lookup or malformed input returns `400 invalid`. Room nicknames are editable and cannot verify a player's account.

Other actions take a full account username as `target`, matched case-insensitively, and return the updated lists.

- Use `request`, `accept`, `decline` and `cancel` to manage requests. Crossed requests become a friendship. Each account can have 100 friends, 25 outgoing requests, 50 incoming requests and 100 blocks.
- Use `remove` to end a friendship or `block` to prevent future requests and invitations. Either clears the current invitation. Only the person who set the block sees it and can `unblock`. Unblocking leaves the players disconnected.
- Use `invite` with a six-character uppercase room `code` for an existing friend. A new invitation replaces any previous one for the pair. The recipient can `dismiss` by sender username. The account service checks the code format. The room service handles joining. Invitations expire after 15 minutes and expired codes are cleared in batches on subsequent invitations.

The endpoint accepts at most 1 KiB. In addition to the normal account rate limit, `LOGIN_LIMIT` uses separate keys per IP and player for searches, sending a request or invitation or block, and responding to existing relationships. Failed lookups also count. There is no player directory. Deleting an account removes its friendships, blocks, requests and invitations.

## Hosted accounts

The static release tool only packages the game client. Deploy the account service separately before enabling sign-ins on a public site.

1. Create a private D1 database and apply [accounts.sql](accounts.sql), or reapply it to add tables to an existing database. Bind it to [accounts.mjs](accounts.mjs) as `DB`. Bundle the Worker with its shared map validation imports from `js/engine`.
2. Set the Worker's encrypted `PEPPER` secret to a random value of at least 32 characters. Keep a secure backup. Changing or losing this secret invalidates the stored password verifiers. Never put it in the game, checkout or logs.
3. Configure separate rate limiting bindings `AUTH_LIMIT` and `LOGIN_LIMIT` with distinct namespace IDs. Start with 100 requests and 15 sign-in or sign-up attempts per IP per 60 seconds respectively. The service fails closed without these bindings.
4. Deploy the ES module over HTTPS on the same host as the game, restricted to `/api/account/*`. Use the canonical site host for sign-in. The iPhone release uses `https://openhexes.com/api/account/`. Disable public preview URLs and avoid logging request bodies and cookies. Check provider limits and billing before provisioning.
5. Verify registration, sign-out, signing in on a second device and editing a flag in both directions. Finish a match and verify one result per account and match. Play a guest game with the service unavailable.

Names are case-insensitive. Players choose a password of 8–128 characters. There is no email or recovery flow. Passwords use a keyed hash and salted PBKDF2 verifier. The service stores only a digest of each 30-day session token. The HTTPS cookie uses HttpOnly, Secure and SameSite=Strict. Signing out revokes that device's session. The service stores uploaded art as the rendered 120 × 80 flag. Scores come from clients, so use them for personal records only. In a shared-device game the account tracks the first seat. Guest games and bot demos do not earn account stats.

## Support and deletion

The public pages are at [Support](https://openhexes.com/support/) and [Privacy](https://openhexes.com/privacy/). The support form writes to the private `support_requests` table, with no public lookup route. Check that inbox in D1 for reports and privacy requests. It does not send email notifications. The reference is a receipt, not proof of account ownership. Delete resolved reports when no longer needed.

Players can delete their own accounts after confirming their password. The database deletes sessions, saved maps and match records along with the account. A fresh registration gets a new storage identity so that queued changes from a deleted account cannot be applied to its replacement.

# Six-character rooms

All new online games use a WebSocket at `/api/rooms/v1/CODE`. Each code selects one SQLite-backed Cloudflare Durable Object. The server assigns seats, creates the game and secret decks, validates actions, runs bots and settles timeouts. It saves each transition before acknowledging it. Clients receive only their seat's view. Spectators receive a public view. A command's match ID and revision protect against replay after a disconnect. Room credentials are random per room. Share only the invitation URL.

An absent leader has 12 seconds to reconnect. The remaining players can wait, put a bot in the seat or retire it if two other players remain. A player can reclaim a bot seat. A manual pause stays in effect on reconnect. When all players leave, the match pauses automatically. Empty lobbies expire after 30 minutes and abandoned games after 24 hours. Spectators do not extend these limits.

## Testing and deployment

1. Run `npm run dev` and open separate browser profiles at `http://127.0.0.1:8000`. Local rooms use workerd and persist under the development data directory in `rooms/`. Use `npm test` for the full suite including hibernation and restart. For an extended run use `OPENHEXES_MATCH_SIMULATIONS=2500 node --test tests/server-match.test.mjs`.
2. Bundle with `node tools/build-rooms.mjs > /tmp/rooms.mjs`. Deploy the ES module as its own Worker with compatibility date 2026-11-10. Bind `ROOMS` to the exported `Room` class. Apply one initial migration with `new_sqlite_classes: ["Room"]`. Keep the same namespace across upgrades.
3. Apply `rooms.sql` to the usage D1 database. Bind it as `COUNTS` and add a daily cron shortly after midnight UTC. Bind `LIMIT` to a separate rate limiter with 40 upgrades per IP per minute. Disable logs and workers.dev. Route only `openhexes.com/api/rooms/v1/*`. Use a separate namespace and Worker for tests, with `QA=enabled`, no counters or cron and only the `/api/room-test/v1/*` route.
4. Verify reconnects, a completed game, the previous release and the new app downloads before switching the site. Retain versioned invitations and five-character peer rooms. To roll back the front end, restore the previous Pages deployment and keep the room service running for clients already using it. Preserve existing API versions and storage while there are active rooms.

## Optional iPhone turn notifications

Turn alerts are off when the room Worker has no APNs credentials. Existing clients need no changes to keep playing. Enabling alerts involves these steps.

1. Enable Push Notifications for the Apple App ID `com.openhexes.ios`. Sign the app with a matching `aps-environment` entitlement and provisioning profile. Update privacy disclosures for the device token and explain the opt-in before launch.
2. Use an [Apple Push Notification service signing key](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns). The App Store Connect upload key cannot authenticate to APNs. Add `APNS_TEAM_ID`, `APNS_KEY_ID` and the full PKCS#8 PEM from the .p8 file as `APNS_PRIVATE_KEY` using the **room Worker’s secret bindings**. Keep them out of source, local fixtures, builds and shell history. For separate development credentials, supply `APNS_SANDBOX_KEY_ID` and `APNS_SANDBOX_PRIVATE_KEY` with the same team ID. Without that pair, sandbox requests use the primary key, which must support that environment. An isolated QA Worker can use just the team ID and sandbox pair.
3. Keep request logs and tracing disabled. APNs uses the device token in the outbound URL. Deploy the compatible room Worker first. Verify on an opted-in physical iPhone with the app in the background, then test foreground suppression, tapping an alert, disabling alerts, leaving, reconnecting and transferring a seat. Verify both the development sandbox and the production endpoint used by TestFlight. [Apple requires HTTP/2](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns). The deployed Cloudflare proxy negotiates the transport for Worker fetches. [Local workerd differs](https://github.com/cloudflare/workerd/issues/4841). Run `node --test tests/turn-alerts.test.mjs` for isolated tests with an intercepted APNs request. A real delivery still needs verification on the deployed route.
4. To disable, remove the APNs bindings from the room Worker while keeping the cleanup code deployed. Each room deletes its subscription data on its next activation. No database migration or new cron job is required.

Only authenticated players receive `turnAlertsSupported: true` on the WebSocket welcome. After the first snapshot, send `{type:"turnAlerts", turnAlerts:{token, sandbox}}` to subscribe or `{type:"turnAlerts", turnAlerts:null}` to opt out. The server derives the member from the live socket. Registration changes neither the game revision nor the public view. A late subscription can catch the current placement or roll. The server records one attempt per opportunity before sending. Settlement and road share an alert. A new placement or new roll gets its own alert. The lock screen says “Your turn”. The payload also contains a room code for reopening the game. Delivery is best effort with a per-room collapse ID, an expiry of at most 30 seconds and no retry of stale turns.

The room stores device tokens in a separate private Durable Object record. The server removes a token on opt-out, permanent APNs rejection, deliberate departure, socket replacement, removal, bot takeover or room expiry. Empty rooms drop all tokens immediately. Connected players can keep alerts across rematches in the same party. During an active game, a phone that loses its connection can remain registered for up to an hour, cleaned up at the next room event or regular sweep. Only a receipt for the last attempt is needed to suppress repeats across hibernation and reconnects.

## Operations

In the private usage database run `SELECT * FROM online_now` for unpaused matches, connected human seats and today's starts and finishes. Run `SELECT * FROM room_days ORDER BY day DESC LIMIT 30` for daily totals. These server counts exclude spectators and do not depend on optional device reports. Updates are asynchronous. A random receipt protects each change against retries. Daily totals expire after 90 days. Receipts expire after three UTC days.

Use Cloudflare's Durable Objects metrics to check requests, GB-seconds, SQLite rows read and written, storage and exceptions for the account. Include alarms when budgeting writes. Run `node tools/room-usage.mjs` with `CLOUDFLARE_ACCOUNT_ID` and a read-only analytics token in `CLOUDFLARE_API_TOKEN` to compare estimates with the free allowances. Exit code 1 means an error was observed or a metric reached 80%. Exit code 2 indicates missing data. If usage approaches a limit, set the Worker variable `DRAIN=enabled` to stop new room creation. Existing room codes and local play remain usable. Remove the variable when capacity returns.

The current clients do not send usage reports or access analytics preferences. The room Worker uses the network address for connection rate limiting, then forwards only the WebSocket upgrade to the room. Do not interpret connected seats as unique players. Offline and peer-hosted games are outside these counts.

# Compatibility with optional reports from earlier clients

The 1.1.0 clients offer an opt-in on the menu or in personal settings. The anonymous collector has no access to account data. Only a five-character room host or a local game reports a start or finish. Clients in six-character rooms contribute only to activity if enabled. Keep server match totals separate from device activity. Joining, spectating, restoring a save and returning to a lobby do not start a new game. Finishes of restored saves contribute to the finish count but have no duration. The map breakdown counts starts only. No map names, seeds, player names, invitation links, account or room identifiers go to the collector.

To check activity, open the **openhexes-usage** database in Cloudflare D1 Studio with an authorized account. The collector has no public read API. Run these queries separately.

```sql
SELECT * FROM playing_now;
SELECT * FROM usage_summary;
SELECT * FROM daily_usage ORDER BY day DESC LIMIT 30;
SELECT facet, category, sum(starts) AS games_started, sum(finishes) AS games_finished
FROM games WHERE day >= date('now', '-6 days') AND facet <> 'all'
GROUP BY facet, category ORDER BY facet, games_started DESC;
```

The first row of `playing_now` is the current, incomplete two-minute UTC window. The next is the last full window. Do not add them. The estimate counts reporting devices with a game in the foreground, excluding spectators, demos and paused games. A shared tablet counts once. Online games count active hosts who opted in. Today's summary includes the current calendar week (Monday start) and month. Returning devices reported playing on an earlier UTC day. These estimates use the last play interval on the device. Clearing storage, switching devices, multiple tabs, clock differences, loss of connectivity, opting out or an untrusted client can affect them. They cannot identify individual people or determine exact retention.

For deployment, apply `usage.sql` to a dedicated D1 database and bind only that database as `DB` in the `usage.mjs` Worker. Bind a separate `USAGE_LIMIT` rate limiter (60 requests per minute per location with a shared key). Disable Worker logs, previews and the public workers.dev domain. Route only `/api/usage` on the game origins and schedule the daily cleanup shortly after midnight UTC. Keep the allowlist restricted to historical clients that offered this option. Keep the privacy policy and store disclosures accurate for versions still in use.

# Optional TURN relay for older five-character rooms

The game works over direct WebRTC connections with a static web host. On room creation or join, the browser checks its own origin for `POST /api/ice`. The iPhone checks that path at `https://openhexes.com`. The clients continue with STUN if the endpoint is missing or unreachable.

`ice.mjs` is a separate Cloudflare Worker. Staging a game release does not deploy this Worker or create a TURN key. [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/pricing/) includes a shared monthly allowance and bills for excess traffic. The credential rate limit below cannot cap bandwidth or guarantee free service. Keep the Worker and TURN key disabled for a strictly free deployment.

For installations that accept metered TURN traffic:

1. Create a dedicated [Realtime TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/). Configure the Worker with its ID as `TURN_KEY_ID` and its API token as the encrypted secret `TURN_KEY_API_TOKEN`. Keep both out of the game bundles.
2. Add a [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) named `ICE_LIMIT` with its own namespace. A starting limit of 30 requests per 60 seconds per IP accommodates multiple players on the same network. This is an anonymous endpoint. Origin checks and rate limits reduce abuse but do not authenticate callers.
3. Deploy the ES module with compatibility date 2026-12-14. Route only the game hosts' `/api/ice` paths to it, including the www host if used. Disable public preview URLs. Keep secrets and all credential responses out of logs.
4. Verify the endpoint returns non-cacheable, time-limited ICE servers. Test two clients with relay-only transport, inspect the selected ICE candidate pair, then disconnect and rejoin. Check that the guest retains the same seat. With the endpoint disabled, test a direct game as well.

The shared client refreshes credentials for new peer connections before expiry. Host state and saves remain on the host device.
