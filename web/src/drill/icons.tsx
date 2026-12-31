// Piece icons, drawn for this project (no third-party artwork). All are centered on 0,0 and
// sized by r, so the same drawing serves the pitch and the toolbar buttons.
import { KINDS, isPerson, kit, shirtText, wallSize, type Kind, type Piece } from "./model";

const SHIRT = "M-.42-.92Q0-.6 .42-.92L.72-.82 1.22-.32 .86.06 .66-.1V.88Q0 1.02-.66.88V-.1L-.86.06-1.22-.32-.72-.82Z";
const ring = (n: number, r: number, off = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + off;
    return [Math.sin(a) * r, -Math.cos(a) * r];
  });
const poly = (p: number[][]) => p.map((q) => q.map((v) => v.toFixed(3)).join(",")).join(" ");

function Shirt({ piece }: { piece: Piece }) {
  const { color, text } = kit(piece), t = shirtText(piece);
  return (
    <>
      <path d={SHIRT} transform="translate(.06 .1)" fill="#000" opacity={0.28} />
      <path d={SHIRT} fill={color} stroke="#0b1a10" strokeWidth={0.1} strokeLinejoin="round" />
      {/* shaded side, sleeve cuffs and collar */}
      <path d="M.3-.84L.72-.82 1.22-.32 .86.06 .66-.1V.88Q.5.95 .3.96Z" fill="#000" opacity={0.13} />
      <path d="M-1.2-.3L-.86.04M1.2-.3L.86.04" stroke={text} strokeWidth={0.1} opacity={0.75} />
      <path d="M-.42-.9Q0-.56 .42-.9" fill="none" stroke={text} strokeWidth={0.11} opacity={0.85} />
      {piece.k === "t" && <path d="M-.3-.72L.02-.28 .3-.72" fill="none" stroke="#ffd21f" strokeWidth={0.07} />}
      <text textAnchor="middle" y={t.length > 2 ? 0.42 : 0.55} fontSize={t.length > 2 ? 0.62 : 0.98} fontWeight={700} fill={text} fontFamily="Barlow Condensed, sans-serif">{t}</text>
    </>
  );
}

function Ball() {
  const R = 0.52, inner = ring(5, R * 0.4), outer = ring(5, R * 0.97);
  return (
    <>
      <ellipse cx={0.06} cy={0.12} rx={R} ry={R} fill="#000" opacity={0.28} />
      <circle r={R} fill="#fff" stroke="#111" strokeWidth={0.07} />
      <polygon points={poly(inner)} fill="#15181a" />
      {inner.map((p, i) => (
        <g key={i}>
          <path d={`M${p[0]} ${p[1]}L${outer[i][0] * 0.74} ${outer[i][1] * 0.74}`} stroke="#15181a" strokeWidth={0.05} />
          <polygon fill="#15181a" points={poly([[outer[i][0] * 0.72, outer[i][1] * 0.72], ring(5, R * 0.97, 0.3)[i], outer[i], ring(5, R * 0.97, -0.3)[i]])} />
        </g>
      ))}
    </>
  );
}

function Cone() {
  return (
    <>
      <ellipse cx={0.05} cy={0.62} rx={0.85} ry={0.26} fill="#000" opacity={0.28} />
      <path d="M-.78.46H.78L.68.66H-.68Z" fill="#d95f00" stroke="#5a2b00" strokeWidth={0.07} strokeLinejoin="round" />
      <path d="M-.13-.8H.13L.52.46H-.52Z" fill="#ff7a00" stroke="#5a2b00" strokeWidth={0.07} strokeLinejoin="round" />
      <path d="M-.25-.36H.25L.35-.04H-.35Z" fill="#fff" />
    </>
  );
}

function MiniGoal() {
  const net = [];
  for (let x = -1.5; x <= 1.5; x += 0.5) net.push(`M${x} -.6L${x * 0.86} .55`);
  for (const y of [-0.3, 0, 0.3]) net.push(`M-1.9 ${y}H1.9`);
  return (
    <>
      <path d="M-2-.6H2L1.72.6H-1.72Z" fill="#ffffff2e" />
      <path d={net.join("")} stroke="#fff" strokeWidth={0.05} opacity={0.75} />
      <path d="M-2-.6L-1.72.6H1.72L2-.6" fill="none" stroke="#dfe5e0" strokeWidth={0.1} />
      <path d="M-2-.6H2" stroke="#fff" strokeWidth={0.24} strokeLinecap="round" />
    </>
  );
}

/** A row of training figures seen from above and a little from the front. */
function Wall({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${(i - (count - 1) / 2) * 0.66} 0)`}>
          <ellipse cx={0.05} cy={0.1} rx={0.32} ry={0.24} fill="#000" opacity={0.28} />
          <rect x={-0.31} y={-0.2} width={0.62} height={0.4} rx={0.18} fill="#f2b705" stroke="#5a4300" strokeWidth={0.06} />
          <circle r={0.15} fill="#ffd75a" stroke="#5a4300" strokeWidth={0.05} />
        </g>
      ))}
    </>
  );
}

export function PieceShape({ piece, r }: { piece: Piece; r: number }) {
  const k = piece.k;
  return (
    <g transform={`scale(${r})`}>
      {isPerson(k) ? <Shirt piece={piece} /> : k === "c" ? <Cone /> : k === "o" ? <MiniGoal /> : k === "w" ? <Wall count={wallSize(piece)} /> : <Ball />}
    </g>
  );
}

export function KindIcon({ kind, team, size = 30 }: { kind: Kind; team?: "a" | "b"; size?: number }) {
  const half = kind === "o" ? 2.2 : kind === "w" ? 1.5 : kind === "b" || kind === "s" ? 0.72 : 1.35;
  return (
    <svg width={size} height={size} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`} aria-hidden="true" className={KINDS[kind].color ? undefined : "on-grass"}>
      <PieceShape piece={{ k: kind, team, pts: [] }} r={1} />
    </svg>
  );
}
