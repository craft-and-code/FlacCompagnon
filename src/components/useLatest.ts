import type { Accessor } from "solid-js";
/** Native subscriptions read current callbacks without rebinding asynchronous listeners. */
export function useLatest<T>(read: Accessor<T>) {
  return {
    get current(): T {
      return read();
    },
  };
}
