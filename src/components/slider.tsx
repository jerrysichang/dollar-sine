"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const INSET = 4;
const THUMB = 24;

function snap(value: number): number {
  return Math.round(Math.max(0, Math.min(100, value)) / 10) * 10;
}

/**
 * Ten-percent slider drawn with the selector's track and thumb.
 * The thumb glides between detents on the same settle curve.
 */
export function SplitSlider({
  value,
  onChange,
  label,
  valueText,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  valueText: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [holding, setHolding] = useState(false);
  const shown = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const nearest = Math.round(shown / 10) * 10;

  function percentAt(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return nearest;
    const travel = rect.width - INSET * 2 - THUMB;
    if (travel <= 0) return nearest;
    const along = clientX - rect.left - INSET - THUMB / 2;
    return snap((along / travel) * 100);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    setHolding(true);
    onChange(percentAt(event.clientX));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    onChange(percentAt(event.clientX));
  }

  function onPointerUp() {
    setHolding(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onChange(Math.min(100, Math.floor(shown / 10) * 10 + 10));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onChange(Math.max(0, Math.ceil(shown / 10) * 10 - 10));
    } else if (event.key === "Home") {
      event.preventDefault();
      onChange(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onChange(100);
    }
  }

  const left = `calc(${INSET}px + (100% - ${INSET * 2 + THUMB}px) * ${shown / 100})`;

  return (
    <div className="mt-5">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
        aria-valuetext={valueText}
        data-size="medium"
        data-on-card=""
        data-holding={holding ? "" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        className="welm-selector welm-slider relative cursor-pointer touch-none rounded-full outline-none"
      >
        <div aria-hidden className="welm-thumb pointer-events-none absolute rounded-full" style={{ left }} />
      </div>
      <div className="relative mt-3 h-1" aria-hidden>
        {Array.from({ length: 11 }, (_, index) => (
          <span
            key={index}
            className={`absolute size-1 -translate-x-1/2 rounded-full ${
              index * 10 === nearest ? "bg-foreground" : "bg-[var(--selector-muted)]"
            }`}
            style={{ left: `calc(${INSET + THUMB / 2}px + (100% - ${INSET * 2 + THUMB}px) * ${index / 10})` }}
          />
        ))}
      </div>
    </div>
  );
}
