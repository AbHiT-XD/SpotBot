const THIRTY_MIN_MS = 30 * 60 * 1000;

/**
 * @param {Date} start
 * @param {Date} now
 * @param {number} [windowHours=24]
 * @returns {string|null} User-facing error message, or null if allowed.
 */
export function getBookingStartTimeError(start, now = new Date(), windowHours = 24) {
  const windowEnd = new Date(now.getTime() + windowHours * 60 * 60 * 1000);
  if (start > windowEnd) {
    return 'Start time must be no more than 24 hours after the current time.';
  }
  if (start < now) {
    const graceEnd = new Date(start.getTime() + THIRTY_MIN_MS);
    if (now >= graceEnd) {
      return (
        'That arrival time is no longer bookable; the current half-hour slot can only ' +
        'be booked within 30 minutes of its start.'
      );
    }
  }
  return null;
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function getCountdownState(startTime, endTime, now = new Date()) {
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { phase: 'unknown', msToStart: null, msToEnd: null, isLate: false };
  }

  if (now < start) {
    return {
      phase: 'upcoming',
      msToStart: start.getTime() - now.getTime(),
      msToEnd: end.getTime() - now.getTime(),
      isLate: false,
    };
  }

  if (now >= start && now < end) {
    const lateMs = now.getTime() - start.getTime();
    return {
      phase: 'active',
      msToStart: 0,
      msToEnd: end.getTime() - now.getTime(),
      isLate: lateMs > 0,
      lateMs,
    };
  }

  return { phase: 'ended', msToStart: 0, msToEnd: 0, isLate: false };
}

