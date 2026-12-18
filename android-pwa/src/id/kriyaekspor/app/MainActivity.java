package id.kriyaekspor.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ServiceWorkerController;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {

    private static final String START_URL = LocalBridgeProxy.LOCAL_ORIGIN + "/dashboard";
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private LocalBridgeProxy bridgeProxy;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Start permanent local loopback proxy + flash offline mirror on http://localhost:3080
        bridgeProxy = LocalBridgeProxy.ensureStarted(getApplicationContext());

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0F766E"));
        root.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        root.addView(webView);
        setContentView(root);

        // Apply safe-area insets for status bar, display cutout, gesture bar, and IME keyboard
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars()
                                | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom()
                );
            }
            return insets;
        });

        configureWebView();
        registerNetworkMonitor();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (bridgeProxy != null) {
            LocalBridgeProxy.ensureStarted(getApplicationContext());
        }
        notifyWebNetworkEvent(true);
    }

    @Override
    protected void onDestroy() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Throwable ignored) {
                // ignore
            }
            networkCallback = null;
        }
        super.onDestroy();
    }

    private void registerNetworkMonitor() {
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    notifyWebNetworkEvent(true);
                }

                @Override
                public void onLost(Network network) {
                    notifyWebNetworkEvent(false);
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Throwable ignored) {
            // Safe fallback if OS restricts network callbacks
        }
    }

    private void notifyWebNetworkEvent(boolean connected) {
        if (webView == null) return;
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.dispatchEvent(new CustomEvent('kriya:android-network',{detail:{connected:"
                    + (connected ? "true" : "false")
                    + "}}));";
            try {
                webView.evaluateJavascript(js, null);
            } catch (Throwable ignored) {
                // ignore if page not ready yet
            }
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        // Always let localhost:3080 LocalBridgeProxy + Service Worker manage fresh vs offline mirror
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        try {
            ServiceWorkerController.getInstance()
                    .getServiceWorkerWebSettings()
                    .setAllowContentAccess(true);
            ServiceWorkerController.getInstance()
                    .getServiceWorkerWebSettings()
                    .setAllowFileAccess(true);
        } catch (Throwable ignored) {
            // Safe fallback if WebView build restricts SW settings
        }

        webView.addJavascriptInterface(new AndroidBridge(), "KriyaAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String host = uri.getHost();
                if (host == null
                        || "localhost".equalsIgnoreCase(host)
                        || "127.0.0.1".equals(host)
                        || host.startsWith("10.")
                        || host.startsWith("192.168.")) {
                    return false;
                }
                // External links open in system browser
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    return true;
                } catch (Throwable ignored) {
                    return false;
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                CookieManager.getInstance().flush();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }

                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST_CODE);
                    return true;
                } catch (Throwable err) {
                    filePathCallback = null;
                    Toast.makeText(
                            MainActivity.this,
                            "Tidak dapat membuka pemilih berkas.",
                            Toast.LENGTH_SHORT
                    ).show();
                    return false;
                }
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                    String url,
                    String userAgent,
                    String contentDisposition,
                    String mimetype,
                    long contentLength
            ) {
                String guessName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                if (url.startsWith("blob:")) {
                    String safeName = guessName.replace("'", "");
                    String safeMime = (mimetype != null ? mimetype : "application/octet-stream").replace("'", "");
                    String js = "(function(){"
                            + "fetch('" + url + "')"
                            + ".then(function(r){return r.blob();})"
                            + ".then(function(b){"
                            + "var fr=new FileReader();"
                            + "fr.onloadend=function(){"
                            + "var res=String(fr.result||'');"
                            + "var idx=res.indexOf(',');"
                            + "var b64=idx>=0?res.slice(idx+1):res;"
                            + "KriyaAndroid.saveBase64File(b64,'" + safeName + "','" + safeMime + "');"
                            + "};"
                            + "fr.readAsDataURL(b);"
                            + "});"
                            + "})();";
                    webView.evaluateJavascript(js, null);
                } else if (url.startsWith("data:")) {
                    int comma = url.indexOf(',');
                    if (comma > 0) {
                        String b64 = url.substring(comma + 1);
                        saveBase64ToDownloads(b64, guessName, mimetype != null ? mimetype : "application/octet-stream");
                    }
                } else {
                    downloadHttpToDownloads(url, guessName, mimetype);
                }
            }
        });
    }

    private void downloadHttpToDownloads(String urlStr, String fallbackName, String fallbackMime) {
        String cookie = CookieManager.getInstance().getCookie(urlStr);
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(20000);
                if (cookie != null && !cookie.isEmpty()) {
                    conn.setRequestProperty("Cookie", cookie);
                }
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "Gagal mengunduh berkas (HTTP " + status + ")",
                            Toast.LENGTH_SHORT
                    ).show());
                    return;
                }
                String cd = conn.getHeaderField("Content-Disposition");
                String ct = conn.getContentType();
                String finalName = URLUtil.guessFileName(
                        urlStr,
                        cd,
                        ct != null ? ct : fallbackMime
                );
                if (finalName == null || finalName.isEmpty()) {
                    finalName = fallbackName;
                }
                String finalMime = (ct != null && !ct.isEmpty())
                        ? ct.split(";")[0].trim()
                        : (fallbackMime != null ? fallbackMime : "application/octet-stream");

                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                try (InputStream in = conn.getInputStream()) {
                    byte[] chunk = new byte[8192];
                    int read;
                    while ((read = in.read(chunk)) != -1) {
                        buffer.write(chunk, 0, read);
                    }
                }
                writeBytesToDownloads(buffer.toByteArray(), finalName, finalMime);
            } catch (Throwable err) {
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "Gagal mengunduh berkas.",
                        Toast.LENGTH_SHORT
                ).show());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void saveBase64ToDownloads(String base64, String filename, String mimeType) {
        new Thread(() -> {
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                writeBytesToDownloads(data, filename, mimeType);
            } catch (Throwable err) {
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "Gagal menyimpan berkas.",
                        Toast.LENGTH_SHORT
                ).show());
            }
        }).start();
    }

    private void writeBytesToDownloads(byte[] data, String filename, String mimeType) throws Exception {
        String safeName = (filename == null || filename.trim().isEmpty())
                ? "kriyaekspor-berkas.bin"
                : filename.replaceAll("[^a-zA-Z0-9._-]", "_");
        String safeMime = (mimeType == null || mimeType.trim().isEmpty())
                ? "application/octet-stream"
                : mimeType;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
            values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/KriyaEkspor");
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri != null) {
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out != null) {
                        out.write(data);
                        out.flush();
                    }
                }
            }
        }
        runOnUiThread(() -> Toast.makeText(
                MainActivity.this,
                "Tersimpan di Download/KriyaEkspor/" + safeName,
                Toast.LENGTH_LONG
        ).show());
    }

    private void openServerDialog() {
        runOnUiThread(() -> {
            EditText input = new EditText(this);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
            input.setHint("Kosongkan untuk otomatis (USB + Wi-Fi LAN)");
            input.setText(bridgeProxy.getCustomUpstream());
            new AlertDialog.Builder(this)
                    .setTitle("Alamat Server Sinkronisasi")
                    .setMessage("Masukkan URL server (contoh: http://10.28.73.109:3001 atau https://domain-anda.id). Kosongkan untuk deteksi otomatis USB & Wi-Fi LAN.")
                    .setView(input)
                    .setPositiveButton("Simpan & Hubungkan", (d, w) -> {
                        bridgeProxy.setCustomUpstream(input.getText().toString().trim());
                        Toast.makeText(
                                MainActivity.this,
                                "Server diperbarui: " + bridgeProxy.getActiveUpstreamSummary(),
                                Toast.LENGTH_SHORT
                        ).show();
                        notifyWebNetworkEvent(true);
                        webView.reload();
                    })
                    .setNeutralButton("Reset Otomatis", (d, w) -> {
                        bridgeProxy.setCustomUpstream("");
                        Toast.makeText(
                                MainActivity.this,
                                "Kembali ke deteksi otomatis USB & Wi-Fi LAN",
                                Toast.LENGTH_SHORT
                        ).show();
                        notifyWebNetworkEvent(true);
                        webView.reload();
                    })
                    .setNegativeButton("Batal", null)
                    .show();
        });
    }

    private class AndroidBridge {
        @JavascriptInterface
        public void saveBase64File(String base64, String filename, String mimeType) {
            saveBase64ToDownloads(base64, filename, mimeType);
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> {
                notifyWebNetworkEvent(true);
                webView.loadUrl(START_URL);
            });
        }

        @JavascriptInterface
        public void changeServer() {
            openServerDialog();
        }

        @JavascriptInterface
        public String getServerConfig() {
            return bridgeProxy != null
                    ? bridgeProxy.getActiveUpstreamSummary()
                    : "Otomatis (USB / Wi-Fi LAN)";
        }

        @JavascriptInterface
        public void clearOfflineMirror() {
            if (bridgeProxy != null) {
                bridgeProxy.clearUserMirror();
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST_CODE && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clipData = data.getClipData();
                if (clipData != null && clipData.getItemCount() > 0) {
                    results = new Uri[clipData.getItemCount()];
                    for (int i = 0; i < clipData.getItemCount(); i++) {
                        results[i] = clipData.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }
}
