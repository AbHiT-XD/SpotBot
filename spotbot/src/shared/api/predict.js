import { API_BASE_URL } from './baseUrl';

function getSpotNumberFromAreaName(areaName, index = 0) {
  const clean = String(areaName || '')
    .replace('Area_', '')
    .replace('Area ', '')
    .trim();
  const areaCode = clean || String.fromCharCode(65 + index);
  return `${areaCode}-${(index + 1) * 3}`;
}

/**
 * Smart Parking: POST /api/predict/ for ML-backed area occupancy and pricing.
 */
export async function fetchPredictions(startTimeIso, endTimeIso) {
  const response = await fetch(`${API_BASE_URL}/predict/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ start_time: startTimeIso, end_time: endTimeIso }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.detail || 'Failed to fetch predictions from ML API.');
  }

  const areas = Array.isArray(payload?.areas) ? payload.areas : [];
  return areas.map((item, index) => ({
    area_name: String(item?.area_name || `Area ${index + 1}`).replace('_', ' '),
    predicted_occupancy: Number(item?.predicted_occupancy ?? 0),
    dynamic_price: Number(item?.dynamic_price ?? 0),
    spot_number: getSpotNumberFromAreaName(item?.area_name, index),
  }));
}
