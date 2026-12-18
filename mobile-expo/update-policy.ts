export type AppRelease = { id: string; channel: 'expo' | 'flutter'; packageName: string; versionName: string; versionCode: number; signerSha256: string; sha256: string; fileSizeBytes: number; releaseNotes: string };
export type InstalledApp = Pick<AppRelease, 'channel' | 'packageName' | 'versionName' | 'versionCode' | 'signerSha256'>;
export function compatibleUpdate(value: unknown, installed: InstalledApp): value is AppRelease {
  if (!value || typeof value !== 'object') return false;
  const release = value as AppRelease;
  return release.channel === installed.channel && release.packageName === installed.packageName && release.signerSha256 === installed.signerSha256 &&
    Number.isSafeInteger(release.versionCode) && release.versionCode > installed.versionCode && release.versionCode <= 2100000000 &&
    typeof release.versionName === 'string' && release.versionName.length > 0 && typeof release.releaseNotes === 'string' &&
    /^[a-f0-9-]{36}$/.test(release.id) && /^[a-f0-9]{64}$/.test(release.sha256) &&
    Number.isSafeInteger(release.fileSizeBytes) && release.fileSizeBytes > 0 && release.fileSizeBytes <= 209715200;
}
export function mayUpdate(safeScreen: boolean, training: boolean, foreground: boolean) { return safeScreen && !training && foreground; }
