import React, { useState } from 'react';
import type { TelemetryHistoryPoint } from '../types/telemetry';

interface ChartProps {
  title: string;
  unit: string;
  color: string;
  points: Array<{ label: string; value: number }>;
  fixedMin?: number;
  fixedMax?: number;
}

const InteractiveLineChart: React.FC<ChartProps> = ({
  title,
  unit,
  color,
  points,
  fixedMin,
  fixedMax,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length < 2) {
    return (
      <div className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5 flex flex-col justify-between min-h-[240px]">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-100">
            {title} <span className="text-xs font-normal text-slate-400">({unit})</span>
          </h3>
        </div>
        <div className="flex-1 flex items-center justify-center rounded-lg bg-[#070B14] border border-slate-800/60 p-6 text-center">
          <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
            Collecting session telemetry in memory. At least 2 live readings are required to plot this curve.
          </p>
        </div>
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const values = points.map((p) => p.value);
  const rawMin = fixedMin !== undefined ? fixedMin : Math.min(...values);
  const rawMax = fixedMax !== undefined ? fixedMax : Math.max(...values);
  const span = rawMax - rawMin || 1;
  const minVal = fixedMin !== undefined ? fixedMin : Math.max(0, rawMin - span * 0.12);
  const maxVal = fixedMax !== undefined ? fixedMax : rawMax + span * 0.12;
  const safeSpan = maxVal - minVal || 1;

  const coords = points.map((p, idx) => {
    const x = padL + (idx / (points.length - 1)) * innerW;
    const y = padT + innerH - ((p.value - minVal) / safeSpan) * innerH;
    return { x, y, ...p };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${coords[0].x.toFixed(1)},${padT + innerH} L ${coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${padT + innerH} Z`;

  const yTicks = [0, 0.5, 1].map((t) => ({
    y: padT + innerH - t * innerH,
    label: (minVal + t * safeSpan).toFixed(1),
  }));

  const activePoint = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-slate-100">
          {title} <span className="text-xs font-normal text-slate-400">({unit})</span>
        </h3>
        <div className="font-mono-tabular text-xs text-slate-300">
          {activePoint.label} · <span style={{ color }}>{activePoint.value.toFixed(2)} {unit}</span>
        </div>
      </div>

      <div className="rounded-lg bg-[#070B14] border border-slate-800/60 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto cursor-crosshair select-none"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const clamped = Math.max(padL, Math.min(width - padR, relX));
            const idx = Math.round(((clamped - padL) / innerW) * (coords.length - 1));
            setHoverIdx(idx);
          }}
        >
          {yTicks.map((tk, i) => (
            <g key={i}>
              <line x1={padL} y1={tk.y} x2={width - padR} y2={tk.y} stroke="rgba(148,163,184,0.12)" />
              <text x={padL - 8} y={tk.y + 4} textAnchor="end" fill="#64748B" fontSize="10" fontFamily="JetBrains Mono, monospace">
                {tk.label}
              </text>
            </g>
          ))}

          <path d={areaPath} fill={color} fillOpacity="0.1" />
          <polyline fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" points={polyline} />

          {hoverIdx !== null && coords[hoverIdx] && (
            <line
              x1={coords[hoverIdx].x}
              y1={padT}
              x2={coords[hoverIdx].x}
              y2={padT + innerH}
              stroke="rgba(241,245,249,0.25)"
              strokeDasharray="3 3"
            />
          )}

          <circle cx={activePoint.x} cy={activePoint.y} r="4" fill={color} stroke="#070B14" strokeWidth="1.5" />

          <text x={padL} y={height - 6} fill="#64748B" fontSize="10" fontFamily="JetBrains Mono, monospace">
            {coords[0].label}
          </text>
          <text x={width - padR} y={height - 6} textAnchor="end" fill="#64748B" fontSize="10" fontFamily="JetBrains Mono, monospace">
            {coords[coords.length - 1].label}
          </text>
        </svg>
      </div>
    </div>
  );
};

export const TelemetryCharts: React.FC<{ history: TelemetryHistoryPoint[] }> = ({ history }) => {
  const extract = (picker: (h: TelemetryHistoryPoint) => number | null) =>
    history
      .map((h) => {
        const val = picker(h);
        return val !== null ? { label: h.label, value: val } : null;
      })
      .filter((x): x is { label: string; value: number } => x !== null);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <InteractiveLineChart
        title="Battery Percentage Over Time"
        unit="%"
        color="#22C55E"
        points={extract((h) => h.batteryPercentage)}
        fixedMin={0}
        fixedMax={100}
      />
      <InteractiveLineChart
        title="Solar Voltage Over Time"
        unit="V"
        color="#FACC15"
        points={extract((h) => h.solarVoltageV)}
      />
      <InteractiveLineChart
        title="Solar Current Over Time"
        unit="A"
        color="#F59E0B"
        points={extract((h) => h.solarCurrentA)}
      />
      <InteractiveLineChart
        title="Solar Power Generation Over Time"
        unit="W"
        color="#EAB308"
        points={extract((h) => h.solarPowerW)}
      />
      <div className="lg:col-span-2">
        <InteractiveLineChart
          title="EV Charging Power Over Time"
          unit="W"
          color="#06B6D4"
          points={extract((h) => h.evPowerW)}
        />
      </div>
    </div>
  );
};
