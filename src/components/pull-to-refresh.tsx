"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

const THRESHOLD = 64;
const HOLD = 52;
const SLOP = 8;

/** Follow the finger, then ease off so the list never hits a wall. */
function rubber(distance: number) {
  const tracked = distance * 0.85;
  if (tracked <= THRESHOLD) return tracked;
  const extra = tracked - THRESHOLD;
  const limit = 64;
  return THRESHOLD + limit * (1 - 1 / (extra / limit + 1));
}

export function PullToRefresh({
  onRefresh,
  className,
  children,
}: {
  onRefresh: () => Promise<void>;
  className?: string;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const icon = useRef<SVGSVGElement>(null);
  const onRefreshRef = useRef(onRefresh);
  const offset = useRef(0);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    const scrollerEl = scroller.current;
    const sheet = content.current;
    const badgeEl = mark.current;
    const glyphEl = icon.current;
    if (!scrollerEl || !sheet || !badgeEl || !glyphEl) return;
    const el = scrollerEl;
    const node = sheet;
    const badge = badgeEl;
    const glyph = glyphEl;

    let alive = true;
    let tracking = false;
    let dragging = false;
    let refreshing = false;
    let startY = 0;
    let pointerId = -1;

    function paint(next: number) {
      offset.current = next;
      const progress = Math.min(1, next / THRESHOLD);
      node.style.transform = `translate3d(0, ${next}px, 0)`;
      badge.style.opacity = String(progress);
      badge.style.transform = `translate3d(0, ${next / 2 - 12}px, 0)`;
      if (!refreshing) glyph.style.transform = `rotate(${progress * 280}deg)`;
    }

    function clearMotion() {
      node.style.transition = "none";
      badge.style.transition = "none";
    }

    function glide(next: number) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      node.style.transition = reduce ? "none" : "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)";
      badge.style.transition = reduce
        ? "none"
        : "transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms cubic-bezier(0.4, 0, 0.2, 1)";
      paint(next);
    }

    function atTop() {
      return el.scrollTop <= 0;
    }

    function begin(y: number) {
      if (refreshing || !atTop()) return false;
      tracking = true;
      dragging = false;
      startY = y;
      clearMotion();
      return true;
    }

    function move(y: number, prevent: () => void, capture?: () => void) {
      if (!tracking || refreshing) return;
      const dy = y - startY;
      if (!dragging) {
        if (dy < SLOP) {
          if (dy < -SLOP) tracking = false;
          return;
        }
        if (!atTop()) {
          tracking = false;
          return;
        }
        dragging = true;
        clearMotion();
        capture?.();
      }
      if (dy <= 0) {
        paint(0);
        return;
      }
      prevent();
      paint(rubber(dy));
    }

    function end() {
      if (!tracking) return;
      const pulled = dragging;
      tracking = false;
      dragging = false;
      if (!pulled) return;
      if (offset.current >= THRESHOLD) {
        refreshing = true;
        glyph.style.transform = "";
        glyph.classList.add("pull-spin");
        glide(HOLD);
        const started = performance.now();
        void onRefreshRef.current().finally(() => {
          // A cached reload can finish before the rest position paints. Hold
          // long enough to see the icon spin, the way iOS does.
          const wait = Math.max(0, 700 - (performance.now() - started));
          window.setTimeout(() => {
            if (!alive) return;
            refreshing = false;
            glyph.classList.remove("pull-spin");
            glide(0);
          }, wait);
        });
        return;
      }
      glide(0);
    }

    function onTouchStart(event: TouchEvent) {
      const y = event.touches[0]?.clientY;
      if (y == null) return;
      begin(y);
    }

    function onTouchMove(event: TouchEvent) {
      const y = event.touches[0]?.clientY;
      if (y == null) return;
      move(y, () => {
        if (event.cancelable) event.preventDefault();
      });
    }

    function onTouchEnd() {
      if (dragging) {
        el.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            event.stopPropagation();
          },
          { capture: true, once: true },
        );
      }
      end();
    }

    function onPointerDown(event: PointerEvent) {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      if (!begin(event.clientY)) return;
      pointerId = event.pointerId;
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType !== "mouse" || event.pointerId !== pointerId) return;
      move(
        event.clientY,
        () => event.preventDefault(),
        () => el.setPointerCapture(event.pointerId),
      );
    }

    function onPointerUp(event: PointerEvent) {
      if (event.pointerType !== "mouse" || event.pointerId !== pointerId) return;
      pointerId = -1;
      if (dragging) {
        el.addEventListener(
          "click",
          (clickEvent) => {
            clickEvent.preventDefault();
            clickEvent.stopPropagation();
          },
          { capture: true, once: true },
        );
      }
      end();
    }

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);

    return () => {
      alive = false;
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
    };
  }, []);

  return (
    <div ref={scroller} className={`relative overscroll-y-contain ${className ?? ""}`}>
      <div
        ref={mark}
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 z-10 flex w-full justify-center opacity-0"
      >
        <RefreshCw ref={icon} className="size-6 text-foreground" strokeWidth={2.25} />
      </div>
      <div ref={content} className="will-change-transform">
        {children}
      </div>
    </div>
  );
}
