// Stage only art and completed games, never credentials. Match IDs make it safe
// to replay a result when the server accepted it but the reply was lost.
export function accountWrites({ username, storage, request, report }) {
  const memory = new Map();
  let sending = false, retry, delay = 2000;

  function read(owner) {
    const pending = memory.get(owner) ?? storage('openhexes.pending.' + owner);
    return Array.isArray(pending) ? pending.filter(item => item?.flag || item?.match) : [];
  }

  function store(owner, pending) {
    // A full or disabled local store must not prevent an online save.
    if (storage('openhexes.pending.' + owner, pending.length ? pending : null)) memory.delete(owner);
    else memory.set(owner, pending);
  }

  function enqueue(route, payload) {
    const owner = username();
    if (!owner) return;
    const pending = read(owner);
    if (route === 'result' && pending.some(item => item.match === payload.match)) return;
    // Replace unsent flag edits without discarding any intervening games.
    const next = route === 'art' ? pending.filter(item => !item.flag) : pending;
    store(owner, [...next, payload]);
    void flush();
  }

  async function flush() {
    if (sending) return;
    clearTimeout(retry);
    sending = true;
    try {
      while (username()) {
        const owner = username();
        const item = read(owner)[0];
        if (!item) break;
        try {
          await request(item.flag ? 'art' : 'result', { ...item, username: owner });
        } catch (error) {
          if (error.message === 'expired') {
            if (!username() || username() === owner) report(error);
            if (username() === owner) break;
            continue;
          }
          if (username() !== owner) continue;
          if (delay === 2000) report(error);
          if (!['invalid', 'image', 'size'].includes(error.message)) {
            retry = setTimeout(flush, delay);
            delay = Math.min(60000, delay * 2);
            break;
          }
        }
        // A newer edit may have arrived while this request was in flight.
        store(owner, read(owner).filter(other => item.flag
          ? other.flag !== item.flag || other.color !== item.color : other.match !== item.match));
        delay = 2000;
      }
    } finally {
      sending = false;
    }
  }

  function forget(owner) {
    if (owner === username()) {
      clearTimeout(retry);
      delay = 2000;
    }
    memory.delete(owner);
    storage('openhexes.pending.' + owner, null);
  }

  return { enqueue, flush, forget, pendingArt: owner => read(owner).find(item => item.flag) };
}
