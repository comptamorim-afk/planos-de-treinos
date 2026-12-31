import { useImperativeHandle, useLayoutEffect, useRef, type PointerEvent, type Ref } from "react";
import { PieceShape } from "./icons";
import { MODES, at, bendPoint, bendThrough, dist, isPerson, trailColor, travels, type Choreography, type FieldMode, type Piece, type Pt } from "./model";

export type FieldView = { place: (v: number) => void };

function Pitch({ mode }: { mode: FieldMode }) {
  const w = mode === "area" ? 0.14 : 0.25;
  const line = { fill: "none", stroke: "#fff", strokeWidth: w, opacity: 0.9 };
  const end = (
    <>
      <rect x={-20.16} y={-16.5} width={40.32} height={16.5} {...line} />
      <rect x={-9.16} y={-5.5} width={18.32} height={5.5} {...line} />
      <circle cy={-11} r={w * 1.2} fill="#fff" />
      <path d="M-7.31-16.5A9.15 9.15 0 0 1 7.31-16.5" {...line} />
      <rect x={-3.66} y={0} width={7.32} height={2} fill="#ffffff22" stroke="#fff" strokeWidth={w * 1.6} />
    </>
  );
  return (
    <g>
      <rect x={-60} y={-130} width={120} height={160} fill="#2f8f52" />
      {Array.from({ length: 8 }, (_, i) => <rect key={i} x={-60} y={-(i * 2 + 1) * 7.5} width={120} height={7.5} fill="#2a824a" />)}
      <rect x={-34} y={-105} width={68} height={105} {...line} />
      <path d="M-34-52.5H34" {...line} />
      <circle cy={-52.5} r={9.15} {...line} />
      <circle cy={-52.5} r={w * 1.2} fill="#fff" />
      {end}
      <g transform="translate(0 -105) scale(1 -1)">{end}</g>
    </g>
  );
}

const pathD = (q: Piece) =>
  q.pts.map((p, i) => (i === 0 ? `M${p.x} ${-p.y}` : p.cx != null && p.cy != null ? `Q${p.cx} ${-p.cy} ${p.x} ${-p.y}` : `L${p.x} ${-p.y}`)).join(" ");

type Props = {
  ref?: Ref<FieldView>;
  motion: Choreography;
  mode: FieldMode;
  step: number;
  selected: number;
  /** Current time of the drill, in seconds. A ref: the animation never re-renders React. */
  time: { current: number };
  onSelect: (i: number) => void;
  onDragStart: () => void;
  onDrag: (i: number, change: Partial<Pt>) => void;
};

