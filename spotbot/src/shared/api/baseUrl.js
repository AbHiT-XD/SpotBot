/** Django API root (Vite proxy `/api` in dev, or absolute URL in production). */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
