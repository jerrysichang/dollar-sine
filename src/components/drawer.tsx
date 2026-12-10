"use client";

import { Children, createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const DrawerCloseContext = createContext<() => void>(() => {});

/** Closes the surrounding drawer with its dismiss animation. */
export function useDrawerClose() {
  return useContext(DrawerCloseContext);
}

const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 1200;
const UPWARD = [
  [-180, -32],
  [-90, -24],
  [-36, -14],
  [0, 0],
] as const;

/** Upward travel shrinks, then stops. The sheet never stays there. */
function upwardShift(dy: number) {
  if (dy >= 0) return 0;
  if (dy <= UPWARD[0][0]) return UPWARD[0][1];
  for (let index = 0; index < UPWARD.length - 1; index += 1) {
    const [x0, y0] = UPWARD[index];
    const [x1, y1] = UPWARD[index + 1];
    if (dy >= x0 && dy <= x1) {
      const t = (dy - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return 0;
}

function scrollable(target: EventTarget | null, panel: HTMLElement) {
  let node = target instanceof Element ? target : null;
  while (node && node !== panel) {
    if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * Welm's phone sheet. It slides up over a dimmed page, follows a drag, and
 * dismisses on a pull or a flick. Pulling up rubber-bands and settles back.
 */
export function Drawer({
  label,
  onClose,
  dismissRef,
  children,
}: {
  label: string;
  onClose: () => void;
  /** Set when a save finishes and the sheet should play its close animation. */
  dismissRef?: RefObject<(() => void) | null>;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<() => void>(() => {});
  const onCloseRef = useRef(onClose);
  const dismissRefProp = useRef(dismissRef);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissRefProp.current = dismissRef;
  });

  useEffect(() => {
    const panelNode = panelRef.current;
    const overlayNode = overlayRef.current;
    if (!panelNode || !overlayNode) return;
    const panel: HTMLDivElement = panelNode;
    const overlay: HTMLDivElement = overlayNode;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let alive = true;
    let closed = false;
    let tracking = false;
    let dragging = false;
    let suppressClick = false;
    let failed = false;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let origin: EventTarget | null = null;
    let springFrame = 0;

    function paint(dy: number) {
      const down = Math.max(0, dy);
      const up = upwardShift(Math.min(0, dy));
      panel.style.transform = `translate3d(0, ${down}px, 0)`;
      panel.style.setProperty("--drawer-up", `${up}px`);
    }

    let finished = false;
    function finish() {
      if (!alive || finished) return;
      finished = true;
      onCloseRef.current();
    }

    function clearDrag() {
      panel.classList.remove("is-dragging");
      panel.style.transform = "";
      panel.style.removeProperty("--drawer-up");
    }

    function playClose() {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(springFrame);
      clearDrag();
      panel.classList.remove("is-open");
      panel.classList.add("is-closing");
      overlay.classList.remove("is-open");
      overlay.classList.add("is-closing");
      if (reduce) finish();
      else window.setTimeout(finish, 300);
    }

    function dismissFrom(dy: number, speed: number) {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(springFrame);
      const pulled = Math.max(0, dy);
      const remaining = Math.max(window.innerHeight - pulled, 0);
      const matched = speed > 0 ? ((1.2 * remaining) / speed) * 1000 : 420;
      const duration = reduce ? 0 : Math.min(420, Math.max(200, matched));
      panel.classList.add("is-dragging");
      panel.style.removeProperty("--drawer-up");
      const slide = panel.animate(
        [{ transform: `translate3d(0, ${pulled}px, 0)` }, { transform: "translate3d(0, 100%, 0)" }],
        { duration, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
      );
      overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration,
        easing: "cubic-bezier(0.4, 0, 1, 1)",
        fill: "forwards",
      });
      slide.onfinish = finish;
    }

    function springBack(dy: number, speed: number) {
      let y = dy;
      let v = speed;
      let previous = performance.now();
      if (reduce) {
        clearDrag();
        return;
      }
      const step = (now: number) => {
        if (closed) return;
        const dt = Math.min(0.032, (now - previous) / 1000);
        previous = now;
        const accel = -170 * y - 16 * v;
        v += accel * dt;
        y += v * dt;
        if (Math.abs(y) < 0.5 && Math.abs(v) < 12) {
          clearDrag();
          return;
        }
        paint(y);
        springFrame = requestAnimationFrame(step);
      };
      springFrame = requestAnimationFrame(step);
    }

    function release(dy: number, speed: number) {
      const pulled = Math.max(0, dy);
      const flicked = speed > DISMISS_VELOCITY && pulled > 12;
      if (pulled >= DISMISS_DISTANCE || flicked) {
        dismissFrom(dy, speed);
        return;
      }
      springBack(dy, speed);
    }

    function onPointerDown(event: PointerEvent) {
      if (closed || event.button !== 0) return;
      tracking = true;
      dragging = false;
      failed = false;
      origin = event.target;
      startX = event.clientX;
      startY = event.clientY;
      lastY = event.clientY;
      lastT = performance.now();
      velocity = 0;
      cancelAnimationFrame(springFrame);
    }

    function onPointerMove(event: PointerEvent) {
      if (!tracking || closed || failed) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      const now = performance.now();
      const dt = now - lastT;
      if (dt > 0) velocity = ((event.clientY - lastY) / dt) * 1000;
      lastY = event.clientY;
      lastT = now;
      if (!dragging) {
        if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy)) {
          failed = true;
          return;
        }
        if (Math.abs(dy) < 12) return;
        const scroller = scrollable(origin, panel);
        if (scroller && dy > 0 && scroller.scrollTop > 0) {
          failed = true;
          return;
        }
        if (scroller && dy < 0 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1) {
          failed = true;
          return;
        }
        dragging = true;
        suppressClick = true;
        panel.classList.add("is-dragging");
        try {
          panel.setPointerCapture(event.pointerId);
        } catch {
          /* The pointer can already be gone. */
        }
      }
      paint(dy);
    }

    function onPointerUp(event: PointerEvent) {
      if (!tracking) return;
      tracking = false;
      const dy = event.clientY - startY;
      const wasDragging = dragging;
      dragging = false;
      if (!wasDragging || failed || closed) return;
      release(dy, velocity);
    }

    function onTouchMove(event: TouchEvent) {
      if (dragging && event.cancelable) event.preventDefault();
    }

    function onClick(event: MouseEvent) {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") playClose();
    }

    closeRef.current = playClose;
    const external = dismissRefProp.current;
    if (external) external.current = playClose;

    const openFrame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (closed) return;
        panel.classList.add("is-open");
        overlay.classList.add("is-open");
      });
    });

    panel.addEventListener("pointerdown", onPointerDown);
    panel.addEventListener("pointermove", onPointerMove);
    panel.addEventListener("pointerup", onPointerUp);
    panel.addEventListener("pointercancel", onPointerUp);
    panel.addEventListener("touchmove", onTouchMove, { passive: false });
    panel.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey);

    return () => {
      alive = false;
      closed = true;
      document.body.style.overflow = previousOverflow;
      if (dismissRefProp.current) dismissRefProp.current.current = null;
      cancelAnimationFrame(openFrame);
      cancelAnimationFrame(springFrame);
      panel.removeEventListener("pointerdown", onPointerDown);
      panel.removeEventListener("pointermove", onPointerMove);
      panel.removeEventListener("pointerup", onPointerUp);
      panel.removeEventListener("pointercancel", onPointerUp);
      panel.removeEventListener("touchmove", onTouchMove);
      panel.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const requestClose = () => closeRef.current();
  const items = Children.toArray(children);
  const pinned = items.length > 1 ? items[items.length - 1] : null;
  const body = pinned ? items.slice(0, -1) : items;

  return createPortal(
    <DrawerCloseContext.Provider value={requestClose}>
      <div className="fixed inset-0 z-[70]">
        <div
          ref={overlayRef}
          className="welm-drawer-overlay absolute inset-0 bg-[var(--overlay)]"
          onClick={requestClose}
        />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className="welm-drawer"
        >
          <div className="welm-drawer-fill" aria-hidden />
          <div className="welm-drawer-edge" aria-hidden />
          <div className="welm-drawer-grab" aria-hidden />
          <div className="welm-drawer-shift">{body}</div>
          {pinned ? <div className="welm-drawer-foot">{pinned}</div> : null}
        </div>
      </div>
    </DrawerCloseContext.Provider>,
    document.body,
  );
}
