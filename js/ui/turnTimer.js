import { DISCARD_TIMER_OPTIONS, TURN_TIMER_OPTIONS } from '../engine/config.js';
import { t } from '../i18n.js';
import { h } from './dom.js';

const timerLabel = seconds => seconds ? t('{n} s', { n: seconds }) : t('Off');

function timerSlider(seconds, onChange, id, disabled, options, name, hint) {
  const value = h('span', null, timerLabel(seconds));
  return h('div', { class: 'rule timer-setting' },
    h('label', { for: id }, name, value),
    h('input', {
      id, type: 'range', min: 0, max: options.length - 1, step: 1,
      value: options.indexOf(seconds), disabled, 'aria-label': name, 'aria-valuetext': timerLabel(seconds), 'aria-describedby': id + '-hint',
      oninput: event => {
        const input = event.currentTarget;
        const label = timerLabel(options[input.valueAsNumber]);
        value.textContent = label;
        input.setAttribute('aria-valuetext', label);
      },
      onchange: event => onChange(options[event.currentTarget.valueAsNumber]),
    }),
    h('small', { id: id + '-hint' }, hint));
}

export function turnTimerSlider(seconds, onChange, { id = 'match-turn-timer', disabled = false } = {}) {
  return timerSlider(seconds, onChange, id, disabled, TURN_TIMER_OPTIONS, t('Turn timer'),
    t('Timed games roll automatically after 10 seconds. Discards pause the turn timer.'));
}

export function discardTimerSlider(seconds, onChange, { id = 'match-discard-timer', disabled = false } = {}) {
  return timerSlider(seconds, onChange, id, disabled, DISCARD_TIMER_OPTIONS, t('Discard timer'),
    t('When time runs out, the game discards at random for anyone still choosing.'));
}
