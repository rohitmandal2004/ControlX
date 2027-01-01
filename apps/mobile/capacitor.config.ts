import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.controlx.remote',
  appName: 'ControlX',
  webDir: 'dist',
  backgroundColor: '#000000',
  server: {
    // http://localhost is treated as a secure context by Chromium/WebView (enabling Camera & WebRTC)
    // while allowing direct cleartext LAN HTTP/WS connections to the Windows laptop (e.g. 192.168.x.x:8765).
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    backgroundColor: '#000000',
    allowMixedContent: true,
  },
};

export default config;
