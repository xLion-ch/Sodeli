import { encode } from "uqr";

/**
 * A QR code as an SVG, drawn from uqr's modules. Always dark on white, whatever the colour scheme, since that's what
 * cameras read best.
 */
export function QrCode({ value, size = 180, label }: { value: string; size?: number; label: string }) {
  const { size: modules, data } = encode(value, { ecc: "M", border: 2 });
  let path = "";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x} ${y}h1v1h-1z`;
    }),
  );

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${modules} ${modules}`}
      shapeRendering="crispEdges"
      style={{ background: "#fff", borderRadius: 8 }}
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
