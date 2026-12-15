# Optional TURN relay

The game works over direct WebRTC connections with a static web host. On room creation or join, the browser checks its own origin for `POST /api/ice`. The iPhone checks that path at `https://openhexes.com`. The clients continue with STUN if the endpoint is missing or unreachable.

`ice.mjs` is a separate Cloudflare Worker. Staging a game release does not deploy this Worker or create a TURN key. [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/pricing/) includes a shared monthly allowance and bills for excess traffic. The credential rate limit below cannot cap bandwidth or guarantee free service. Keep the Worker and TURN key disabled for a strictly free deployment.

For installations that accept metered TURN traffic:

1. Create a dedicated [Realtime TURN key](https://developers.cloudflare.com/realtime/turn/generate-credentials/). Configure the Worker with its ID as `TURN_KEY_ID` and its API token as the encrypted secret `TURN_KEY_API_TOKEN`. Keep both out of the game bundles.
2. Add a [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) named `ICE_LIMIT` with its own namespace. A starting limit of 30 requests per 60 seconds per IP accommodates multiple players on the same network. This is an anonymous endpoint. Origin checks and rate limits reduce abuse but do not authenticate callers.
3. Deploy the ES module with compatibility date 2026-12-14. Route only the game hosts' `/api/ice` paths to it, including the www host if used. Disable public preview URLs. Keep secrets and all credential responses out of logs.
4. Verify the endpoint returns non-cacheable, time-limited ICE servers. Test two clients with relay-only transport, inspect the selected ICE candidate pair, then disconnect and rejoin. Check that the guest retains the same seat. With the endpoint disabled, test a direct game as well.

The shared client refreshes credentials for new peer connections before expiry. Host state and saves remain on the host device.
