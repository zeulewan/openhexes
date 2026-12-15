# Optional accounts

Guest play works with static files alone. A signed-in player can save an editable flag, castle color and named maps. The account tracks games, wins, win rate, average and best scores, the longest road at the end of a game, resources collected, knights played and the last ten scores. Spectators and unfinished matches earn no results. The login name is separate from the public player name. The game sends the displayed flag and color to the room. The account API keeps the login and personal totals separate from room traffic.

## Local development

Run `npm run dev` on Node.js 24 or newer. Open [the local game](http://127.0.0.1:8000/) and choose **Personal settings**. The server binds only to the IPv4 loopback interface. It stores a SQLite database and a randomly generated key in `~/.openhexes/local`. Keep both files together across restarts. Set `OPENHEXES_DATA_DIR` to use a separate test directory or `PORT` to change the listening port. Use test passwords here. Only this adapter translates the secure session cookie for loopback HTTP.

To test cross-platform sync, run a Debug build on a booted iPhone simulator. Launch it against the local server with the following command.

```sh
SIMCTL_CHILD_OPENHEXES_DEV_PORT=8000 xcrun simctl launch --terminate-running-process booted com.openhexes.ios
```

## My maps

Use **Map editor** to name, save and edit boards. Guests save maps on the current device. Signed-in players save up to 100 named boards in a separate, private account library. A shared link contains a copy of the map name and tiles. Anyone with that link can view it and save a copy. Editing or deleting a map leaves previously shared copies unchanged. The iPhone editor accepts links through **Import map**. Both editors also read older map codes.

## Hosted accounts

The static release tool only packages the game client. Deploy the account service separately before enabling sign-ins on a public site.

1. Create a private D1 database and apply [accounts.sql](accounts.sql), or reapply it to add tables to an existing database. Bind it to [accounts.mjs](accounts.mjs) as `DB`. Bundle the Worker with its shared map validation imports from `js/engine`.
2. Set the Worker's encrypted `PEPPER` secret to a random value of at least 32 characters. Keep a secure backup. Changing or losing this secret invalidates the stored password verifiers. Never put it in the game, checkout or logs.
3. Configure separate rate limiting bindings `AUTH_LIMIT` and `LOGIN_LIMIT` with distinct namespace IDs. Start with 100 requests and 15 sign-in or sign-up attempts per IP per 60 seconds respectively. The service fails closed without these bindings.
4. Deploy the ES module over HTTPS on the same host as the game, restricted to `/api/account/*`. Use the canonical site host for sign-in. The iPhone release uses `https://openhexes.com/api/account/`. Disable public preview URLs and avoid logging request bodies and cookies. Check provider limits and billing before provisioning.
5. Verify registration, sign-out, signing in on a second device and editing a flag in both directions. Finish a match and verify one result per account and match. Play a guest game with the service unavailable.

Names are case-insensitive. Players choose a password of 10–128 characters. There is no email or recovery flow. Passwords use a keyed hash and salted PBKDF2 verifier. The service stores only a digest of each 30-day session token. The HTTPS cookie uses HttpOnly, Secure and SameSite=Strict. Signing out revokes that device's session. The service stores uploaded art as the rendered 120 × 80 flag. Scores come from clients, so use them for personal records only. In a shared-device game the account tracks the first seat. Guest games and bot demos do not earn account stats.

## Support and deletion

The public pages are at [Support](https://openhexes.com/support/) and [Privacy](https://openhexes.com/privacy/). The support form writes to the private `support_requests` table, with no public lookup route. Check that inbox in D1 for reports and privacy requests. It does not send email notifications. The reference is a receipt, not proof of account ownership. Delete resolved reports when no longer needed.

Players can delete their own accounts after confirming their password. The database deletes sessions, saved maps and match records along with the account. A fresh registration gets a new storage identity so that queued changes from a deleted account cannot be applied to its replacement.

# Optional TURN relay

The game works over direct WebRTC connections with a static web host. On room creation or join, the browser checks its own origin for `POST /api/ice`. The iPhone checks that path at `https://openhexes.com`. The clients continue with STUN if the endpoint is missing or unreachable.

`ice.mjs` is a separate Cloudflare Worker. Staging a game release does not deploy this Worker or create a TURN key. [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/pricing/) includes a shared monthly allowance and bills for excess traffic. The credential rate limit below cannot cap bandwidth or guarantee free service. Keep the Worker and TURN key disabled for a strictly free deployment.

For installations that accept metered TURN traffic:

1. Create a dedicated [Realtime TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/). Configure the Worker with its ID as `TURN_KEY_ID` and its API token as the encrypted secret `TURN_KEY_API_TOKEN`. Keep both out of the game bundles.
2. Add a [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) named `ICE_LIMIT` with its own namespace. A starting limit of 30 requests per 60 seconds per IP accommodates multiple players on the same network. This is an anonymous endpoint. Origin checks and rate limits reduce abuse but do not authenticate callers.
3. Deploy the ES module with compatibility date 2026-12-14. Route only the game hosts' `/api/ice` paths to it, including the www host if used. Disable public preview URLs. Keep secrets and all credential responses out of logs.
4. Verify the endpoint returns non-cacheable, time-limited ICE servers. Test two clients with relay-only transport, inspect the selected ICE candidate pair, then disconnect and rejoin. Check that the guest retains the same seat. With the endpoint disabled, test a direct game as well.

The shared client refreshes credentials for new peer connections before expiry. Host state and saves remain on the host device.
