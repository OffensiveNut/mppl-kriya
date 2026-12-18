package id.kriyaekspor.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Local loopback HTTP/1.1 reverse proxy + persistent flash offline mirror on 127.0.0.1:3080.
 *
 * Keeps Android WebView on one permanent secure-context origin (http://localhost:3080) so
 * Service Worker, IndexedDB, LocalStorage, and Cookies never split across USB unplug,
 * Wi-Fi LAN switching, Airplane Mode, or full phone reboots.
 */
public final class LocalBridgeProxy {

    public static final int LOCAL_PORT = 3080;
    public static final String LOCAL_ORIGIN = "http://localhost:" + LOCAL_PORT;

    private static final String TAG = "KriyaProxy";
    private static final String PREFS_NAME = "kriyaekspor_pwa_prefs";
    private static final String KEY_CUSTOM_UPSTREAM = "upstream_url";
    private static final String USB_UPSTREAM = "http://127.0.0.1:3001";
    private static final String LAN_UPSTREAM = "http://10.28.73.109:3001";
    private static final String USB_DEV_UPSTREAM = "http://127.0.0.1:3000";
    private static final String LAN_DEV_UPSTREAM = "http://10.28.73.109:3000";

    private static LocalBridgeProxy instance;

    private final Context appContext;
    private final File staticMirrorDir;
    private final File pagesMirrorDir;
    private final ExecutorService workers;

    private volatile ServerSocket serverSocket;
    private volatile boolean running = false;
    private volatile String lastGoodUpstream = null;

    private LocalBridgeProxy(Context context) {
        this.appContext = context.getApplicationContext();
        File rootMirror = new File(appContext.getFilesDir(), "offline-mirror");
        this.staticMirrorDir = new File(rootMirror, "static");
        this.pagesMirrorDir = new File(rootMirror, "pages");
        //noinspection ResultOfMethodCallIgnored
        this.staticMirrorDir.mkdirs();
        //noinspection ResultOfMethodCallIgnored
        this.pagesMirrorDir.mkdirs();
        this.workers = Executors.newFixedThreadPool(12);
    }

    public static synchronized LocalBridgeProxy ensureStarted(Context context) {
        if (instance == null) {
            instance = new LocalBridgeProxy(context);
        }
        instance.startIfNeeded();
        return instance;
    }

    private synchronized void startIfNeeded() {
        if (running && serverSocket != null && !serverSocket.isClosed()) {
            return;
        }
        try {
            ServerSocket ss = new ServerSocket(
                    LOCAL_PORT,
                    64,
                    InetAddress.getByName("127.0.0.1")
            );
            ss.setReuseAddress(true);
            this.serverSocket = ss;
            this.running = true;

            Thread acceptThread = new Thread(() -> {
                while (running && !ss.isClosed()) {
                    try {
                        Socket client = ss.accept();
                        workers.execute(() -> handleClient(client));
                    } catch (IOException ignored) {
                        if (!running) break;
                    }
                }
            }, "KriyaLocalBridgeAccept");
            acceptThread.setDaemon(true);
            acceptThread.start();
        } catch (IOException ignored) {
            // If already bound by same process, reuse existing socket
        }
    }

    public String getCustomUpstream() {
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return normalizeOrigin(prefs.getString(KEY_CUSTOM_UPSTREAM, ""));
    }

    public void setCustomUpstream(String rawUrl) {
        String normalized = normalizeOrigin(rawUrl);
        appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_CUSTOM_UPSTREAM, normalized)
                .apply();
        this.lastGoodUpstream = normalized.isEmpty() ? null : normalized;
    }

    public String getActiveUpstreamSummary() {
        String active = lastGoodUpstream;
        String custom = getCustomUpstream();
        if (active != null && !active.isEmpty()) {
            if (USB_UPSTREAM.equals(active)) return "USB (" + active + ")";
            if (USB_DEV_UPSTREAM.equals(active)) return "USB Dev (" + active + ")";
            if (LAN_UPSTREAM.equals(active) || LAN_DEV_UPSTREAM.equals(active)) {
                return "Wi-Fi LAN (" + active + ")";
            }
            return active;
        }
        if (!custom.isEmpty()) {
            return custom;
        }
        return "Otomatis (USB 3001/3000 & Wi-Fi " + LAN_UPSTREAM.replace("http://", "") + ")";
    }

    public void clearUserMirror() {
        deleteChildren(pagesMirrorDir);
    }

    private static void deleteChildren(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static String normalizeOrigin(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return "";
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            trimmed = "http://" + trimmed;
        }
        try {
            URL u = new URL(trimmed);
            int port = u.getPort();
            StringBuilder sb = new StringBuilder();
            sb.append(u.getProtocol()).append("://").append(u.getHost());
            if (port != -1 && port != u.getDefaultPort()) {
                sb.append(":").append(port);
            }
            return sb.toString();
        } catch (Exception ignored) {
            while (trimmed.endsWith("/")) {
                trimmed = trimmed.substring(0, trimmed.length() - 1);
            }
            return trimmed;
        }
    }

    private List<String> buildUpstreamCandidates() {
        List<String> list = new ArrayList<>();
        String good = lastGoodUpstream;
        if (good != null && !good.isEmpty()) {
            list.add(good);
        }
        String custom = getCustomUpstream();
        if (!custom.isEmpty() && !list.contains(custom)) {
            list.add(custom);
        }
        if (!list.contains(USB_UPSTREAM)) {
            list.add(USB_UPSTREAM);
        }
        if (!list.contains(LAN_UPSTREAM)) {
            list.add(LAN_UPSTREAM);
        }
        if (!list.contains(USB_DEV_UPSTREAM)) {
            list.add(USB_DEV_UPSTREAM);
        }
        if (!list.contains(LAN_DEV_UPSTREAM)) {
            list.add(LAN_DEV_UPSTREAM);
        }
        return list;
    }

    private void handleClient(Socket socket) {
        try {
            socket.setSoTimeout(15000);
            BufferedInputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            String requestLine = readLineAscii(in);
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) {
                return;
            }
            String method = parts[0].toUpperCase(Locale.ROOT);
            String target = parts[1];
            if (!target.startsWith("/")) {
                try {
                    URL u = new URL(target);
                    target = u.getPath() + (u.getQuery() != null ? "?" + u.getQuery() : "");
                } catch (Exception ignored) {
                    target = "/";
                }
            }

            Map<String, String> headers = new LinkedHashMap<>();
            int contentLength = 0;
            String line;
            while ((line = readLineAscii(in)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon <= 0) continue;
                String name = line.substring(0, colon).trim();
                String value = line.substring(colon + 1).trim();
                String lower = name.toLowerCase(Locale.ROOT);
                if ("content-length".equals(lower)) {
                    try {
                        contentLength = Integer.parseInt(value);
                    } catch (NumberFormatException ignored) {
                        contentLength = 0;
                    }
                }
                headers.put(name, value);
            }

            byte[] reqBody = null;
            if (contentLength > 0 && contentLength <= 16 * 1024 * 1024) {
                reqBody = readExactBytes(in, contentLength);
            }

            String pathname = extractPathname(target);
            boolean isRsc = isRscRequest(target, headers);

            // Fast path: immutable Next.js static chunks cached on disk can be served directly
            // when offline or after upstream check. We try upstream first for freshness except
            // immutable /_next/static/* which is content-hashed and safe to serve from mirror immediately!
            if (("GET".equals(method) || "HEAD".equals(method)) && isImmutableStaticPath(pathname)) {
                MirrorEntry cachedChunk = readMirror(staticMirrorDir, pathname, false);
                if (cachedChunk != null) {
                    writeSimpleResponse(
                            out,
                            200,
                            "OK",
                            cachedChunk.contentType,
                            "HEAD".equals(method) ? new byte[0] : cachedChunk.body,
                            true,
                            "public, max-age=31536000, immutable"
                    );
                    return;
                }
            }

            ProxyResponse upstreamResp = tryForwardAcrossUpstreams(method, target, headers, reqBody);
            if (upstreamResp != null) {
                // Mirror 200 OK GET responses for offline cold-start reliability
                if ("GET".equals(method) && upstreamResp.statusCode == 200) {
                    maybeSaveToMirror(pathname, isRsc, upstreamResp.contentType, upstreamResp.body);
                }
                writeProxyResponse(out, method, upstreamResp);
                return;
            }

            // ALL upstreams unreachable -> serve persistent offline mirror or clean offline 503 JSON
            handleOfflineFallback(out, method, pathname, isRsc);
        } catch (Throwable ignored) {
            // Client closed connection or transient socket error
        } finally {
            try {
                socket.close();
            } catch (IOException ignored) {
                // ignore
            }
        }
    }

    private ProxyResponse tryForwardAcrossUpstreams(
            String method,
            String target,
            Map<String, String> reqHeaders,
            byte[] reqBody
    ) {
        List<String> candidates = buildUpstreamCandidates();
        for (String origin : candidates) {
            try {
                ProxyResponse resp = forwardOnce(origin, method, target, reqHeaders, reqBody);
                if (resp != null) {
                    lastGoodUpstream = origin;
                    return resp;
                }
            } catch (IOException err) {
                Log.w(TAG, "Upstream unreachable (" + origin + target + "): " + err.getMessage());
                if (origin.equals(lastGoodUpstream)) {
                    lastGoodUpstream = null;
                }
            }
        }
        return null;
    }

    private ProxyResponse forwardOnce(
            String upstreamOrigin,
            String method,
            String target,
            Map<String, String> reqHeaders,
            byte[] reqBody
    ) throws IOException {
        URL url = new URL(upstreamOrigin + target);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        boolean isLoopback = upstreamOrigin.contains("127.0.0.1") || upstreamOrigin.contains("localhost");
        conn.setConnectTimeout(isLoopback ? 400 : 1500);
        conn.setReadTimeout(15000);
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setRequestMethod(method);

        for (Map.Entry<String, String> entry : reqHeaders.entrySet()) {
            String lower = entry.getKey().toLowerCase(Locale.ROOT);
            if ("host".equals(lower)
                    || "connection".equals(lower)
                    || "accept-encoding".equals(lower)
                    || "content-length".equals(lower)) {
                continue;
            }
            conn.setRequestProperty(entry.getKey(), entry.getValue());
        }
        // Force uncompressed upstream response so local Content-Length framing is always exact
        conn.setRequestProperty("Accept-Encoding", "identity");

        if (!"GET".equals(method) && !"HEAD".equals(method) && !"DELETE".equals(method) && !"OPTIONS".equals(method)) {
            byte[] payload = reqBody != null ? reqBody : new byte[0];
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                if (payload.length > 0) {
                    os.write(payload);
                }
                os.flush();
            }
        }

        int statusCode = conn.getResponseCode();
        String statusText = conn.getResponseMessage();
        if (statusText == null || statusText.isEmpty()) {
            statusText = defaultReasonPhrase(statusCode);
        }

        InputStream respStream = statusCode >= 400 ? conn.getErrorStream() : conn.getInputStream();
        byte[] bodyBytes = new byte[0];
        if (respStream != null && !"HEAD".equals(method)) {
            bodyBytes = readAllBytes(respStream);
        }

        List<String[]> outHeaders = new ArrayList<>();
        String contentType = "application/octet-stream";

        Map<String, List<String>> rawHeaders = conn.getHeaderFields();
        for (Map.Entry<String, List<String>> entry : rawHeaders.entrySet()) {
            String key = entry.getKey();
            if (key == null) continue;
            String lower = key.toLowerCase(Locale.ROOT);
            if ("transfer-encoding".equals(lower)
                    || "connection".equals(lower)
                    || "keep-alive".equals(lower)
                    || "content-length".equals(lower)
                    || "content-encoding".equals(lower)) {
                continue;
            }
            List<String> values = entry.getValue();
            if (values == null) continue;
            for (String val : values) {
                if (val == null) continue;
                if ("content-type".equals(lower)) {
                    contentType = val;
                }
                if ("location".equals(lower)) {
                    val = rewriteLocation(val, upstreamOrigin);
                } else if ("set-cookie".equals(lower)) {
                    val = sanitizeSetCookie(val);
                }
                outHeaders.add(new String[]{key, val});
            }
        }

        conn.disconnect();
        return new ProxyResponse(statusCode, statusText, contentType, outHeaders, bodyBytes);
    }

    private void handleOfflineFallback(
            OutputStream out,
            String method,
            String pathname,
            boolean isRsc
    ) throws IOException {
        // 1. Static assets (/_next/static/*, /icons/*, /sw.js, /manifest.webmanifest, /favicon.ico)
        if (("GET".equals(method) || "HEAD".equals(method)) && isStaticMirrorPath(pathname)) {
            MirrorEntry entry = readMirror(staticMirrorDir, pathname, false);
            if (entry != null) {
                writeSimpleResponse(
                        out,
                        200,
                        "OK",
                        entry.contentType,
                        "HEAD".equals(method) ? new byte[0] : entry.body,
                        true,
                        "no-store"
                );
                return;
            }
        }

        // 2. Cached media (/api/media/*) for offline 2D blueprints & photos
        if (("GET".equals(method) || "HEAD".equals(method)) && pathname.startsWith("/api/media/")) {
            MirrorEntry media = readMirror(pagesMirrorDir, pathname, false);
            if (media != null) {
                writeSimpleResponse(
                        out,
                        200,
                        "OK",
                        media.contentType,
                        "HEAD".equals(method) ? new byte[0] : media.body,
                        true,
                        "no-store"
                );
                return;
            }
        }

        // 3. Any live API call while offline -> immediate JSON 503 with X-Kriya-Offline: 1
        if (pathname.startsWith("/api/")) {
            byte[] json = "{\"error\":\"Sinyal terputus. Menampilkan data tersimpan di perangkat.\",\"offline\":true}"
                    .getBytes(StandardCharsets.UTF_8);
            writeOfflineApiResponse(out, "HEAD".equals(method) ? new byte[0] : json);
            return;
        }

        // 4. Mirrored page HTML or Next.js RSC soft-navigation payload
        if ("GET".equals(method) || "HEAD".equals(method)) {
            MirrorEntry exact = readMirror(pagesMirrorDir, pathname, isRsc);
            if (exact != null) {
                writeSimpleResponse(
                        out,
                        200,
                        "OK",
                        exact.contentType,
                        "HEAD".equals(method) ? new byte[0] : exact.body,
                        true,
                        "no-store"
                );
                return;
            }
            if (isRsc) {
                // Return 503 for uncached RSC so Next.js router falls back to full navigation -> mirrored HTML
                writeOfflineApiResponse(out, "Offline RSC".getBytes(StandardCharsets.UTF_8));
                return;
            }
            if (pathname.startsWith("/dashboard")) {
                MirrorEntry dashFallback = readMirror(pagesMirrorDir, "/dashboard", false);
                if (dashFallback != null) {
                    writeSimpleResponse(
                            out,
                            200,
                            "OK",
                            dashFallback.contentType,
                            "HEAD".equals(method) ? new byte[0] : dashFallback.body,
                            true,
                            "no-store"
                    );
                    return;
                }
            }
            MirrorEntry rootFallback = readMirror(pagesMirrorDir, "/", false);
            if (rootFallback != null) {
                writeSimpleResponse(
                        out,
                        200,
                        "OK",
                        rootFallback.contentType,
                        "HEAD".equals(method) ? new byte[0] : rootFallback.body,
                        true,
                        "no-store"
                );
                return;
            }
        }

        // 5. First-ever launch while completely offline (no mirror saved yet)
        byte[] setupHtml = buildFirstBootOfflineHtml(getActiveUpstreamSummary())
                .getBytes(StandardCharsets.UTF_8);
        writeSimpleResponse(
                out,
                503,
                "Service Unavailable",
                "text/html; charset=utf-8",
                "HEAD".equals(method) ? new byte[0] : setupHtml,
                false,
                "no-store"
        );
    }

    private void maybeSaveToMirror(
            String pathname,
            boolean isRsc,
            String contentType,
            byte[] body
    ) {
        if (body == null || body.length == 0 || body.length > 8 * 1024 * 1024) {
            return;
        }
        if (isStaticMirrorPath(pathname)) {
            writeMirror(staticMirrorDir, pathname, false, contentType, body);
            return;
        }
        if (isPageMirrorPath(pathname)) {
            writeMirror(pagesMirrorDir, pathname, isRsc, contentType, body);
        }
    }

    private static boolean isImmutableStaticPath(String pathname) {
        return pathname.startsWith("/_next/static/");
    }

    private static boolean isStaticMirrorPath(String pathname) {
        return pathname.startsWith("/_next/static/")
                || pathname.startsWith("/icons/")
                || "/icon.svg".equals(pathname)
                || "/manifest.webmanifest".equals(pathname)
                || "/favicon.ico".equals(pathname)
                || "/sw.js".equals(pathname)
                || "/robots.txt".equals(pathname);
    }

    private static boolean isPageMirrorPath(String pathname) {
        return "/".equals(pathname)
                || "/login".equals(pathname)
                || "/dashboard".equals(pathname)
                || pathname.startsWith("/dashboard/")
                || pathname.startsWith("/api/media/");
    }

    private static boolean isRscRequest(String target, Map<String, String> headers) {
        if (target.contains("_rsc=")) return true;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            String lower = e.getKey().toLowerCase(Locale.ROOT);
            if ("rsc".equals(lower) && "1".equals(e.getValue().trim())) return true;
            if ("next-router-prefetch".equals(lower) && "1".equals(e.getValue().trim())) return true;
        }
        return false;
    }

    private static String extractPathname(String target) {
        int q = target.indexOf('?');
        String path = q >= 0 ? target.substring(0, q) : target;
        if (path.length() > 1 && path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        return path.isEmpty() ? "/" : path;
    }

    private static String mirrorKeyHash(String pathname, boolean isRsc) {
        String raw = pathname + "|" + (isRsc ? "rsc" : "doc");
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format(Locale.ROOT, "%02x", b));
            }
            return hex.toString();
        } catch (Exception ignored) {
            return Integer.toHexString(raw.hashCode());
        }
    }

    private static void writeMirror(
            File dir,
            String pathname,
            boolean isRsc,
            String contentType,
            byte[] body
    ) {
        String key = mirrorKeyHash(pathname, isRsc);
        File binTmp = new File(dir, key + ".bin.tmp");
        File binFile = new File(dir, key + ".bin");
        File metaFile = new File(dir, key + ".meta");
        try {
            try (FileOutputStream fos = new FileOutputStream(binTmp)) {
                fos.write(body);
            }
            //noinspection ResultOfMethodCallIgnored
            binTmp.renameTo(binFile);
            try (FileOutputStream mos = new FileOutputStream(metaFile)) {
                String ct = contentType != null ? contentType : "application/octet-stream";
                mos.write(ct.getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException ignored) {
            // Best-effort offline mirror write
        }
    }

    private static MirrorEntry readMirror(File dir, String pathname, boolean isRsc) {
        String key = mirrorKeyHash(pathname, isRsc);
        File binFile = new File(dir, key + ".bin");
        File metaFile = new File(dir, key + ".meta");
        if (!binFile.exists() || !metaFile.exists()) {
            return null;
        }
        try {
            byte[] body = readFileBytes(binFile);
            String ct = new String(readFileBytes(metaFile), StandardCharsets.UTF_8).trim();
            if (ct.isEmpty()) ct = "application/octet-stream";
            return new MirrorEntry(ct, body);
        } catch (IOException ignored) {
            return null;
        }
    }

    private static byte[] readFileBytes(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file)) {
            return readAllBytes(fis);
        }
    }

    private static String rewriteLocation(String location, String upstreamOrigin) {
        if (location.startsWith(upstreamOrigin)) {
            return LOCAL_ORIGIN + location.substring(upstreamOrigin.length());
        }
        if (location.startsWith(USB_UPSTREAM)) {
            return LOCAL_ORIGIN + location.substring(USB_UPSTREAM.length());
        }
        if (location.startsWith(LAN_UPSTREAM)) {
            return LOCAL_ORIGIN + location.substring(LAN_UPSTREAM.length());
        }
        if (location.startsWith(USB_DEV_UPSTREAM)) {
            return LOCAL_ORIGIN + location.substring(USB_DEV_UPSTREAM.length());
        }
        if (location.startsWith(LAN_DEV_UPSTREAM)) {
            return LOCAL_ORIGIN + location.substring(LAN_DEV_UPSTREAM.length());
        }
        return location;
    }

    private static String sanitizeSetCookie(String cookieHeader) {
        // Strip Domain=... and Secure flag so session cookies always bind cleanly to http://localhost:3080
        String cleaned = cookieHeader.replaceAll("(?i);\\s*Domain=[^;]*", "");
        cleaned = cleaned.replaceAll("(?i);\\s*Secure\\b", "");
        return cleaned;
    }

    private static void writeProxyResponse(
            OutputStream out,
            String method,
            ProxyResponse resp
    ) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ")
                .append(resp.statusCode)
                .append(" ")
                .append(resp.statusText)
                .append("\r\n");
        for (String[] h : resp.headers) {
            sb.append(h[0]).append(": ").append(h[1]).append("\r\n");
        }
        sb.append("Content-Length: ").append(resp.body.length).append("\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (!"HEAD".equals(method) && resp.body.length > 0) {
            out.write(resp.body);
        }
        out.flush();
    }

    private static void writeSimpleResponse(
            OutputStream out,
            int statusCode,
            String reason,
            String contentType,
            byte[] body,
            boolean fromMirror,
            String cacheControl
    ) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(statusCode).append(" ").append(reason).append("\r\n");
        sb.append("Content-Type: ").append(contentType).append("\r\n");
        sb.append("Cache-Control: ").append(cacheControl).append("\r\n");
        if (fromMirror) {
            sb.append("X-Kriya-Offline-Mirror: 1\r\n");
        }
        sb.append("Content-Length: ").append(body.length).append("\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private static void writeOfflineApiResponse(OutputStream out, byte[] body) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 503 Service Unavailable\r\n");
        sb.append("Content-Type: application/json; charset=utf-8\r\n");
        sb.append("Cache-Control: no-store\r\n");
        sb.append("X-Kriya-Offline: 1\r\n");
        sb.append("Content-Length: ").append(body.length).append("\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.ISO_8859_1));
        if (body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private static String buildFirstBootOfflineHtml(String activeServer) {
        return "<!doctype html><html lang='id'><head><meta charset='utf-8'/>"
                + "<meta name='viewport' content='width=device-width,initial-scale=1'/>"
                + "<style>"
                + "body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#F8FAFC;color:#0F172A;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box}"
                + ".card{max-width:420px;width:100%;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px;box-shadow:0 4px 20px rgba(15,23,42,.06)}"
                + "h1{margin:0 0 8px;font-size:20px;color:#0F766E}"
                + "p{margin:0 0 14px;font-size:14px;line-height:1.5;color:#475569}"
                + "code{display:block;background:#F1F5F9;padding:8px 10px;border-radius:8px;font-size:12px;word-break:break-all;margin-bottom:16px;color:#0F172A}"
                + "button{width:100%;padding:12px 14px;border-radius:10px;border:none;font-size:14px;font-weight:600;cursor:pointer;margin-top:8px}"
                + ".pri{background:#0F766E;color:#fff}.sec{background:#F1F5F9;color:#0F172A}"
                + "</style></head><body><div class='card'>"
                + "<h1>Hubungkan Sekali untuk Mode Offline</h1>"
                + "<p>Buka aplikasi sambil terhubung ke server sekali saja agar seluruh halaman dan data kerja tersimpan permanen di perangkat. Setelah itu, aplikasi dapat dipakai sepenuhnya tanpa internet.</p>"
                + "<code>" + activeServer + "</code>"
                + "<button class='pri' onclick='KriyaAndroid.retry()'>Coba Hubungkan Ulang</button>"
                + "<button class='sec' onclick='KriyaAndroid.changeServer()'>Ganti Alamat Server</button>"
                + "</div></body></html>";
    }

    private static String readLineAscii(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') {
                break;
            }
            if (b != '\r') {
                buf.write(b);
            }
        }
        if (b == -1 && buf.size() == 0) {
            return null;
        }
        return buf.toString("ISO-8859-1");
    }

    private static byte[] readExactBytes(InputStream in, int length) throws IOException {
        byte[] data = new byte[length];
        int offset = 0;
        while (offset < length) {
            int r = in.read(data, offset, length - offset);
            if (r == -1) break;
            offset += r;
        }
        if (offset == length) return data;
        byte[] trimmed = new byte[offset];
        System.arraycopy(data, 0, trimmed, 0, offset);
        return trimmed;
    }

    private static byte[] readAllBytes(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int read;
        while ((read = in.read(buf)) != -1) {
            out.write(buf, 0, read);
        }
        return out.toByteArray();
    }

    private static String defaultReasonPhrase(int code) {
        switch (code) {
            case 200: return "OK";
            case 201: return "Created";
            case 204: return "No Content";
            case 302: return "Found";
            case 304: return "Not Modified";
            case 307: return "Temporary Redirect";
            case 400: return "Bad Request";
            case 401: return "Unauthorized";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 409: return "Conflict";
            case 429: return "Too Many Requests";
            case 503: return "Service Unavailable";
            default: return "OK";
        }
    }

    private static final class MirrorEntry {
        final String contentType;
        final byte[] body;

        MirrorEntry(String contentType, byte[] body) {
            this.contentType = contentType;
            this.body = body;
        }
    }

    private static final class ProxyResponse {
        final int statusCode;
        final String statusText;
        final String contentType;
        final List<String[]> headers;
        final byte[] body;

        ProxyResponse(
                int statusCode,
                String statusText,
                String contentType,
                List<String[]> headers,
                byte[] body
        ) {
            this.statusCode = statusCode;
            this.statusText = statusText;
            this.contentType = contentType;
            this.headers = headers;
            this.body = body;
        }
    }
}
