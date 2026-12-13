import { Coordinates, Line, Mafs, Point, Text } from "mafs";
import { useEffect, useState } from "react";
import { ArtifactLayout, MetricCard } from "../components/ArtifactLayout";
import { MathTex } from "../components/MathTex";

const LINE_BLUE = "#185FA5";
const POINT_RUST = "#993C1D";
const PERP_GREEN = "#0F6E56";
const SEGMENT_GRAY = "#9c9c9c";

const DEFAULT_V: [number, number] = [1, 1];
const DEFAULT_D: [number, number] = [1, 1];
const DEFAULT_P: [number, number] = [3, 0];
const DEFAULT_T = 1.8;

interface CoordInputProps {
  axis: "x" | "y";
  value: number;
  onChange: (next: number) => void;
}

function CoordInput({ axis, value, onChange }: CoordInputProps) {
  const [raw, setRaw] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setRaw(String(value));
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextRaw = e.target.value;
    setRaw(nextRaw);
    if (
      nextRaw.trim() === "" ||
      nextRaw === "-" ||
      nextRaw === "." ||
      nextRaw === "-."
    ) {
      return;
    }
    const parsed = Number(nextRaw);
    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    const parsed = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(parsed)) {
      setRaw(String(value));
    } else {
      setRaw(String(parsed));
    }
  };

  return (
    <label className="flex items-center gap-1.5 text-xs text-[#9c9c9c]">
      <span>{axis}</span>
      <input
        type="number"
        step="0.5"
        value={raw}
        onFocus={() => setFocused(true)}
        onBlur={handleBlur}
        onChange={handleChange}
        className="w-full rounded-md bg-[#1f1f1f] px-2 py-1 font-mono text-sm text-[#efefef] outline-none focus:border-[#185FA5]"
      />
    </label>
  );
}

interface Vec2InputProps {
  label: React.ReactNode;
  value: [number, number];
  onChange: (next: [number, number]) => void;
  accentColor?: string;
}

function Vec2Input({ label, value, onChange, accentColor }: Vec2InputProps) {
  return (
    <div className="rounded-lg px-3 py-2">
      <div className="mb-1.5 flex items-center gap-2 text-xs text-[#9c9c9c]">
        {accentColor && (
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
        )}
        <span>{label}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <CoordInput
          axis="x"
          value={value[0]}
          onChange={(x) => onChange([x, value[1]])}
        />
        <CoordInput
          axis="y"
          value={value[1]}
          onChange={(y) => onChange([value[0], y])}
        />
      </div>
    </div>
  );
}