export default function Field2D({ ref, motion, mode, step, selected, time, onSelect, onDragStart, onDrag }: Props) {
  const { pieces } = motion; // markers sit where the chase takes them
  const links = useRef<(SVGPathElement | null)[]>([]);
  const svg = useRef<SVGSVGElement>(null);
  const nodes = useRef<(SVGGElement | null)[]>([]);
  const arrows = useRef<(SVGGElement | null)[]>([]);
  const drag = useRef<{ type: "move" | "turn" | "curve"; i: number; moved: boolean } | null>(null);
  const { vb } = MODES[mode];
  const r = Math.max(0.8, vb[2] / (matchMedia("(max-width: 560px)").matches && mode !== "area" ? 38 : 48)); // larger on a phone

  function place(v: number) {
    pieces.forEach((_, i) => {
      const p = motion.pose(i, v);
      nodes.current[i]?.setAttribute("transform", `translate(${p.x} ${-p.y})`);
      arrows.current[i]?.setAttribute("transform", `rotate(${p.a})`);
      const man = motion.marking(i, v), o = man >= 0 ? motion.pose(man, v) : null;
      links.current[i]?.setAttribute("d", o ? `M${p.x} ${-p.y}L${o.x} ${-o.y}` : "");
    });
  }
  useImperativeHandle(ref, () => ({ place }));
  useLayoutEffect(() => place(time.current));

  const sel = pieces[selected];
  const sp = sel && at(sel, step);
  const handle = sp && { x: sp.x + Math.sin((sp.a * Math.PI) / 180) * r * 2.6, y: sp.y + Math.cos((sp.a * Math.PI) / 180) * r * 2.6 };
  const from = sel && step > 0 && sel.pts.length > step ? sel.pts[step - 1] : null;
  const bend = from && sp && dist(from, sp) > r * 3 ? bendPoint(sel, step) : null, bent = sp?.cx != null;

  function point(e: PointerEvent) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: Math.round(p.x * 10) / 10, y: Math.round(-p.y * 10) / 10 };
  }
  function down(e: PointerEvent) {
    // A finger covers more than a mouse pointer: about 22 px around it count, as long as nothing else is closer.
    const m = point(e), finger = e.pointerType === "touch" ? 22 / svg.current!.getScreenCTM()!.a : 0, own = sp ? Math.hypot(m.x - sp.x, m.y - sp.y) : Infinity;
    const near = (p: { x: number; y: number }, d: number) => { const far = Math.hypot(m.x - p.x, m.y - p.y); return far < d || (far < finger * 0.8 && far < own * 0.8); };
    if (bend && near(bend, r * 1.2)) drag.current = { type: "curve", i: selected, moved: false };
    else if (handle && near(handle, r * 1.1)) drag.current = { type: "turn", i: selected, moved: false };
    else {
      let best = Math.max(r * 2, finger), hit = -1;
      pieces.forEach((q, i) => {
        const p = at(q, step), d = Math.hypot(p.x - m.x, p.y - m.y);
        if (d <= best) { best = d; hit = i; }
      });
      drag.current = hit >= 0 ? { type: "move", i: hit, moved: false } : null;
      onSelect(hit);
    }
    if (drag.current) svg.current!.setPointerCapture(e.pointerId);
  }
  function moveTo(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const m = point(e), p = at(pieces[d.i], step);
    if (!d.moved) {
      if (d.type === "move" && Math.hypot(m.x - p.x, m.y - p.y) < Math.max(r * 0.45, e.pointerType === "touch" ? 9 / svg.current!.getScreenCTM()!.a : 0)) return; // a tap is not a drag
      d.moved = true;
      onDragStart();
    }
    if (d.type === "turn") onDrag(d.i, { a: (Math.round((((Math.atan2(m.x - p.x, m.y - p.y) * 180) / Math.PI + 360) % 360) / 5) * 5) % 360 });
    else if (d.type === "curve") onDrag(d.i, bendThrough(pieces[d.i], step, m, r * 0.5));
    else onDrag(d.i, { x: Math.max(vb[0] + 0.5, Math.min(-vb[0] - 0.5, m.x)), y: Math.max(-2, Math.min(-vb[1] - 1, m.y)) });
  }
  const up = () => { drag.current = null; };

  const colors = [...new Set(pieces.filter(travels).map(trailColor))];
  return (
    <svg ref={svg} className={`pitch pitch-${mode}`} viewBox={vb.join(" ")} role="img" aria-label="Campo visto de cima"
      onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={up}>
      <defs>
        {/* one arrowhead per color: context-stroke does not work in Safari */}
        {colors.map((c) => (
          <marker key={c} id={"tip" + c.slice(1)} viewBox="0 0 10 10" refX={8} refY={5} markerWidth={4} markerHeight={4} orient="auto"><path d="M0 0L10 5L0 10z" fill={c} /></marker>
        ))}
      </defs>
      <Pitch mode={mode} />
      {/* who thinks by himself only shows where he is heading now: 22 full trails would hide the pitch */}
      {pieces.map((q, i) => motion.thinks[i] && !motion.roles[i] && step + 1 < q.pts.length && dist(q.pts[step], q.pts[step + 1]) > 1 && (
        <path key={"t" + i} d={pathD({ ...q, pts: [q.pts[step], q.pts[step + 1]] })} fill="none" stroke={trailColor(q)} strokeWidth={r * 0.12} opacity={0.55} markerEnd={`url(#tip${trailColor(q).slice(1)})`} />
      ))}
      {pieces.map((q, i) => travels(q) && (!motion.thinks[i] || motion.roles[i]) && (
        <path key={i} d={pathD(q)} fill="none" stroke={trailColor(q)} strokeWidth={r * 0.18} opacity={0.8}
          strokeDasharray={q.k === "b" ? `${r * 0.6} ${r * 0.45}` : undefined} markerEnd={`url(#tip${trailColor(q).slice(1)})`} />
      ))}
      {pieces.map((q, i) => q.role === "marcar" && (
        <path key={"m" + i} ref={(n) => { links.current[i] = n; }} stroke="#ffd21f" strokeWidth={r * 0.22} strokeDasharray={`${r * 0.12} ${r * 0.4}`} strokeLinecap="round" />
      ))}
      {pieces.map((q, i) => (
        <g key={i} ref={(n) => { nodes.current[i] = n; }}>
          {motion.roles[i] && <circle r={r * 1.5} fill="none" stroke="#ffd21f" strokeWidth={r * 0.1} opacity={0.75} />}
          {i === selected && <circle r={r * 1.65} fill="#ffffff22" stroke="#fff" strokeWidth={r * 0.13} strokeDasharray={`${r * 0.4} ${r * 0.3}`} />}
          {isPerson(q.k) ? (
            <>
              {/* the shirt stays upright so the number is always readable; the chevron shows where the player faces */}
              <g ref={(n) => { arrows.current[i] = n; }}><path d={`M${-r * 0.42} ${-r * 1.28}L0 ${-r * 1.75}L${r * 0.42} ${-r * 1.28}`} fill="none" stroke="#fff" strokeWidth={r * 0.2} strokeLinecap="round" strokeLinejoin="round" /></g>
              <PieceShape piece={q} r={r} />
            </>
          ) : (
            <g ref={(n) => { arrows.current[i] = n; }}><PieceShape piece={q} r={r} /></g>
          )}
        </g>
      ))}
      {sel && sp && handle && (
        <g className="handles">
          {bend && (
            <g transform={`translate(${bend.x} ${-bend.y})`}>
              <circle r={r * 0.72} fill="#ffd21f" stroke="#111" strokeWidth={r * 0.1} />
              <path d={bent ? `M${-r * 0.35} ${r * 0.18}Q0 ${-r * 0.5} ${r * 0.35} ${r * 0.18}` : `M${-r * 0.38} 0H${r * 0.38}`} fill="none" stroke="#111" strokeWidth={r * 0.16} strokeLinecap="round" />
            </g>
          )}
          <circle cx={handle.x} cy={-handle.y} r={r * 0.45} fill="#fff" stroke="#111" strokeWidth={r * 0.1} />
        </g>
      )}
    </svg>
  );
}
