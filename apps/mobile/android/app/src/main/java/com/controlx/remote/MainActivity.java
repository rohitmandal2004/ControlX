package com.controlx.remote;

import android.graphics.Color;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import androidx.core.view.WindowCompat;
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
        public String discoverLaptops(int timeoutMs) {
            int clampedTimeout = Math.max(400, Math.min(timeoutMs, 2500));
            JSONArray results = new JSONArray();
            Set<String> seen = new HashSet<>();
            DatagramSocket socket = null;
            try {
                socket = new DatagramSocket();
                socket.setBroadcast(true);
                socket.setSoTimeout(250);

                byte[] payload = "CONTROLX_DISCOVER".getBytes(StandardCharsets.UTF_8);

                // Broadcast to global 255.255.255.255 and every active subnet broadcast address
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
                        DatagramPacket pkt = new DatagramPacket(payload, payload.length, target, 8766);
                        socket.send(pkt);
                    } catch (Exception ignored) {
                    }
                }

                long deadline = System.currentTimeMillis() + clampedTimeout;
                byte[] buf = new byte[2048];
                while (System.currentTimeMillis() < deadline) {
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
                        // Continue until deadline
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
            }
            return results.toString();
        }
    }
}
