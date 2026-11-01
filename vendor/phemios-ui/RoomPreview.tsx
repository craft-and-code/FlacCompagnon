/** Presentation only: the shared core supplies all measured, target and predicted values. */
export interface RoomPreviewData {
  frequencies_hz: number[];
  measured_db: number[];
  target_db: number[];
  predicted_db: number[];
  excluded_boost_bins: number;
}
export function RoomPreview(props: { data: RoomPreviewData; label: (s: string) => string }) {
  const path = (values: number[]) =>
    values
      .map(
        (v, i) =>
          `${i ? "L" : "M"}${(i * 600) / Math.max(1, values.length - 1)},${120 - Math.max(-24, Math.min(24, v)) * 5}`,
      )
      .join(" ");
  return (
    <figure>
      <svg
        viewBox="0 0 600 240"
        role="img"
        aria-label={props.label("Measured, target and predicted room response")}
      >
        <path d="M0 120H600" stroke="currentColor" opacity="0.3" />
        <path d={path(props.data.measured_db)} stroke="#e99039" fill="none" />
        <path
          d={path(props.data.target_db)}
          stroke="currentColor"
          fill="none"
          stroke-dasharray="4 4"
        />
        <path d={path(props.data.predicted_db)} stroke="#379bd1" fill="none" />
      </svg>
      <figcaption>
        {props.label(
          "Measured (orange), target (dashed), predicted (blue). Log frequency; ±24 dB. Deep nulls excluded from boost:",
        )}{" "}
        {props.data.excluded_boost_bins}
        {" · "}
        {props.data.frequencies_hz[0]?.toFixed(0)}–
        {props.data.frequencies_hz[props.data.frequencies_hz.length - 1]?.toFixed(0)} Hz
      </figcaption>
    </figure>
  );
}
