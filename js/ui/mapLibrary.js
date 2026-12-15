import { readCustomMap, savedCustomMap } from '../engine/customMap.js';
import { t } from '../i18n.js';
import { storage } from './dom.js';
import { accountMaps, mapOwner } from './personal.js';

export const MAPS_KEY = 'katanittes.maps';

// Keep old base64 JSON codes readable. A link carries only the named board.
// OH1 uses one byte each for axial coordinates and for terrain + number.
const terrains = ['random', 'wood', 'brick', 'sheep', 'wheat', 'ore', 'desert', 'gold'];
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const bytes = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), ch => ch.charCodeAt(0));

export const encodeMap = m => btoa(unescape(encodeURIComponent(JSON.stringify(m))));

export function mapLink(value, origin = location.origin + location.pathname) {
  const { name, tiles } = readCustomMap(value);
  const data = tiles.flatMap(({ q, r, res, num }) => [(q + 5) * 16 + r + 5, terrains.indexOf(res) * 16 + (num || 0)]);
  return origin + '?mapa=OH1.' + base64url(new TextEncoder().encode(name)) + '.' + base64url(data);
}

export function decodeMap(input) {
  if (typeof input !== 'string' || input.length > 32768) throw new TypeError('Invalid map code');
  let code = input.trim();
  if (/^https?:\/\//i.test(code)) code = new URL(code).searchParams.get('mapa') || '';
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  if (!code.startsWith('OH1.')) return readCustomMap(JSON.parse(utf8.decode(bytes(code))));
  if (!/^OH1\.[\w-]*\.[\w-]+$/.test(code) || code.length > 400) throw new TypeError('Invalid map code');
  const [, label, payload] = code.split('.');
  const name = utf8.decode(bytes(label)), data = bytes(payload);
  if (data.length % 2 !== 0) throw new TypeError('Invalid map code');
  const tiles = [];
  for (let i = 0; i < data.length; i += 2) {
    const res = terrains[data[i + 1] >> 4];
    if (res == null) throw new TypeError('Invalid terrain');
    tiles.push({ q: (data[i] >> 4) - 5, r: (data[i] & 15) - 5, res, num: data[i + 1] & 15 });
  }
  return readCustomMap({ name, tiles });
}

function checkedMaps(values) {
  return Array.isArray(values) ? values.map(savedCustomMap).filter(m => m?.name && m.tiles.length >= 3) : [];
}

// Only guest maps are stored in browser storage. An account library lives in
// memory for this screen, so a failed account request never writes guest data.
export class MapLibrary {
  owner = mapOwner();
  items = this.owner ? [] : checkedMaps(storage(MAPS_KEY));

  async reload() {
    if (this.owner) this.items = checkedMaps(await accountMaps(this.owner, 'maps'));
  }

  async update(map, remove = false) {
    if (this.owner !== mapOwner()) throw new Error(t('Please sign in again.'));
    if (this.owner) {
      const result = await accountMaps(this.owner, remove ? 'delete-map' : 'save-map', remove ? { name: map.name } : { map });
      this.items = checkedMaps(result);
      return;
    }
    const next = checkedMaps(storage(MAPS_KEY)).filter(m => m.name !== map.name);
    if (!remove) next.push(map);
    if (!storage(MAPS_KEY, next)) throw new Error(t('This browser could not save the map.'));
    this.items = next;
  }
}
