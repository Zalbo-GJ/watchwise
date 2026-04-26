import { useEffect, useRef, useState } from "react";

// Adds a one-time "is-visible" state when the element scrolls into view.
// Falls back to visible immediately where IntersectionObserver is missing (tests, old browsers).
export function useReveal(options = { rootMargin: "0px 0px -10% 0px" }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(
    typeof window === "undefined" || !("IntersectionObserver" in window)
  );

  useEffect(() => {
    if (visible || !ref.current) return undefined;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        io.disconnect();
      }
    }, options);
    io.observe(ref.current);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return [ref, visible];
}

export function Reveal({ as: Tag = "div", className = "", children, ...rest }) {
  const [ref, visible] = useReveal();
  return (
    <Tag ref={ref} className={`reveal${visible ? " is-visible" : ""} ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}
