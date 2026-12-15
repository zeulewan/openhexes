const form = document.getElementById('request');
const statusText = document.getElementById('status');
const send = form.querySelector('button');
const topic = new URLSearchParams(location.search).get('topic');
if (topic === 'report' || topic === 'privacy') form.elements.topic.value = topic;
send.disabled = false;
form.onsubmit = async event => {
  event.preventDefault();
  if (send.disabled) return;
  const data = Object.fromEntries(new FormData(form));
  data.email = data.email.trim();
  data.message = data.message.trim();
  if (data.message.length < 10) {
    statusText.textContent = 'Please enter at least 10 characters.';
    return;
  }
  send.disabled = true;
  statusText.textContent = 'Sending…';
  try {
    const response = await fetch(form.action, {
      method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', 'X-OpenHexes': '1' }, body: JSON.stringify(data),
    });
    const reply = await response.json();
    if (response.ok && /^[a-f0-9]{32}$/.test(reply.reference)) {
      form.reset();
      form.hidden = true;
      statusText.textContent = 'Message received. Save this reference for follow-up: ' + reply.reference;
      statusText.focus();
    } else if (response.status === 429) {
      statusText.textContent = 'Please wait a minute, then try again.';
    } else if (response.status === 400) {
      statusText.textContent = 'Check your email address and message, then try again.';
    } else throw new Error('Unavailable');
  } catch {
    statusText.textContent = 'We couldn’t confirm delivery. Check your connection and try again.';
  } finally {
    send.disabled = false;
  }
};
