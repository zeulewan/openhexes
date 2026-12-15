// Try direct connections even when a static host has no credential endpoint.
// Only short-lived credentials belong here. The API token stays on the server.
const direct = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];

async function requestRelay() {
  if (window.requestRelay) return window.requestRelay(); // Native JavaScriptCore bridge
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const result = await fetch('/api/ice', {
      method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
    });
    if (!result.ok) return null;
    return await result.json();
  } finally {
    clearTimeout(timeout);
  }
}

export function relayServers(response) {
  if (!Array.isArray(response?.iceServers) || !Number.isFinite(response.ttl) || response.ttl < 60) return [];
  const servers = [];
  for (const entry of response.iceServers) {
    if (typeof entry?.username !== 'string' || !entry.username ||
        typeof entry.credential !== 'string' || !entry.credential) continue;
    const urls = [entry.urls].flat().filter(url => typeof url === 'string' &&
      /^turns?:[a-z0-9.-]+(?::\d{1,5})?(?:\?transport=(?:tcp|udp))?$/i.test(url) && !/:53(?:\?|$)/.test(url));
    if (urls.length) servers.push({ urls, username: entry.username, credential: entry.credential });
  }
  return servers;
}

// PeerJS reads this object each time it creates a connection, including late
// joins. Refresh credentials during long matches without disrupting open channels.
export class IceConfig {
  config = { iceServers: direct };
  refreshAt = 0;

  async prepare() {
    if (Date.now() >= this.refreshAt) {
      this.pending ??= this.refresh().finally(() => { this.pending = null; });
      await this.pending;
    }
    return { config: this.config };
  }

  async refresh() {
    let reply;
    try { reply = await requestRelay(); } catch { /* Offline or static-only host */ }
    const servers = relayServers(reply);
    const now = Date.now();
    if (servers.length || !this.expiresAt || now >= this.expiresAt) {
      this.config.iceServers = [...direct, ...servers];
      this.expiresAt = now + (servers.length ? Math.min(reply.ttl, 86400) * 1000 : 0);
      window.configureRelay?.(JSON.stringify(servers));
    }
    this.refreshAt = servers.length ? now + (this.expiresAt - now) * 0.8 : now + 60000;
  }
}
