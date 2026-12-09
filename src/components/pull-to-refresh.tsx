"use client";

import { useRef, useState, type ReactNode, type TouchEvent } from "react";

const THRESHOLD = 56;
const MAX_PULL = 88;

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
  const startY = useRef(0);
  const armed = useRef(false);
  const offsetRef = useRef(0);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  function setPull(next: number) {
    offsetRef.current = next;
    setOffset(next);
  }

  function onTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (refreshing) return;
    if ((scroller.current?.scrollTop ?? 0) > 0) return;
    armed.current = true;
    startY.current = event.touches[0]?.clientY ?? 0;
  }

  function onTouchMove(event: TouchEvent<HTMLDivElement>) {
    if (!armed.current || refreshing) return;
    if ((scroller.current?.scrollTop ?? 0) > 0) {
      armed.current = false;
      setDragging(false);
      setPull(0);
      return;
    }
    const dy = (event.touches[0]?.clientY ?? startY.current) - startY.current;
    if (dy <= 0) {
      setDragging(false);
      setPull(0);
      return;
    }
    setDragging(true);
    setPull(Math.min(MAX_PULL, dy * 0.45));
  }

  async function onTouchEnd() {
    if (!armed.current) return;
    armed.current = false;
    setDragging(false);
    const pulled = offsetRef.current;
    if (pulled < THRESHOLD) {
      setPull(0);
      return;
    }
    setRefreshing(true);
    setPull(40);
    try {
      await onRefresh();
    } catch {
      // The page keeps the copy it already has.
    } finally {
      setRefreshing(false);
      setPull(0);
    }
  }

  return (
    <div
      ref={scroller}
      className={`overscroll-y-contain ${className ?? ""}`}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={() => void onTouchEnd()}
      onTouchCancel={() => {
        armed.current = false;
        setDragging(false);
        setPull(0);
      }}
    >
      <div
        style={{
          transform: offset > 0 ? `translateY(${offset}px)` : undefined,
          transition: dragging ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none flex items-end justify-center"
          style={{ height: 0, marginTop: offset > 0 ? -28 : 0 }}
        >
          <span
            className={`mb-1 size-5 rounded-full border-2 border-[var(--divider)] border-t-foreground ${
              refreshing ? "animate-spin" : ""
            }`}
            style={{ opacity: Math.min(1, offset / THRESHOLD) }}
          />
        </div>
        {children}
      </div>
    </div>
  );
}
