// The client owns retry timing. A screen only decides when to explain an
// interruption. Renders during the same outage must not restart its grace.
export function reconnectNotice(redraw) {
  let room = null, timer = null;
  return function visible(net) {
    const next = net?.active && net.reconnecting ? net : null;
    if (next !== room) {
      clearTimeout(timer);
      room = next;
      if (room) timer = setTimeout(() => {
        timer = null;
        if (room?.active && room.reconnecting) redraw();
        else room = null;
      }, 3000);
    }
    return !!room && timer === null;
  };
}
