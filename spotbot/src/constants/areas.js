export const AREA_DISPLAY_BY_CODE = {
  A: 'NMIA Entry-Side Parking',
  B: 'NMIA Central Parking',
  C: 'NMIA East-Side Parking',
  D: 'NMIA West-Side Parking',
  E: 'NMIA North-Side Parking',
  F: 'NMIA South-Side Parking',
};

export function getAreaCodeFromName(value) {
  const text = String(value || '').trim();
  const match = text.match(/Area[_\s-]*([A-F])/i);
  if (match) return match[1].toUpperCase();
  if (/^[A-F]$/i.test(text)) return text.toUpperCase();
  return text.replace(/[^A-Za-z]/g, '').slice(0, 1).toUpperCase() || 'A';
}

export function getAreaDisplayName(value) {
  const code = getAreaCodeFromName(value);
  return AREA_DISPLAY_BY_CODE[code] || `Area ${code}`;
}
