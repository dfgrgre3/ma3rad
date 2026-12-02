export interface GeoPoint { lat: number; lng: number }

const valid = (lat: number, lng: number): GeoPoint | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;

/** يقرأ "30.04, 31.23" أو رابط خرائط جوجل (@lat,lng أو q=lat,lng أو ll=). يعيد null إن لم يُفهم. */
export function parseCoordinates(text: string | null | undefined): GeoPoint | null {
  const raw = (text ?? '').trim();
  if (!raw) return null;
  const pair = /(-?\d{1,3}(?:\.\d+)?)\s*[,،;\s]\s*(-?\d{1,3}(?:\.\d+)?)/;
  const link = raw.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
    ?? raw.match(/[?&](?:q|ll|query|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i);
  const m = link ?? (/^[-\d.\s,،;]+$/.test(raw) ? raw.match(pair) : null);
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

export const formatCoordinates = (lat: number | null | undefined, lng: number | null | undefined): string =>
  lat != null && lng != null ? `${lat}, ${lng}` : '';
