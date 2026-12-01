"use client";

import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from "react";
import styles from "./landing.module.css";

/** True once the element has scrolled into view (and stays true). */
export function useInView<T extends Element>(margin = "0px 0px -12% 0px") {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [margin]);
  return [ref, visible] as const;
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Fades and lifts its content in when scrolled into view. */
export function Reveal({
  children,
  delay = 0,
  as: Tag = "div",
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  as?: ElementType;
  className?: string;
}) {
  const [ref, visible] = useInView<HTMLDivElement>();
  return (
    <Tag ref={ref} data-visible={visible} className={`${styles.reveal} ${className}`} style={{ "--delay": `${delay}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}

/** Counts from zero to `value` once visible. */
export function CountUp({ value, decimals = 0, prefix = "", suffix = "", duration = 1600 }: { value: number; decimals?: number; prefix?: string; suffix?: string; duration?: number }) {
  const [ref, visible] = useInView<HTMLSpanElement>();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!visible) return;
    if (prefersReducedMotion()) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      setShown(value * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [visible, value, duration]);
  const sign = value < 0 && shown < 0 ? "−" : "";
  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {sign}
      {Math.abs(shown).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </span>
  );
}

/** A card whose soft light follows the pointer. */
export function SpotlightCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      className={`${styles.card} ${className}`}
      onPointerMove={(event) => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        ref.current!.style.setProperty("--x", `${event.clientX - box.left}px`);
        ref.current!.style.setProperty("--y", `${event.clientY - box.top}px`);
      }}
    >
      {children}
    </div>
  );
}

/** Types `text` out once visible, then holds it. */
export function Typewriter({ text, speed = 28, className = "" }: { text: string; speed?: number; className?: string }) {
  const [ref, visible] = useInView<HTMLSpanElement>();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!visible) return;
    if (prefersReducedMotion()) {
      setCount(text.length);
      return;
    }
    const timer = setInterval(() => setCount((current) => (current >= text.length ? current : current + 1)), speed);
    return () => clearInterval(timer);
  }, [visible, text, speed]);
  return (
    <span ref={ref} className={className} aria-label={text}>
      <span aria-hidden="true">{text.slice(0, count)}</span>
      <span aria-hidden="true" className={`${styles.blink} ml-0.5 inline-block h-[1em] w-[0.45em] translate-y-[0.15em] bg-[var(--lime)]`} />
    </span>
  );
}

/** Splits a headline into words that rise in one after another. */
export function Words({ text, start = 0, step = 70, className = "" }: { text: string; start?: number; step?: number; className?: string }) {
  return (
    <>
      {text.split(" ").map((word, index) => (
        <span key={`${word}-${index}`} className={`${styles.word} ${className}`} style={{ "--delay": `${start + index * step}ms` } as CSSProperties}>
          {word}
          {" "}
        </span>
      ))}
    </>
  );
}
