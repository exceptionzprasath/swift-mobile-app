import { NativeModules } from 'react-native';

/**
 * Returns the application version name.
 * On Android, this dynamically reads the `versionName` configured in `android/app/build.gradle`
 * via the native `AppVersionModule` (PackageManager / BuildConfig).
 * If the native module is not yet compiled into the running APK, it falls back to the current build.gradle version ("1.1").
 */
export function getAppVersion(): string {
  try {
    const nativeVersion = NativeModules?.AppVersionModule?.versionName;
    if (nativeVersion && typeof nativeVersion === 'string') {
      return nativeVersion;
    }
  } catch (e) {
    console.warn('[Version] Failed to read native version:', e);
  }
  return '1.2';
}

/**
 * Compares two semantic version strings (e.g. "1.2", "1.10", "2.0.1").
 * Returns:
 *   -1 if v1 < v2
 *    0 if v1 === v2
 *    1 if v1 > v2
 */
export function compareVersions(v1: string, v2: string): -1 | 0 | 1 {
  const parse = (v: string) =>
    String(v || '0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = parseInt(part.replace(/\D/g, ''), 10);
        return Number.isNaN(n) ? 0 : n;
      });

  const a = parse(v1);
  const b = parse(v2);
  const maxLen = Math.max(a.length, b.length);

  for (let i = 0; i < maxLen; i++) {
    const numA = a[i] ?? 0;
    const numB = b[i] ?? 0;
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
}

/**
 * Returns true ONLY when the installed app version is strictly lower than
 * the minimum required server version (from backend .env APP_VERSION).
 * Installed versions equal to or greater than the server version are allowed.
 */
export function isVersionOutdated(installedVersion: string, requiredVersion: string): boolean {
  return compareVersions(installedVersion, requiredVersion) < 0;
}
