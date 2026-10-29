import "solid-js";

declare module "solid-js" {
  namespace JSX {
    interface ExplicitProperties {
      /** Native checkbox mixed state is a DOM property, not an HTML attribute. */
      indeterminate: boolean;
    }
  }
}
