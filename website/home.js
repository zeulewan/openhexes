// Keep the normal menu at the permanent URL. Once a player leaves the menu,
// the game builds room and map invitations from this release's pathname.
const app = document.getElementById('app');
const tagline = document.getElementById('tagline');
const downloads = document.getElementById('downloads');
const links = document.getElementById('site-links');
const home = new URL(location.href);
const isInvitation = home.searchParams.has('sala') || home.searchParams.has('mapa');

function updateMenu() {
  const screen = app.firstElementChild;
  if (!screen || screen.id === 'loading') return;
  const menu = screen.matches('.menu');
  if (menu) {
    screen.querySelector('.logo').append(tagline);
    screen.querySelector('.menu-downloads')?.replaceWith(downloads);
    screen.querySelector('.menu-foot').prepend(links);
  }
  const path = menu && !isInvitation ? home.pathname : app.dataset.release;
  if (location.pathname !== path) history.replaceState(history.state, '', path + home.search + home.hash);
}

new MutationObserver(updateMenu).observe(app, { childList: true });