export function PointToLineDistance() {
  const [v, setV] = useState<[number, number]>(DEFAULT_V);
  const [d, setD] = useState<[number, number]>(DEFAULT_D);
  const [p, setP] = useState<[number, number]>(DEFAULT_P);
  const [t, setT] = useState(DEFAULT_T);
  const [canvasHeight, setCanvasHeight] = useState(() =>
    typeof window !== "undefined"
      ? Math.max(460, Math.round(window.innerHeight * 0.58))
      : 560,
  );

  useEffect(() => {
    const onResize = () =>
      setCanvasHeight(Math.max(460, Math.round(window.innerHeight * 0.58)));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const dLenSq = d[0] * d[0] + d[1] * d[1];
  const hasDirection = dLenSq > 1e-9;

  const optimalT = hasDirection
    ? ((p[0] - v[0]) * d[0] + (p[1] - v[1]) * d[1]) / dLenSq
    : null;

  const tMin =
    optimalT !== null ? Math.min(-0.7, Math.floor(optimalT - 1.5)) : -0.7;
  const tMax =
    optimalT !== null ? Math.max(2.5, Math.ceil(optimalT + 1.5)) : 2.5;
  const clampedT = Math.min(tMax, Math.max(tMin, t));

  const r: [number, number] = [v[0] + clampedT * d[0], v[1] + clampedT * d[1]];
  const b: [number, number] = [r[0] - p[0], r[1] - p[1]];
  const dist = Math.hypot(b[0], b[1]);
  const dot = b[0] * d[0] + b[1] * d[1];
  const perp = hasDirection && Math.abs(dot) < 0.05;

  const lineTex = `\\mathbf{r}(t) = (${v[0]},\\, ${v[1]}) + t(${d[0]},\\, ${d[1]})`;

  const handleReset = () => {
    setV(DEFAULT_V);
    setD(DEFAULT_D);
    setP(DEFAULT_P);
    setT(DEFAULT_T);
  };

  return (
    <ArtifactLayout
      title="Point-to-Line Distance Explorer"
      description="Define the line equation r(t) = v + t·d and fixed point P, then drag t to see distance minimized when b(t) ⊥ d."
    >
      {/* Line equation & point inputs */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-3.5 py-2 text-sm">
          <MathTex tex={lineTex} className="text-[#efefef]" />
          <button
            type="button"
            onClick={handleReset}
            className="cursor-pointer rounded-md border border-white/15 bg-[#1f1f1f] px-2.5 py-1 text-xs text-[#9c9c9c] transition hover:text-[#efefef]"
          >
            Reset
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Vec2Input
            label={
              <>
                Line point <MathTex tex="\mathbf{v}" />
              </>
            }
            value={v}
            onChange={setV}
            accentColor={LINE_BLUE}
          />
          <Vec2Input
            label={
              <>
                Direction <MathTex tex="\mathbf{d}" />
              </>
            }
            value={d}
            onChange={setD}
            accentColor={LINE_BLUE}
          />
          <Vec2Input
            label={
              <>
                Fixed point <MathTex tex="P" />
              </>
            }
            value={p}
            onChange={setP}
            accentColor={POINT_RUST}
          />
        </div>

        {!hasDirection && (
          <p className="text-xs text-amber-400">
            Direction vector d = (0, 0) cannot define a line. Enter a non-zero
            direction.
          </p>
        )}
      </div>

      {/* Mafs canvas matching the dark palette */}
      <div className="w-full overflow-hidden rounded-xl">
        <Mafs height={canvasHeight} viewBox={{ x: [-1, 7.5], y: [-1, 4.5] }}>
          <Coordinates.Cartesian />

          {hasDirection && (
            <Line.ThroughPoints
              point1={v}
              point2={[v[0] + d[0], v[1] + d[1]]}
              color={LINE_BLUE}
            />
          )}

          <Line.Segment
            point1={p}
            point2={r}
            style="dashed"
            color={perp ? PERP_GREEN : SEGMENT_GRAY}
          />

          <Point x={p[0]} y={p[1]} color={POINT_RUST} />
          <Text x={p[0]} y={p[1]} attach="s" attachDistance={18}>
            P
          </Text>

          <Point x={r[0]} y={r[1]} color={LINE_BLUE} />
          <Text x={r[0]} y={r[1]} attach="ne" attachDistance={14}>
            r(t)
          </Text>
        </Mafs>
      </div>

      {/* Slider + Snap */}
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor="t-slider"
          className="text-sm font-medium text-[#9c9c9c]"
        >
          <MathTex tex="t" />
        </label>
        <input
          id="t-slider"
          type="range"
          min={tMin}
          max={tMax}
          step={0.01}
          value={clampedT}
          onChange={(e) => setT(parseFloat(e.target.value))}
          className="h-1 flex-1 cursor-pointer appearance-none rounded bg-white/10 accent-[#efefef]"
        />
        <button
          type="button"
          disabled={optimalT === null}
          onClick={() => optimalT !== null && setT(optimalT)}
          className="cursor-pointer rounded-lg border border-white/20 bg-[#1f1f1f] px-3 py-1.5 text-sm text-[#efefef] transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Snap to shortest
        </button>
      </div>

      {/* Readout cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <MetricCard label={<MathTex tex="t" />} value={clampedT.toFixed(2)} />
        <MetricCard
          label={
            <>
              Distance <MathTex tex="|\mathbf{b}(t)|" />
            </>
          }
          value={dist.toFixed(3)}
        />
        <MetricCard
          label={
            <>
              Dot product <MathTex tex="\mathbf{b}(t) \cdot \mathbf{d}" />
            </>
          }
          value={
            <>
              {dot.toFixed(3)}
              {perp && (
                <span className="ml-2 font-sans text-xs font-medium text-[#2bc6a5]">
                  (perpendicular)
                </span>
              )}
            </>
          }
          highlight={perp}
        />
      </div>
    </ArtifactLayout>
  );
}
