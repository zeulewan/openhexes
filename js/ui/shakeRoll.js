import { lang } from '../i18n.js';
import { h, storage, toast } from './dom.js';

const key = 'openhexes.shakeToRoll';
const supported = () => globalThis.isSecureContext && navigator.maxTouchPoints > 0 &&
  matchMedia('(pointer: coarse)').matches && typeof window.DeviceMotionEvent === 'function';

// Match the phone's settings even when the menu uses a partial language pack.
const labels = {
  ar: 'هزّ الهاتف لرمي النرد', bg: 'Разклати за хвърляне на заровете', bn: 'পাশা ফেলতে ফোন ঝাঁকান',
  cs: 'Zatřesením hodit kostkami', da: 'Ryst for at slå med terningerne', de: 'Zum Würfeln schütteln',
  el: 'Κούνημα για ζαριά', es: 'Agitar para tirar los dados', fi: 'Heitä noppaa ravistamalla',
  fr: 'Secouer pour lancer les dés', he: 'ניעור להטלת קוביות', hi: 'पासा फेंकने के लिए फ़ोन हिलाएँ',
  hr: 'Protresi za bacanje kockica', hu: 'Dobás rázással', id: 'Goyangkan untuk melempar dadu',
  it: 'Agita per tirare i dadi', ja: '振ってサイコロを投げる', kn: 'ದಾಳ ಉರುಳಿಸಲು ಫೋನ್ ಅಲುಗಾಡಿಸಿ',
  ko: '흔들어서 주사위 굴리기', lt: 'Papurtykite, kad mestumėte kauliukus', mr: 'फासे टाकण्यासाठी फोन हलवा',
  nl: 'Schud om te gooien', no: 'Rist for å kaste terningene', pl: 'Potrząśnij, aby rzucić kośćmi',
  pt: 'Agitar para lançar os dados', ro: 'Agită pentru a arunca zarurile', ru: 'Встряхнуть, чтобы бросить кубики',
  sk: 'Zatrasením hodiť kockami', sl: 'Stresi za met kock', sv: 'Skaka för att kasta tärningarna',
  ta: 'பகடையை உருட்ட மொபைலை அசைக்கவும்', te: 'పాచికలు వేయడానికి ఫోన్ ఊపండి', th: 'เขย่าเพื่อทอยลูกเต๋า',
  tr: 'Zar atmak için salla', uk: 'Струсити, щоб кинути кубики', vi: 'Lắc để gieo xúc xắc',
  zh: '摇一摇掷骰子', 'zh-Hant': '搖一搖擲骰子',
};
const errors = {
  en: ['Motion access denied. Tap to roll.', 'Motion unavailable. Tap to roll.'],
  de: ['Bewegungszugriff verweigert. Zum Würfeln tippen.', 'Bewegungssensor nicht verfügbar. Zum Würfeln tippen.'],
  es: ['Acceso al movimiento denegado. Toca para tirar.', 'Movimiento no disponible. Toca para tirar.'],
  fr: ['Accès au mouvement refusé. Touchez pour lancer les dés.', 'Mouvement indisponible. Touchez pour lancer les dés.'],
  it: ['Accesso al movimento negato. Tocca per tirare.', 'Movimento non disponibile. Tocca per tirare.'],
  pt: ['Acesso ao movimento negado. Toque para lançar os dados.', 'Movimento indisponível. Toque para lançar os dados.'],
};

let enabled, requesting = false, error;
const message = () => (errors[lang] || errors.en)[error] || '';
const active = () => enabled ??= storage(key) === true;

function setEnabled(on, issue) {
  enabled = on;
  error = issue;
  storage(key, on);
  const box = document.getElementById('shake-to-roll');
  if (box) {
    box.checked = on;
    box.disabled = false;
    const status = document.getElementById('shake-to-roll-status');
    status.textContent = message();
    status.hidden = !message();
  }
  window.dispatchEvent(new Event('shake-setting'));
}

