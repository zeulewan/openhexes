package com.openhexes.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

/** Keeps the packaged client and its invitation links on the same release. */
public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://openhexes.com";
    private static final String BASE = "/releases/" + Release.COMMIT + "/";
    private static final int PICK_ART = 8;
    private WebView game;
    private ValueCallback<Uri[]> picker;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout frame = new FrameLayout(this);
        game = new WebView(this);
        frame.addView(game, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets area = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(area.left, area.top, area.right, area.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }

        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false); // Board gestures are handled by the game.
        CookieManager.getInstance().setAcceptThirdPartyCookies(game, false);
        game.setWebViewClient(new BoardClient());
        game.setWebChromeClient(new ArtworkPicker());
        game.loadUrl(launchUrl(getIntent().getData()));
    }

    private static boolean sameOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "openhexes.com".equals(uri.getEncodedAuthority());
    }

    // Accept only known room/map parameters. Never load a URL supplied by an external app.
    private static String launchUrl(Uri uri) {
        Uri.Builder url = Uri.parse(ORIGIN + BASE).buildUpon();
        if (sameOrigin(uri) && ("/".equals(uri.getPath()) || BASE.equals(uri.getPath()))) {
            String room = uri.getQueryParameter("sala");
            String map = uri.getQueryParameter("mapa");
            if (room != null && room.matches("[A-HJ-NP-Z2-9]{5}")) url.appendQueryParameter("sala", room);
            else if (map != null && map.length() <= 32768) url.appendQueryParameter("mapa", map);
        }
        return url.build().toString();
    }

    private static String mime(String name) {
        if (name.endsWith(".js")) return "application/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".webp")) return "image/webp";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".wav")) return "audio/wav";
        return "application/octet-stream";
    }

    private final class BoardClient extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (sameOrigin(uri) && path != null && path.startsWith(BASE) && "GET".equals(request.getMethod())) {
                String file = path.substring(BASE.length());
                if (file.isEmpty()) file = "index.html";
                if (file.matches("[a-zA-Z0-9_./-]+") && !file.contains("..")) {
                    try {
                        String type = mime(file);
                        String encoding = type.startsWith("text/") || file.endsWith(".js") ? "UTF-8" : null;
                        return new WebResourceResponse(type, encoding, getAssets().open("game/" + file));
                    } catch (IOException missing) {
                        // Avoid downloading different code if the package is incomplete.
                    }
                }
            } else if (!request.isForMainFrame() && ("https".equals(uri.getScheme())
                    || "data".equals(uri.getScheme()) || "blob".equals(uri.getScheme()))) {
                return null; // HTTPS services and inline art rendered by the game.
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme())
                    && !sameOrigin(uri)) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                catch (ActivityNotFoundException ignored) { }
            }
            return true;
        }
    }

    private final class ArtworkPicker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                   FileChooserParams params) {
            if (picker != null || params.getMode() != FileChooserParams.MODE_OPEN) return false;
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*").putExtra(Intent.EXTRA_MIME_TYPES,
                            new String[]{"image/png", "image/jpeg", "image/webp"});
            picker = callback;
            try { startActivityForResult(pick, PICK_ART); }
            catch (ActivityNotFoundException unavailable) { completePicker(null); }
            return true;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_ART) {
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            completePicker(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        }
    }

    private void completePicker(Uri[] files) {
        if (picker != null) picker.onReceiveValue(files);
        picker = null;
    }

    private void back() {
        // Dismiss the topmost dialog using its own cancel handler. A running match
        // opens game settings so Back never disconnects the group by accident.
        game.evaluateJavascript("""
            (() => {
              const dialog = [...document.querySelectorAll('dialog[open]')].pop();
              if (dialog) {
                if (dialog.requestClose) dialog.requestClose();
                else if (dialog.dispatchEvent(new Event('cancel', {cancelable:true}))) dialog.close();
                return true;
              }
              const button = document.querySelector('.top-settings, [data-back]');
              if (button) { button.click(); return true; }
              return false;
            })()
            """, handled -> {
            if ("false".equals(handled)) moveTaskToBack(true);
        });
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { back(); }

    @Override protected void onPause() {
        game.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        game.onResume();
    }

    @Override protected void onDestroy() {
        completePicker(null);
        game.destroy();
        super.onDestroy();
    }
}
