declare const __APP_VERSION__: string;
declare const __BUILD_STAMP__: string;

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const BUILD_STAMP = typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : '';

export function formatBuildStamp(stamp: string): string {
  if (!stamp) return 'неизвестно';
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return stamp;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
