"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export type SelectorOption = {
  label: string;
  value: string;
};

/**
 * Welm segmented control. A capsule track with a sliding thumb.
 * Large is 64px, medium is 48px, and small is 32px with a flush thumb,
 * the same height as Welm's importance selector. The dark thumb sits two
 * steps above the card and wears the quiet rim.
 */
export function Selector({
  label,
  options,
  value,
  onChange,
  size = "large",
  onCard = false,
}: {
  label: string;
  options: SelectorOption[];
  value: string;
  onChange: (value: string) => void;
  size?: "large" | "medium" | "small";
  /** Dark track steps under the card when the control already sits on one. */
  onCard?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const display = preview ?? value;
  const count = Math.max(options.length, 1);
  const index = Math.max(0, options.findIndex((option) => option.value === display));
  const gap = 4;
  const inset = size === "small" ? 0 : 4;
  const heightClass = size === "large" ? "h-16" : size === "small" ? "h-8" : "h-12";
  const textClass =
    size === "large" ? "text-base leading-5" : size === "small" ? "text-sm leading-4" : "text-sm leading-[18px]";

  function valueAt(clientX: number): string | undefined {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || options.length === 0) return undefined;
    const local = clientX - rect.left - inset;
    const inner = rect.width - inset * 2;
    const slot = (inner - gap * (options.length - 1)) / options.length;
    const next = Math.min(options.length - 1, Math.max(0, Math.floor(local / (slot + gap))));
    return options[next]?.value;
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    setHolding(true);
    const next = valueAt(event.clientX);
    if (next) setPreview(next);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const next = valueAt(event.clientX);
    if (next) setPreview(next);
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const next = valueAt(event.clientX);
    setPreview(null);
    setHolding(false);
    if (next) onChange(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const current = Math.max(0, options.findIndex((option) => option.value === value));
    const next = event.key === "ArrowRight" ? Math.min(options.length - 1, current + 1) : Math.max(0, current - 1);
    const option = options[next];
    if (option) onChange(option.value);
  }

  const thumbWidth = `calc((100% - ${inset * 2}px - ${(count - 1) * gap}px) / ${count})`;
  const thumbLeft = `calc(${inset}px + ${index} * (${thumbWidth} + ${gap}px))`;

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={label}
      data-holding={holding ? "" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        setPreview(null);
        setHolding(false);
      }}
      onKeyDown={onKeyDown}
      data-size={size}
      data-on-card={onCard ? "" : undefined}
      className={`welm-selector relative flex touch-pan-y rounded-full ${size === "small" ? "p-0" : "p-1"} ${heightClass}`}
    >
      <div
        aria-hidden
        className={`welm-thumb pointer-events-none absolute rounded-full ${size === "small" ? "top-0 bottom-0" : "top-1 bottom-1"}`}
        style={{ width: thumbWidth, left: thumbLeft }}
      />
      {options.map((option) => {
        const selected = option.value === display;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            tabIndex={option.value === value ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={`relative z-10 flex min-w-0 flex-1 items-center justify-center rounded-full px-2 ${textClass} ${
              selected ? "font-medium text-foreground" : "font-normal text-[var(--selector-muted)]"
            }`}
          >
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
