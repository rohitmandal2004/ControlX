package com.controlx.remote;

import android.app.DownloadManager;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.os.Environment;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private volatile boolean volumeKeysIntercepted = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebSettings settings = this.bridge.getWebView().getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            this.bridge.getWebView().addJavascriptInterface(new NativeBridge(), "ControlXNative");
        }

        // Route Android hardware/gesture Back press into ControlX web navigation
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "(function(){ return typeof window.__controlxHandleBack === 'function' ? window.__controlxHandleBack() : false; })();",
                        result -> {
                            if (!"true".equals(result)) {
                                moveTaskToBack(true);
                            }
                        }
                    );
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (volumeKeysIntercepted) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    final String dir = (code == KeyEvent.KEYCODE_VOLUME_UP) ? "up" : "down";
                    if (this.bridge != null && this.bridge.getWebView() != null) {
                        this.bridge.getWebView().post(() ->
                            this.bridge.getWebView().evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('controlx-hw-volume', { detail: '" + dir + "' }));",
                                null
                            )
                        );
                    }
                }
                // Consume both ACTION_DOWN and ACTION_UP so Android phone volume bar does not appear
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    public class NativeBridge {
        @JavascriptInterface
        public void setKeepScreenOn(final boolean enabled) {
            runOnUiThread(() -> {
                if (enabled) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public void setVolumeKeysEnabled(final boolean enabled) {
            volumeKeysIntercepted = enabled;
        }

        @JavascriptInterface
        public void setLandscapeMode(final boolean landscape) {
            runOnUiThread(() -> {
                setRequestedOrientation(
                    landscape
                        ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                );
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                if (controller != null) {
                    if (landscape) {
                        controller.setSystemBarsBehavior(
                            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                        );
                        controller.hide(WindowInsetsCompat.Type.systemBars());
                    } else {
                        controller.show(WindowInsetsCompat.Type.systemBars());
                    }
                }
            });
        }

        @JavascriptInterface
        public void finishApp() {
            runOnUiThread(() -> moveTaskToBack(true));
        }

        @JavascriptInterface
        public boolean downloadFile(final String url, final String filename, final String token) {
            try {
                String safeName = filename == null ? "download" : filename.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
                if (safeName.isEmpty()) safeName = "download";
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                if (token != null && !token.isEmpty()) {
                    req.addRequestHeader("Authorization", "Bearer " + token);
                }
                req.setTitle(safeName);
                req.setDescription("Downloading from laptop via Click-It");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    return true;
                }
            } catch (Exception ignored) {
            }
            return false;
        }

        @JavascriptInterface
        public boolean sendWakeOnLan(final String macAddress) {
            if (macAddress == null) return false;
            String clean = macAddress.replaceAll("[^0-9A-Fa-f]", "");
            if (clean.length() != 12) return false;
            byte[] macBytes = new byte[6];
            for (int i = 0; i < 6; i++) {
                macBytes[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
            }
            byte[] packet = new byte[6 + 16 * 6];
            for (int i = 0; i < 6; i++) packet[i] = (byte) 0xFF;
            for (int i = 6; i < packet.length; i += 6) {
                System.arraycopy(macBytes, 0, packet, i, 6);
            }
            DatagramSocket socket = null;
            try {
                socket = new DatagramSocket();
                socket.setBroadcast(true);
                Set<InetAddress> targets = new HashSet<>();
                targets.add(InetAddress.getByName("255.255.255.255"));
                try {
                    Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
                    while (ifaces != null && ifaces.hasMoreElements()) {
                        NetworkInterface iface = ifaces.nextElement();
                        if (!iface.isUp() || iface.isLoopback()) continue;
                        for (InterfaceAddress addr : iface.getInterfaceAddresses()) {
                            InetAddress bcast = addr.getBroadcast();
                            if (bcast != null) targets.add(bcast);
                        }
                    }
                } catch (Exception ignored) {
                }
                for (InetAddress target : targets) {
                    try {
                        socket.send(new DatagramPacket(packet, packet.length, target, 9));
                        socket.send(new DatagramPacket(packet, packet.length, target, 7));
                    } catch (Exception ignored) {
                    }
                }
                return true;
            } catch (Exception ignored) {
                return false;
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {
                    }
                }
            }
        }

        @JavascriptInterface
        public String discoverLaptops(int timeoutMs) {
            int clampedTimeout = Math.max(400, Math.min(timeoutMs, 2500));
            JSONArray results = new JSONArray();
            Set<String> seen = new HashSet<>();
            DatagramSocket socket = null;
            WifiManager.MulticastLock multicastLock = null;
            try {
                try {
                    WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (wifi != null) {
                        multicastLock = wifi.createMulticastLock("controlx_udp_discovery");
                        multicastLock.setReferenceCounted(false);
                        multicastLock.acquire();
                    }
                } catch (Exception ignored) {
                }

                socket = new DatagramSocket();
                socket.setBroadcast(true);
                socket.setSoTimeout(250);

                byte[] payload = "CONTROLX_DISCOVER".getBytes(StandardCharsets.UTF_8);

                Set<InetAddress> targets = new HashSet<>();
                targets.add(InetAddress.getByName("255.255.255.255"));
                try {
                    Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
                    while (ifaces != null && ifaces.hasMoreElements()) {
                        NetworkInterface iface = ifaces.nextElement();
                        if (!iface.isUp() || iface.isLoopback()) continue;
                        for (InterfaceAddress addr : iface.getInterfaceAddresses()) {
                            InetAddress bcast = addr.getBroadcast();
                            if (bcast != null) targets.add(bcast);
                        }
                    }
                } catch (Exception ignored) {
                }

                long startTime = System.currentTimeMillis();
                long deadline = startTime + clampedTimeout;
                boolean sentSecondBurst = false;

                for (InetAddress target : targets) {
                    try {
                        DatagramPacket pkt = new DatagramPacket(payload, payload.length, target, 8766);
                        socket.send(pkt);
                    } catch (Exception ignored) {
                    }
                }

                byte[] buf = new byte[4096];
                while (System.currentTimeMillis() < deadline) {
                    if (!sentSecondBurst && (System.currentTimeMillis() - startTime) >= 250) {
                        sentSecondBurst = true;
                        for (InetAddress target : targets) {
                            try {
                                DatagramPacket pkt = new DatagramPacket(payload, payload.length, target, 8766);
                                socket.send(pkt);
                            } catch (Exception ignored) {
                            }
                        }
                    }
                    try {
                        DatagramPacket resp = new DatagramPacket(buf, buf.length);
                        socket.receive(resp);
                        String text = new String(resp.getData(), 0, resp.getLength(), StandardCharsets.UTF_8).trim();
                        JSONObject obj = new JSONObject(text);
                        if ("controlx".equals(obj.optString("service"))) {
                            String host = obj.optString("hostname", "");
                            String ip = obj.optString("lan_ip", resp.getAddress().getHostAddress());
                            String key = host + "@" + ip;
                            if (!seen.contains(key)) {
                                seen.add(key);
                                if (obj.isNull("lan_ip") || obj.optString("lan_ip").isEmpty()) {
                                    obj.put("lan_ip", resp.getAddress().getHostAddress());
                                }
                                results.put(obj);
                            }
                        }
                    } catch (SocketTimeoutException ignored) {
                    } catch (Exception ignored) {
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {
                    }
                }
                if (multicastLock != null) {
                    try {
                        if (multicastLock.isHeld()) {
                            multicastLock.release();
                        }
                    } catch (Exception ignored) {
                    }
                }
            }
            return results.toString();
        }
    }
}
