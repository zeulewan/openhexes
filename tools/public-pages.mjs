// Public navigation always goes to the indexed host. Leave relative game,
// download, asset, fragment and form URLs on the host serving the player.
export const origin = 'https://openhexes.com';
export const pages = ['/', '/guide/', '/privacy/', '/support/'];

export function publicPage(path, html, release) {
  const canonical = [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/gi)];
  if (pages.includes(path) && (canonical.length !== 1 || !canonical[0][0].includes('href="' + origin + path + '"'))) {
    throw Error('Expected a single canonical URL for ' + path);
  }
  if (path === '/support/') {
    // Existing www players need a route back to that origin's browser storage.
    // Use a pinned game so that this route never hits the homepage redirect.
    const recovery = `<details id="saved-game"><summary>Finding a saved game or map</summary>
    <p>Use the same browser and device you played on. If you played at www.openhexes.com,
      <a href="https://www.openhexes.com${release}" rel="nofollow">open your previous game menu</a>
      to find your saved game, guest maps and recent rooms.</p>
  </details>`;
    html = html.replace(/\n {2}<details id="saved-game">[\s\S]*?<\/details>/g, '')
      .replace('<h1>Support</h1>', '$&\n  ' + recovery);
    if (!html.includes(recovery)) throw Error('Missing saved game recovery link');
  }
  return html.replace(/(<a\b[^>]*?\shref=")(\/[^"]*)"/g, (link, start, href) =>
    pages.includes(href.split(/[?#]/)[0]) ? start + origin + href + '"' : link);
}
