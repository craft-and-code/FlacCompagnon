import { createEffect, createSignal, on, onCleanup } from "solid-js";
// Self-scrolling text for the cover info line.
//
// The bandeau under the cover has less room for text now that the delete/
// extract buttons sit next to the role picker — rather than an ellipsis that
// permanently hides whatever doesn't fit, this scrolls the full line past
// when it overflows, and always exposes it in one shot via the native
// `title` tooltip on hover.
import "./MarqueeText.css";
export interface MarqueeTextProps {
  text: string;
  class?: string;
}
export function MarqueeText(props: MarqueeTextProps) {
  const containerRef = { current: null } as {
    current: HTMLDivElement | null;
  };
  const itemRef = { current: null } as {
    current: HTMLSpanElement | null;
  };
  const [overflowing, setOverflowing] = createSignal(false);
  createEffect(
    on(
      () => [props.text],
      () => {
        const container = containerRef.current;
        const item = itemRef.current;
        if (!container || !item) return;
        // A ResizeObserver rather than a one-off measurement: the panel itself
        // can resize (window resize), and text that fit before might not anymore.
        const measure = () => setOverflowing(item.scrollWidth > container.clientWidth);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(container);
        onCleanup(() => ro.disconnect());
      },
    ),
  );
  return (
    <div
      class={props.class ? `tag-marquee ${props.class}` : "tag-marquee"}
      ref={(element) => {
        containerRef.current = element;
      }}
      title={props.text}
    >
      <div class={overflowing() ? "tag-marquee-track" : "tag-marquee-track tag-marquee-static"}>
        <span
          class="tag-marquee-item"
          ref={(element) => {
            itemRef.current = element;
          }}
        >
          {props.text}
        </span>
        {/* An identical second copy is what makes the loop seamless: the
            track animates by exactly one item's width, so the moment it
            "resets" the two copies are pixel-for-pixel aligned. */}
        {overflowing() && (
          <span class="tag-marquee-item" aria-hidden="true">
            {props.text}
          </span>
        )}
      </div>
    </div>
  );
}
