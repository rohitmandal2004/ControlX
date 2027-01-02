import { useCallback, useEffect, useState } from 'react';

export const APP_VERSION = '1.2.6';
const CACHE_KEY = 'controlx.update_check.v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface AppUpdateState {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string;
  apkUrl: string;
  checking: boolean;
  checkNow: () => Promise<void>;
}

function parseSemver(v: string): [number, number, number] {
  const clean = v.replace(/^v/i, '').trim().split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function isNewer(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

export function useAppUpdate(): AppUpdateState {
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [releaseUrl, setReleaseUrl] = useState('https://github.com/rohitmandal2004/ControlX/releases/latest');
  const [apkUrl, setApkUrl] = useState('https://github.com/rohitmandal2004/ControlX/releases/latest/download/Click-It.apk');
  const [checking, setChecking] = useState(false);

  const checkNow = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch('https://api.github.com/repos/rohitmandal2004/ControlX/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const tag = typeof data?.tag_name === 'string' ? data.tag_name.replace(/^v/i, '') : null;
      if (!tag) return;
      const htmlUrl = typeof data.html_url === 'string' ? data.html_url : releaseUrl;
      const apkAsset = Array.isArray(data.assets)
        ? data.assets.find((a: { name?: string }) => (a.name || '').toLowerCase() === 'click-it.apk')
        : null;
      const nextApkUrl = apkAsset?.browser_download_url || apkUrl;
      setLatestVersion(tag);
      setReleaseUrl(htmlUrl);
      setApkUrl(nextApkUrl);
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ checkedAt: Date.now(), tag, htmlUrl, nextApkUrl })
        );
      } catch {
        // ignore storage errors
      }
    } catch {
      // offline / local LAN without internet — silently ignore
    } finally {
      setChecking(false);
    }
  }, [releaseUrl, apkUrl]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.tag) setLatestVersion(parsed.tag);
        if (parsed?.htmlUrl) setReleaseUrl(parsed.htmlUrl);
        if (parsed?.nextApkUrl) setApkUrl(parsed.nextApkUrl);
        if (parsed?.checkedAt && Date.now() - parsed.checkedAt < CACHE_TTL_MS) {
          return;
        }
      }
    } catch {
      // ignore
    }
    checkNow();
  }, [checkNow]);

  return {
    currentVersion: APP_VERSION,
    latestVersion,
    hasUpdate: Boolean(latestVersion && isNewer(latestVersion, APP_VERSION)),
    releaseUrl,
    apkUrl,
    checking,
    checkNow,
  };
}
