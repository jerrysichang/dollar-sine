"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const INSET = 4;
const STOPS = [0, 20, 25, 33, 40, 50, 60, 66, 75, 80, 100];
const DOTS = [25, 50, 75];

function nearestStop(value: number): number {
  const clamped = Math.max(0, Math.min(100, value));
  return STOPS.reduce((best, stop) => (Math.abs(stop - clamped) < Math.abs(best - clamped) ? stop : best));
}

function stepStop(value: number, direction: 1 | -1): number {
  if (direction > 0) return STOPS.find((stop) => stop > value) ?? 100;
  return [...STOPS].reverse().find((stop) => stop < value) ?? 0;
}

/**
 * Split slider drawn with the selector's track. The fill is the active thumb,
 * growing from the left instead of a circle sliding along the bar.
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
  const lastStop = useRef(shown);
  useEffect(() => {
    lastStop.current = shown;
  }, [shown]);

  function percentAt(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return nearestStop(shown);
    const travel = rect.width - INSET * 2;
    if (travel <= 0) return nearestStop(shown);
    const along = clientX - rect.left - INSET;
    return nearestStop((along / travel) * 100);
  }

  function choose(next: number) {
    if (next !== lastStop.current) {
      lastStop.current = next;
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(12);
      }
    }
    onChange(next);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    setHolding(true);
    choose(percentAt(event.clientX));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    choose(percentAt(event.clientX));
  }

  function onPointerUp() {
    setHolding(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      choose(stepStop(shown, 1));
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      choose(stepStop(shown, -1));
    } else if (event.key === "Home") {
      event.preventDefault();
      choose(0);
    } else if (event.key === "End") {
      event.preventDefault();
      choose(100);
    }
  }

  const fill = `calc((100% - ${INSET * 2}px) * ${shown / 100})`;

  return (
    <div className="mt-5">
      <div className="relative mb-2 h-1.5" aria-hidden>
        {DOTS.map((dot) => {
          const active = shown === dot;
          return (
            <span
              key={dot}
              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                active ? "size-1 bg-foreground" : "size-[3px] bg-foreground/35"
              }`}
              style={{ left: `calc(${INSET}px + (100% - ${INSET * 2}px) * ${dot / 100})` }}
            />
          );
        })}
      </div>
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
        {shown > 0 ? (
          <div aria-hidden className="welm-thumb pointer-events-none absolute rounded-full" style={{ width: fill }} />
        ) : null}
      </div>
    </div>
  );
}
