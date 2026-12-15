// Cloudflare Worker routed only to /api/ice. A static-only installation simply
// falls back to STUN. The provider key must never be sent to the game.
const ttl = 3600;
const headers = { 'Cache-Control': 'private, no-store' };
const unavailable = status => new Response(null, { status, headers });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/ice') return unavailable(404);
    if (request.method !== 'POST') return unavailable(405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return unavailable(403);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN || !env.ICE_LIMIT) return unavailable(503);
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip) return unavailable(403);
    try {
      if (!(await env.ICE_LIMIT.limit({ key: ip })).success) return unavailable(429);
      const endpoint = 'https://rtc.live.cloudflare.com/v1/turn/keys/' +
        encodeURIComponent(env.TURN_KEY_ID) + '/credentials/generate-ice-servers';
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2000),
        headers: { Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl }),
      });
      if (!response.ok) return unavailable(502);
      const { iceServers } = await response.json();
      if (!Array.isArray(iceServers)) return unavailable(502);
      return Response.json({ ttl, iceServers: iceServers.map(({ urls, username, credential }) =>
        ({ urls, username, credential })) }, { headers });
    } catch {
      return unavailable(502);
    }
  },
};