export function shakeSetting() {
  if (!supported()) return null;
  const status = h('small', { id: 'shake-to-roll-status', role: 'status', hidden: !message() }, message());
  const checkbox = h('input', {
    id: 'shake-to-roll', type: 'checkbox', checked: active(), disabled: requesting, 'aria-describedby': status.id,
    async onchange() {
      if (requesting) return;
      if (!checkbox.checked) return setEnabled(false);
      requesting = checkbox.disabled = true;
      try {
        // WebKit requires the request within the user's enabling gesture.
        const motion = window.DeviceMotionEvent;
        if (motion.requestPermission && await motion.requestPermission() !== 'granted') setEnabled(false, 0);
        else setEnabled(true);
      } catch (e) {
        setEnabled(false, e.name === 'NotAllowedError' ? 0 : 1);
      } finally {
        requesting = false;
      }
    },
  });
  return h('div', null, h('label', { class: 'mix-toggle' }, labels[lang] || 'Shake to roll', checkbox), status);
}

// Require two opposing impulses in a short window. Ignore slow tilts, small
// vibrations and the spike from setting the phone down. Samples stay in memory.
export function shakeDetector() {
  let gravity, peak;
  return ({ acceleration, accelerationIncludingGravity, timeStamp }) => {
    const valid = v => v && [v.x, v.y, v.z].every(Number.isFinite);
    let vector;
    if (valid(acceleration)) vector = [acceleration.x, acceleration.y, acceleration.z];
    else if (valid(accelerationIncludingGravity)) {
      const { x, y, z } = accelerationIncludingGravity;
      gravity ??= [x, y, z];
      vector = [x, y, z].map((n, i) => n - gravity[i]);
      vector.forEach((n, i) => { gravity[i] += .1 * n; });
    } else return null;
    const strength = Math.hypot(...vector);
    if (strength < 10) return false;
    const direction = vector.map(n => n / strength);
    const elapsed = timeStamp - peak?.time;
    if (elapsed < 45) return false;
    const reversed = elapsed <= 480 && direction.reduce((sum, n, i) => sum + n * peak.direction[i], 0) < -.5;
    peak = reversed ? null : { direction, time: timeStamp };
    return reversed;
  };
}

// Observe motion only while the actual local Roll button is available.
export function watchShakeRoll(rollButton) {
  if (!supported()) return;
  const events = new AbortController();
  const pointers = new Set();
  let button, detect, timer, lastRoll = -Infinity;

  function stop() {
    clearTimeout(timer);
    window.removeEventListener('devicemotion', motion);
    detect = button = null;
  }
  function eligibleButton() {
    if (events.signal.aborted || !active() || document.hidden || !document.hasFocus() || pointers.size ||
        document.querySelector('dialog[open], .board-menu[open], .game[inert]')) return null;
    return rollButton();
  }
  function sync() {
    const next = eligibleButton();
    if (next === button) return;
    stop();
    if (!next) return;
    button = next;
    detect = shakeDetector();
    window.addEventListener('devicemotion', motion);
    // Some browsers expose the API but send no readings when access is blocked.
    timer = setTimeout(() => {
      if (eligibleButton() !== button) return sync();
      stop();
      setEnabled(false, 1);
      toast(message(), 'error');
    }, 3000);
  }
  function motion(event) {
    if (!button || eligibleButton() !== button) return sync();
    const shake = detect(event);
    if (shake !== null) clearTimeout(timer);
    if (!shake || performance.now() - lastRoll < 1000) return;
    lastRoll = performance.now();
    const roll = button;
    stop();
    roll.click();
  }
  const opt = { signal: events.signal };
  for (const type of ['focus', 'pageshow', 'shake-setting']) window.addEventListener(type, sync, opt);
  for (const type of ['blur', 'pagehide']) window.addEventListener(type, () => { pointers.clear(); stop(); }, opt);
  document.addEventListener('visibilitychange', sync, opt);
  document.addEventListener('pointerdown', e => { pointers.add(e.pointerId); stop(); }, { ...opt, capture: true });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, e => {
    pointers.delete(e.pointerId);
    // Wait for release or cancel of a held Roll button, including its window handler.
    if (active() && !pointers.size) setTimeout(sync, 0);
  }, { ...opt, capture: true });
  const menus = new MutationObserver(sync);
  menus.observe(document.body, { attributes: true, attributeFilter: ['open'], subtree: true });
  return { sync, dispose() { events.abort(); menus.disconnect(); stop(); } };
}
