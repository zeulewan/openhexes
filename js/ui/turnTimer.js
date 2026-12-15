import { TURN_TIMER_OPTIONS } from '../engine/config.js';
import { t } from '../i18n.js';
import { h } from './dom.js';

const timerLabel = seconds => seconds ? t('{n} s', { n: seconds }) : t('Off');

export function turnTimerSlider(seconds, onChange, { id = 'match-turn-timer', disabled = false } = {}) {
  const value = h('span', null, timerLabel(seconds));
  return h('div', { class: 'rule timer-setting' },
    h('label', { for: id }, t('Turn timer'), value),
    h('input', {
      id, type: 'range', min: 0, max: TURN_TIMER_OPTIONS.length - 1, step: 1,
      value: TURN_TIMER_OPTIONS.indexOf(seconds), disabled, 'aria-valuetext': timerLabel(seconds), 'aria-describedby': id + '-hint',
      oninput: event => {
        const input = event.currentTarget;
        const label = timerLabel(TURN_TIMER_OPTIONS[input.valueAsNumber]);
        value.textContent = label;
        input.setAttribute('aria-valuetext', label);
      },
      onchange: event => onChange(TURN_TIMER_OPTIONS[event.currentTarget.valueAsNumber]),
    }),
    h('small', { id: id + '-hint' }, t('Timed games roll automatically after 10 seconds. Discards pause the turn timer.')));
}
