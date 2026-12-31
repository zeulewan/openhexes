# Public pages

After packaging the versioned game and downloads, run `node tools/stage-site.mjs <site>`.
Check a preview with `node tools/check-public-site.mjs <site> https://<id>.openhexes.pages.dev`.
After publishing, run `node tools/check-public-site.mjs <site>` to verify both custom domains
and the project alias, including the first HTTP response for each invitation.

## Cloudflare Single Redirect

The zone rule runs before Pages, including for requests with a query string.
Keep the custom filter limited to the canonical public paths.

```text
(http.host eq "www.openhexes.com" and http.request.method in {"GET" "HEAD"} and http.request.uri.path in {"/" "/guide/" "/privacy/" "/support/"} and not any(http.request.uri.args.names[*] eq "sala") and not any(http.request.uri.args.names[*] eq "mapa"))
```

Use a dynamic 301 to `concat("https://openhexes.com", http.request.uri.path)` with
**Preserve query string** enabled. Keep versioned games, downloads, form submissions,
WebSockets and APIs on their original host. Support links to the pinned game on
www so players can still access guest maps, saved games and reconnection data
scoped to that origin. Never redirect old releases to the newest client.
