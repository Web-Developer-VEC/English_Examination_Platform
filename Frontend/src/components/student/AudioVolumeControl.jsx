import { useState, useRef } from "react";
import { Volume2, Volume1, VolumeX } from "lucide-react";

/**
 * Floating bottom-right audio level control with vertical hover expansion
 * and >100% audio boost support (up to 300%).
 */
export default function AudioVolumeControl({
  volume,
  onVolumeChange,
  canBoost = true,
  maxVolume = 300,
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const lastNonZeroVolumeRef = useRef(100);

  const effectiveMax = canBoost ? maxVolume : 100;
  const displayVolume = Math.min(volume, effectiveMax);
  const isBoosted = canBoost && displayVolume > 100;
  const isMuted = displayVolume === 0;
  const isOpen = isHovered || isDragging;

  const handleSliderChange = (e) => {
    const next = Number(e.target.value);
    if (next > 0) {
      lastNonZeroVolumeRef.current = next;
    }
    onVolumeChange(next);
  };

  const handleToggleMute = () => {
    if (isMuted) {
      const restore = Math.min(lastNonZeroVolumeRef.current || 100, effectiveMax);
      onVolumeChange(restore);
    } else {
      lastNonZeroVolumeRef.current = displayVolume;
      onVolumeChange(0);
    }
  };

  const VolumeIcon = isMuted ? VolumeX : displayVolume < 50 ? Volume1 : Volume2;

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="fixed bottom-6 right-6 z-50 flex flex-col items-center bg-white border border-slate-200 rounded-full shadow-lg transition-all duration-300 ease-out select-none"
      aria-label="Audio level control"
    >
      {/* Vertical expandable slider bar (opens upwards) */}
      <div
        className={`flex flex-col items-center overflow-hidden transition-all duration-300 ease-out ${
          isOpen ? "max-h-[260px] opacity-100 pt-3 pb-1 px-1.5" : "max-h-0 opacity-0 py-0 px-1.5"
        }`}
      >
        <div className="flex flex-col items-center gap-2.5">
          {/* Volume percentage & Boost label */}
          <div className="flex flex-col items-center leading-tight">
            <span
              className={`text-xs font-mono font-bold ${
                isBoosted
                  ? "text-amber-600"
                  : isMuted
                    ? "text-slate-400"
                    : "text-[#800000]"
              }`}
            >
              {displayVolume}%
            </span>
            <span className="text-[9px] font-semibold text-slate-400 uppercase tracking-wider">
              {isBoosted ? "Boost" : "Vol"}
            </span>
          </div>

          {/* Vertical range slider */}
          <div className="relative w-8 h-36 flex items-center justify-center">
            <input
              type="range"
              min={0}
              max={effectiveMax}
              step={5}
              value={displayVolume}
              onChange={handleSliderChange}
              onPointerDown={() => setIsDragging(true)}
              onPointerUp={() => setIsDragging(false)}
              onPointerCancel={() => setIsDragging(false)}
              onBlur={() => setIsDragging(false)}
              aria-label="Audio volume and boost"
              className={`w-36 h-1.5 -rotate-90 rounded-full appearance-none cursor-pointer bg-slate-200 ${
                isBoosted ? "accent-amber-500" : "accent-[#800000]"
              }`}
            />
            {canBoost && (
              <span
                title="100% normal level"
                style={{ bottom: `${(100 / effectiveMax) * 100}%` }}
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-3 h-0.5 bg-slate-400/70 rounded-full"
              />
            )}
          </div>

          {canBoost && (
            <button
              type="button"
              onClick={() => onVolumeChange(displayVolume > 100 ? 100 : 200)}
              title={
                displayVolume > 100
                  ? "Reset to 100%"
                  : "Quick boost to 200%"
              }
              className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider transition-colors ${
                isBoosted
                  ? "bg-amber-100 text-amber-700 hover:bg-amber-200"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {isBoosted ? "100%" : "Boost"}
            </button>
          )}
        </div>
      </div>

      {/* Bottom-right trigger icon */}
      <button
        type="button"
        onClick={handleToggleMute}
        title={
          isMuted
            ? "Unmute audio"
            : `Mute audio (${displayVolume}%)`
        }
        className={`relative w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${
          isMuted
            ? "text-slate-400 hover:text-slate-600"
            : isBoosted
              ? "text-amber-600 hover:bg-amber-50"
              : "text-[#800000] hover:bg-red-50/60"
        }`}
      >
        <VolumeIcon className="w-5 h-5" />
        {isBoosted && !isOpen && (
          <span className="absolute -top-1 -right-1 px-1.5 py-0.5 text-[9px] font-bold leading-none rounded-full bg-amber-500 text-white shadow-sm">
            {displayVolume}%
          </span>
        )}
      </button>
    </div>
  );
}
