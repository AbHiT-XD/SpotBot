import { API_BASE_URL } from './baseUrl';

/**
 * Smart Parking book-slot: GET /api/spots/ (simulation + optional time window only).
 */
export async function fetchSpotsForBooking(areaId, { startTime, endTime } = {}) {
  const params = new URLSearchParams({ area: String(areaId) });
  if (startTime && endTime) {
    params.append('start_time', startTime);
    params.append('end_time', endTime);
  }
  const res = await fetch(`${API_BASE_URL}/spots/?${params.toString()}`);
  if (!res.ok) throw new Error(`Failed to load slots: ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}
