"""Exercise an installed debug APK on a fresh Android emulator (adb, Python, Node 24)."""

import json
import os
from pathlib import Path
import re
import struct
import subprocess
import time
from urllib.error import URLError
from urllib.request import urlopen
import xml.etree.ElementTree as ET


PACKAGE = "com.openhexes.android"
BUILD = Path(__file__).resolve().parent / "build"
OUTPUT = BUILD / "smoke"


def adb(*args, timeout=20):
    return subprocess.check_output(["adb", *args], timeout=timeout).decode(errors="replace").strip()


def wait_for(label, probe, seconds=45):
    print(label, flush=True)
    deadline = time.monotonic() + seconds
    last_error = None
    while time.monotonic() < deadline:
        try:
            result = probe()
            if result:
                return result
        except (subprocess.SubprocessError, URLError, OSError, ValueError, ET.ParseError) as error:
            last_error = error
        time.sleep(0.75)
    raise TimeoutError(label) from last_error


def screenshot(name):
    # A large exec-out stream can end early on a busy software-rendered AVD.
    # Pull the completed PNG via adb sync, which verifies the transfer size.
    remote = "/data/local/tmp/openhexes-screen.png"
    path = OUTPUT / (name + ".png")
    # An emulator coming online can briefly detach the adb transport. Only
    # repeat the read and transfer, never a tap or another game action.
    def read_frame():
        adb("wait-for-device")
        adb("shell", "screencap", "-p", remote)
        adb("pull", remote, str(path))
        data = path.read_bytes()
        if not data.startswith(b"\x89PNG\r\n\x1a\n") or not data.endswith(b"IEND\xaeB`\x82"):
            raise OSError("Incomplete emulator screenshot")
        adb("shell", "rm", "-f", remote)
        return data

    png = wait_for("Reading screenshot " + name, read_frame, 30)
    width, height = struct.unpack(">II", png[16:24])
    if width >= height:
        raise RuntimeError(f"Expected portrait, found {width} × {height}")


