/**
 * ParkingSlot – Single parking spot UI for SpotBot IoT Smart Parking.
 * Ready to receive real status from WebSocket/ESP32; currently driven by props.
 */
export default function ParkingSlot({ slotNumber, isOccupied }) {
  const statusLabel = isOccupied ? 'Occupied' : 'Available';
  const statusColor = isOccupied
    ? 'border-red-500/60 bg-red-950/60 text-red-100'
    : 'border-emerald-500/60 bg-emerald-950/50 text-emerald-100';

  return (
    <div
      className={`
        relative flex flex-col items-center justify-center
        rounded-2xl border shadow-soft transition-all duration-300
        min-h-[140px] p-4
        ${statusColor}
        hover:-translate-y-0.5
      `}
      role="status"
      aria-label={`Slot ${slotNumber}: ${statusLabel}`}
    >
      {/* Slot number badge */}
      <span className="absolute top-3 left-3 text-white/90 font-semibold text-sm">
        #{slotNumber}
      </span>

      {/* Status icon */}
      <span className="text-3xl mb-2" aria-hidden>
        {isOccupied ? '●' : '○'}
      </span>

      <span className="font-semibold text-lg">
        {statusLabel}
      </span>

      <span className="text-sm mt-0.5 opacity-80">
        {isOccupied ? 'Unavailable' : 'Ready'}
      </span>
    </div>
  );
}