def menu_visible():
    # The WebView can report loaded controls before Android has displayed its
    # first frame. Check for the contrast of actual menu content away from the
    # system bars. The emulator's raw screencap ends in four bytes per pixel.
    frame = subprocess.check_output(["adb", "exec-out", "screencap"], timeout=20)
    if len(frame) < 16:
        return False
    width, height, fmt = struct.unpack_from("<III", frame)
    if fmt not in (1, 2) or not 0 < width < height:
        return False
    offset = len(frame) - 4 * width * height
    if offset not in (12, 16):
        return False
    green = frame[offset + 4 * width * (height // 5) + 1:offset + 4 * width * (height * 4 // 5):4 * 23]
    return bool(green) and min(green) < 100 and max(green) > 180


def webview(pid):
    socket = f"webview_devtools_remote_{pid}"
    port = adb("forward", "tcp:0", "localabstract:" + socket)
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    expected = f"https://openhexes.com/releases/{sha}/"

    def find_page():
        nonlocal port
        try:
            with urlopen(f"http://127.0.0.1:{port}/json/list", timeout=4) as response:
                pages = json.load(response)
        except URLError as error:
            # adb drops its forwarding rules when the emulator reconnects.
            # Require the original process so an actual app crash still fails.
            if isinstance(error.reason, ConnectionRefusedError):
                adb("wait-for-device")
                if adb("shell", "pidof", PACKAGE) != pid:
                    raise RuntimeError("App restarted while reconnecting to WebView") from error
                port = adb("forward", "tcp:0", "localabstract:" + socket)
            raise
        (OUTPUT / "pages.json").write_text(json.dumps(pages, indent=2))
        for page in pages:
            if page.get("url", "").startswith(expected) and page.get("webSocketDebuggerUrl"):
                path = page["webSocketDebuggerUrl"].split("/devtools/", 1)[1]
                return f"ws://127.0.0.1:{port}/devtools/{path}"
        raise OSError("Waiting for the bundled document to finish loading")

    print("Checking bundled release " + sha, flush=True)
    return find_page


def bounds(current_page):
    socket = current_page()
    # WebView versions differ in whether they publish the screen offset.
    with urlopen(socket.split("/devtools/")[0].replace("ws:", "http:") + "/json/list", timeout=4) as response:
        for page in json.load(response):
            if page.get("id") and socket.endswith(page["id"]):
                try:
                    info = json.loads(page.get("description") or "{}")
                except (TypeError, ValueError):
                    break
                if info.get("width") and info.get("height") and "screenX" in info and "screenY" in info:
                    return info["screenX"], info["screenY"], info["width"], info["height"]
    adb("shell", "uiautomator", "dump", "/sdcard/window.xml")
    tree = ET.fromstring(adb("shell", "cat", "/sdcard/window.xml"))
    node = tree.find(f".//node[@package='{PACKAGE}'][@class='android.webkit.WebView']")
    if node is not None:
        x, y, right, bottom = map(int, re.findall(r"-?\d+", node.get("bounds")))
        return x, y, right - x, bottom - y


# Use Node's built-in WebSocket client. The page runs inside the installed
# app, with the network disabled. No host browser or test server is involved.
CDP = """
const [url, expression] = process.argv.slice(1);
const socket = new WebSocket(url);
socket.onopen = () => socket.send(JSON.stringify({
  id: 1, method: 'Runtime.evaluate', params: {expression, returnByValue: true}
}));
socket.onmessage = ({data}) => {
  const packet = JSON.parse(data);
  if (packet.id !== 1) return;
  if (packet.error || packet.result.exceptionDetails) {
    console.error(packet.error || packet.result.exceptionDetails);
    process.exit(1);
  }
  console.log(JSON.stringify(packet.result.result.value ?? null));
  socket.close();
};
socket.onerror = event => { console.error(event.message); process.exit(1); };
"""


def evaluate(current_page, expression):
    # Android may replace the first WebView while applying boot-time display
    # settings. Resolve the current page ID on each probe, including retries.
    socket = current_page()
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", CDP, socket, expression], timeout=8))


def tap(socket, selector, *, settle=False):
    # WebView reports its native origin separately from CSS coordinates.
    # Only tap a visible, unobstructed control, using Android input events.
    target = json.dumps(selector)
    script = """
    (() => {
      const nodes = Array.from(document.querySelectorAll(SELECTOR)).filter(el => !el.disabled);
      for (const element of nodes) {
        const dialog = element.closest('dialog');
        if (dialog?.getAnimations().some(a => a.pending || a.playState === 'running')) return;
        const box = element.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        if (box.width && box.height && element.contains(document.elementFromPoint(x, y))) {
          return [x, y, innerWidth, innerHeight];
        }
      }
      nodes[0]?.scrollIntoView({block: 'center', behavior: 'instant'});
    })()
    """.replace("SELECTOR", target)
    # A slow emulator can expose the settings controls before the dialog's
    # first painted frame. Recheck position and viewport, never repeat the tap.
    previous = None

    def locate():
        nonlocal previous
        current = evaluate(socket, script)
        moved = current != previous
        previous = current
        return None if settle and moved else current

    x, y, width, height = wait_for(f"Tapping {selector}", locate)
    left, top, native_width, native_height = wait_for("Reading WebView bounds", lambda: bounds(socket))
    px = round(left + x * native_width / width)
    py = round(top + y * native_height / height)
    adb("shell", "input", "tap", str(px), str(py))


def main():
    adb("wait-for-device", timeout=150)
    wait_for("Waiting for Android boot", lambda: adb("shell", "getprop", "sys.boot_completed") == "1", 180)
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    adb("shell", "wm", "dismiss-keyguard")
    adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
    adb("shell", "svc", "wifi", "disable")
    print(adb("install", "-r", str(BUILD / "OpenHexes.apk"), timeout=90))
    wait_for("Waiting for the launcher", lambda: adb("shell", "getprop", "init.svc.bootanim") == "stopped")
    print(adb("shell", "pm", "path", PACKAGE))
    print(adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity", timeout=60))
    pid = wait_for("Waiting for MainActivity", lambda: adb("shell", "pidof", PACKAGE))
    socket = webview(pid)

    def check(label, expression):
        wait_for(label, lambda: evaluate(socket, expression))

    def capture(name):
        # The WebView DOM can lead the emulator's software compositor by a frame.
        wait_for("Waiting for paint", lambda: evaluate(socket, "document.readyState === 'complete'"))
        time.sleep(3)
        screenshot(name)

    check("Portrait menu", "innerHeight > innerWidth && !!document.querySelector('.menu .menu-play')")
    check("All nine home ports and both docks per port fit the preview", """
        (() => {
          const preview = document.querySelector('.menu-preview');
          const frame = preview.getBoundingClientRect();
          const boats = preview.querySelectorAll('.island-port-boat');
          const docks = preview.querySelectorAll('.island-port-landing');
          return boats.length === 9 && docks.length === 18 && [...boats, ...docks].every(piece => {
            const box = piece.getBoundingClientRect();
            return box.width > 0 && box.height > 0 && box.left >= frame.left && box.right <= frame.right &&
              box.top >= frame.top && box.bottom <= frame.bottom;
          });
        })()
    """)
    check("No app download links inside the app", "!document.querySelector('.menu-downloads')")
    check("Loaded offline fonts", """
        ['DM Sans', 'Spectral'].every(name => Array.from(document.fonts).some(font =>
          font.family.includes(name) && font.status === 'loaded'))
    """)
    wait_for("Waiting for the menu on the Android display", menu_visible, 90)
    capture("01-menu")

    def back():
        adb("shell", "input", "keyevent", "KEYCODE_BACK")

    def invite(code):
        adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW",
            "-d", "https://openhexes.com/?sala=" + code, "-n", PACKAGE + "/.MainActivity")

    # A notification on a freshly booted phone can consume the first tap near
    # the status bar. Check the invitation first, then verify delivery of the
    # settings tap. Never repeat a tap that actually reached the WebView.
    for code in ["Ab234", "AB234X"]:
        invite(code)
        check("Room code from link", "Array.from(document.querySelectorAll('.pin'), p => p.value).join('') === " + json.dumps(code.upper()))
        back()
        check("Back from invite", "!!document.querySelector('.menu')")

    def open_settings():
        evaluate(socket, """
            window.settingsTapReceived = false;
            window.addEventListener('pointerdown', () => { window.settingsTapReceived = true; },
                                    { capture: true, once: true });
        """)
        # Boot notifications can overlap. Retry only while the menu is still
        # visible and no pointer event has reached the app.
        for attempt in range(4):
            if attempt:
                if not evaluate(socket, """window.settingsTapReceived === false &&
                        !!document.querySelector('.menu') && !document.querySelector('dialog[open]')"""):
                    return
                print("No input reached the WebView. Retrying the settings tap.", flush=True)
            tap(socket, ".menu-top-actions button:first-child")
            try:
                wait_for("Settings tap reached the app",
                         lambda: evaluate(socket, "window.settingsTapReceived || !!document.querySelector('dialog[open]')"), 6)
                return
            except TimeoutError:
                if attempt == 3:
                    raise

    open_settings()
    check("Account and sound settings", """
        !!document.querySelector('.account-signin') && document.querySelectorAll('.mix-levels input').length >= 3 &&
        !!document.querySelector('.account-links a[href="/support/"]') &&
        !!document.querySelector('.account-links a[href="/privacy/"]')
    """)
    # Keep the synthetic signup inside this offline WebView.
    evaluate(socket, """
        window.originalFetch = window.fetch;
        window.fetch = async url => {
          if (url !== '/api/account/register') throw new Error('Unexpected request');
          return new Response(JSON.stringify({error: 'taken'}), {status: 409});
        };
        document.querySelector('.account-signin input[type=text]').value = 'This_Is_A_24_Char_Name01';
        document.querySelector('.account-signin input[type=password]').value = 'DEMO2468';
    """)
    check("Existing 24-character usernames can sign in", """
        document.querySelector('.account-signin input[type=text]').validity.valid
    """)
    tap(socket, ".account-signin .password-toggle", settle=True)
    check("Revealing a login password retains it and AutoFill mode", """
        document.querySelector('#account-password[type=text][autocomplete=current-password]')?.value === 'DEMO2468' &&
        document.querySelector('.password-toggle')?.getAttribute('aria-label') === 'Hide password'
    """)
    tap(socket, ".account-signin .row button[type=button]", settle=True)
    check("Switching to signup masks the password", """
        document.querySelector('#account-password[type=password][autocomplete=new-password]')?.value === 'DEMO2468' &&
        document.querySelector('.password-toggle')?.getAttribute('aria-label') === 'Show password'
    """)
    check("Signup rejects long usernames without truncating the login", """
        (() => {
          const username = document.querySelector('.account-signin input[type=text]');
          return username.value === 'This_Is_A_24_Char_Name01' && username.validity.patternMismatch;
        })()
    """)
    evaluate(socket, "document.querySelector('.account-signin input[type=text]').value = 'SmokePlayer12345'")
    signup_fields = """
        document.querySelector('.account-signin input[type=text]')?.value === 'SmokePlayer12345' &&
        document.querySelector('.account-signin input[autocomplete=new-password][minlength="8"][maxlength="128"]')?.value === 'DEMO2468'
    """
    check("Switching to signup keeps both fields", signup_fields)
    tap(socket, ".account-signin .password-toggle", settle=True)
    check("Signup can reveal the existing value", signup_fields + """
        && document.querySelector('#account-password').type === 'text'
    """)
    tap(socket, ".account-signin .password-toggle", settle=True)
    check("Hiding the signup password keeps its value", signup_fields + """
        && document.querySelector('#account-password').type === 'password'
    """)
    tap(socket, ".account-signin button[type=submit]", settle=True)
    check("Rejected signup keeps both fields", signup_fields + """
        && document.querySelector('.account-status')?.textContent === 'That username is taken.'
    """)
    evaluate(socket, "window.fetch = window.originalFetch; delete window.originalFetch")
    back()
    check("Back closes settings", "!document.querySelector('dialog[open]')")
    open_settings()
    check("Reopening settings clears credentials", """
        !!document.querySelector('.account-signin') &&
        Array.from(document.querySelectorAll('.account-signin input')).every(input => !input.value)
    """)
    back()
    check("Back closes reopened settings", "!document.querySelector('dialog[open]')")

    tap(socket, ".menu-buttons .menu-play:not(.primary)")
    check("Local setup", "!!document.querySelector('#startBtn')")
    phone_lobby = evaluate(socket, "!!document.querySelector('.phone-lobby')")

    def panel(name):
        check(f"Phone setup · {name}", f"!!document.querySelector('.phone-lobby[data-panel={name}]')")

    def selected(mode):
        check(f"{mode} selected", f"!!document.querySelector('[data-board-mode={mode}][aria-pressed=true]')")

    # Wide WebViews keep all settings on one screen. On phones the same
    # controls live in panels, reachable by touch and Android's Back button.
    if phone_lobby:
        panel("home")
        selected("classic")
        capture("02-home")
        tap(socket, "[data-board-mode=seafaring]")
        selected("seafaring")
        tap(socket, ".board-modes .setup-info")
        check("Seafaring help", "!!document.querySelector('.board-modes .setup-help-text:not([hidden])')")
        tap(socket, ".board-modes .setup-info")
        tap(socket, "#lobby-maps")
        panel("maps")
        check("Sailing layouts", """['homeWaters', 'tradeWinds'].every(id =>
            document.querySelector('[data-map-option=' + id + ']'))""")
        capture("02-maps")
        tap(socket, "[data-map-option=islands]")
        panel("details")
        check("Adjustable archipelago size and distributions", """
            !!document.querySelector('#map-options input[type=range][min="12"][max="60"]') &&
            !!document.querySelector('#map-options option[value=chaos]') &&
            !!document.querySelector('#map-options option[value=random]')
        """)
        back()
        panel("home")
        tap(socket, "[data-board-mode=classic]")
        selected("classic")
        tap(socket, ".preview-open")
        panel("details")
        tap(socket, ".phone-lobby [data-back]")
        panel("home")
        tap(socket, "#lobby-advanced")
        panel("advanced")
        check("Optional game modes", "!!document.querySelector('.setup-switch[role=switch]')")
        tap(socket, ".phone-lobby [data-back]")
        panel("home")
        tap(socket, "#lobby-players")
        panel("players")
    check("Four starting seats", "document.querySelectorAll('.player-row').length === 4")
    tap(socket, '.player-row button[aria-label="Remove · Player 2"]')
    check("Three seats after removing a bot", "document.querySelectorAll('.player-row').length === 3")
    capture("02-seats")
    if phone_lobby:
        tap(socket, ".phone-lobby [data-back]")
        panel("home")
    tap(socket, "#startBtn")
    check("Classic board and three players", """
        document.querySelectorAll('.game .island-tile').length === 19 &&
        document.querySelectorAll('.game .pcard').length === 3 && innerHeight > innerWidth
    """)
    # Bots may go first. Wait for our actual legal placement markers.
    tap(socket, '.island-choice[aria-label^="Settlement "]')
    check("Settlement placed", """!!document.querySelector('.island-building[aria-label="Player 1 · Settlement"]')""")
    tap(socket, '.island-choice[aria-label^="Road "]')
    check("Road placed", """!!document.querySelector('.game [role=img][aria-label="Player 1 · Road"]')""")
    invite("JK678")
    check("An incoming invite keeps the current board", "document.querySelectorAll('.game .island-tile').length === 19")
    back()
    check("Back opens match settings", "!!document.querySelector('.settings-options')")
    back()
    check("Back returns to the game", "!!document.querySelector('.game') && !document.querySelector('.settings-options')")
    capture("03-board")
    if adb("shell", "pidof", PACKAGE) != pid:
        raise RuntimeError("Application process restarted during the game")
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")
    socket = webview(wait_for("Waiting for relaunch", lambda: adb("shell", "pidof", PACKAGE)))
    tap(socket, ".menu-buttons > .btn.green")
    check("Resumed the saved road and settlement", """
        document.querySelectorAll('.game .pcard').length === 3 &&
        !!document.querySelector('.game .island-building[aria-label="Player 1 · Settlement"]') &&
        !!document.querySelector('.game [role=img][aria-label="Player 1 · Road"]')
    """)
    print("Installed APK passed offline navigation, room links, local play and relaunch.")


if __name__ == "__main__":
    if not re.fullmatch(r"emulator-\d+", os.environ.get("ANDROID_SERIAL", "")):
        raise RuntimeError("Set ANDROID_SERIAL to a fresh Android emulator for this test.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    try:
        main()
    except Exception:
        try:
            screenshot("failure")
        except Exception as error:
            print("Screenshot unavailable:", error)
        for name, command in {
            "logcat": ["logcat", "-d", "-t", "800"],
            "activity": ["shell", "dumpsys", "activity", "activities"],
            "webview": ["shell", "dumpsys", "webviewupdate"],
            "hierarchy": ["exec-out", "uiautomator", "dump", "/dev/tty"],
        }.items():
            try:
                (OUTPUT / (name + ".txt")).write_text(adb(*command))
            except subprocess.SubprocessError as error:
                print(name, "unavailable:", error)
        raise
