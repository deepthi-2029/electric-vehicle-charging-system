import React from 'react';
import { BatteryCharging, Sun, Zap } from 'lucide-react';
import type { TelemetryReading } from '../types/telemetry';

function MetricCell({
  label,
  value,
  unit,
  decimals = 2,
}: {
  label: string;
  value: number | null | undefined;
  unit: string;
  decimals?: number;
}) {
  return (
    <div className="rounded-lg bg-[#090F1D] border border-slate-800/70 px-3.5 py-2.5">
      <div className="text-xs text-slate-400 mb-1">{label}</div>
      {value !== null && value !== undefined ? (
        <div className="font-mono-tabular text-xl font-bold text-slate-100 leading-tight">
          {value.toFixed(decimals)}
          <span className="text-xs font-medium text-slate-400 ml-1">{unit}</span>
        </div>
      ) : (
        <div className="text-xs font-medium text-slate-500">Not Provided by Hardware</div>
      )}
    </div>
  );
}

function TextMetricCell({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="rounded-lg bg-[#090F1D] border border-slate-800/70 px-3.5 py-2.5">
      <div className="text-xs text-slate-400 mb-1">{label}</div>
      {value && value.trim() ? (
        <div className="text-sm font-semibold text-slate-100 truncate" title={value}>
          {value}
        </div>
      ) : (
        <div className="text-xs font-medium text-slate-500">Not Provided by Hardware</div>
      )}
    </div>
  );
}

function formatEnergy(wh: number | null | undefined): { val: number | null; unit: string; decimals: number } {
  if (wh === null || wh === undefined) return { val: null, unit: 'Wh', decimals: 1 };
  if (wh >= 1000) return { val: wh / 1000, unit: 'kWh', decimals: 2 };
  return { val: wh, unit: 'Wh', decimals: 1 };
}

function formatEta(minutes: number | null | undefined): string | null {
  if (minutes === null || minutes === undefined) return null;
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }
  return `${Math.round(minutes)} min`;
}

export const SolarPanelCard: React.FC<{ reading: TelemetryReading | null }> = ({ reading }) => {
  const isSolarActive = Boolean(
    reading &&
      ((reading.solarPowerW !== null && reading.solarPowerW > 1.5) ||
        (reading.solarCurrentA !== null && reading.solarCurrentA > 0.1) ||
        (reading.solarStatus && /charg|activ|generat|mppt|on/i.test(reading.solarStatus))),
  );

  const statusText = reading?.solarStatus || (isSolarActive ? 'Generating' : 'Not Provided');
  const energy = formatEnergy(reading?.solarEnergyWh);

  return (
    <section className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5 transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-700/80 flex flex-col">
      <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-100 truncate">Solar Panel Monitoring</h2>
            <p className="text-xs text-slate-400 truncate">Photovoltaic Array Telemetry</p>
          </div>
        </div>
        <span className={`text-xs font-semibold whitespace-nowrap shrink-0 ${isSolarActive ? 'text-amber-300' : 'text-slate-400'}`}>
          {statusText}
        </span>
      </div>

      <div className="rounded-lg bg-[#070B14] border border-slate-800/70 px-4 py-3 mb-4 flex items-center justify-center min-h-[126px]">
        <svg width="100%" height="106" viewBox="0 0 320 106" fill="none" role="img" aria-label="Solar panel energy flow diagram">
          <g className={isSolarActive ? 'animate-sun-pulse' : ''}>
            <circle cx="44" cy="34" r="14" fill="#F59E0B" fillOpacity="0.9" />
            <circle
              cx="44"
              cy="34"
              r="22"
              stroke="#FACC15"
              strokeOpacity={isSolarActive ? 0.55 : 0.16}
              strokeWidth="2"
              strokeDasharray="4 4"
            />
          </g>
          <path
            d="M66 44 L108 55"
            stroke="#FACC15"
            strokeOpacity={isSolarActive ? 0.78 : 0.18}
            strokeWidth="2"
            className={isSolarActive ? 'animate-energy-flow' : ''}
          />
          <g transform="translate(108, 22)">
            <polygon
              points="14,6 96,6 108,58 2,58"
              fill="#0F2942"
              stroke={isSolarActive ? '#FACC15' : '#334155'}
              strokeWidth="2"
            />
            <line x1="36" y1="6" x2="29" y2="58" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
            <line x1="58" y1="6" x2="55" y2="58" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
            <line x1="78" y1="6" x2="82" y2="58" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
            <line x1="10" y1="24" x2="100" y2="24" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
            <line x1="6" y1="41" x2="104" y2="41" stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.5" />
            <rect x="47" y="58" width="14" height="14" fill="#334155" />
            <rect x="34" y="72" width="40" height="5" rx="2" fill="#475569" />
          </g>
          <path
            d="M222 52 H294"
            stroke={isSolarActive ? '#FACC15' : '#334155'}
            strokeWidth="3"
            strokeLinecap="round"
            className={isSolarActive ? 'animate-energy-flow' : ''}
          />
          <polygon points="292,46 304,52 292,58" fill={isSolarActive ? '#FACC15' : '#334155'} />
          <text x="260" y="38" textAnchor="middle" fill="#94A3B8" fontSize="10">
            DC Bus
          </text>
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-auto">
        <MetricCell label="Solar Voltage" value={reading?.solarVoltageV} unit="V" />
        <MetricCell label="Solar Current" value={reading?.solarCurrentA} unit="A" />
        <MetricCell label="Power Generation" value={reading?.solarPowerW} unit="W" decimals={1} />
        <MetricCell label="Energy Generated" value={energy.val} unit={energy.unit} decimals={energy.decimals} />
      </div>
    </section>
  );
};

export const BatteryMonitoringCard: React.FC<{ reading: TelemetryReading | null }> = ({ reading }) => {
  const statusRaw = reading?.batteryStatus || '';
  const state: 'charging' | 'discharging' | 'idle' | 'unknown' = (() => {
    if (!reading) return 'unknown';
    const low = statusRaw.toLowerCase();
    if (low.includes('discharg')) return 'discharging';
    if (low.includes('charg')) return 'charging';
    if (low.includes('idle') || low.includes('full') || low.includes('standby')) return 'idle';
    if (reading.batteryCurrentA !== null) {
      if (reading.batteryCurrentA > 0.1) return 'charging';
      if (reading.batteryCurrentA < -0.1) return 'discharging';
      return 'idle';
    }
    return reading.batteryPercentage !== null ? 'idle' : 'unknown';
  })();

  const pct = reading?.batteryPercentage ?? null;
  const fillWidth = pct !== null ? Math.max(0, Math.min(100, pct)) : 0;

  const stateLabel =
    statusRaw ||
    (state === 'charging'
      ? 'Charging'
      : state === 'discharging'
        ? 'Discharging'
        : state === 'idle'
          ? 'Idle / Float'
          : 'Not Provided');

  const stateTextColor =
    state === 'charging'
      ? 'text-emerald-400'
      : state === 'discharging'
        ? 'text-amber-400'
        : state === 'idle'
          ? 'text-cyan-400'
          : 'text-slate-400';

  const fillGradient =
    state === 'charging'
      ? 'bg-gradient-to-r from-emerald-600 via-emerald-500 to-cyan-500'
      : state === 'discharging'
        ? 'bg-gradient-to-r from-amber-600 to-amber-400'
        : state === 'idle'
          ? 'bg-gradient-to-r from-sky-600 to-cyan-400'
          : 'bg-slate-700/30';

  return (
    <section className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5 transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-700/80 flex flex-col">
      <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
            <BatteryCharging className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-100 truncate">Battery Monitoring</h2>
            <p className="text-xs text-slate-400 truncate">Energy Storage Pack</p>
          </div>
        </div>
        <span className={`text-xs font-semibold whitespace-nowrap shrink-0 ${stateTextColor}`}>{stateLabel}</span>
      </div>

      <div className="rounded-lg bg-[#070B14] border border-slate-800/70 px-5 py-4 mb-4 flex items-center gap-5 min-h-[126px]">
        <div
          className="relative w-32 h-16 rounded-lg border-2 border-slate-600 bg-[#090F1D] p-1 shrink-0"
          role="img"
          aria-label={`Battery level ${pct !== null ? `${pct.toFixed(1)}%` : 'not available'}`}
        >
          <div
            className={`relative h-full rounded transition-all duration-500 overflow-hidden ${fillGradient}`}
            style={{ width: `${fillWidth}%` }}
          >
            {state === 'charging' && (
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-battery-shimmer" />
            )}
          </div>
          <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-1.5 h-6 rounded-r bg-slate-600" />
        </div>
        <div className="min-w-0">
          <div className="font-mono-tabular text-3xl font-bold text-slate-100 leading-none mb-1.5">
            {pct !== null ? `${pct.toFixed(1)}%` : 'N/A'}
          </div>
          <div className="text-xs text-slate-400">
            Mode: <span className={`font-semibold ${stateTextColor}`}>{stateLabel}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-auto">
        <MetricCell label="Battery Voltage" value={reading?.batteryVoltageV} unit="V" />
        <MetricCell label="Battery Current" value={reading?.batteryCurrentA} unit="A" />
        <TextMetricCell label="Charge Status" value={reading?.batteryStatus || (reading ? stateLabel : null)} />
        <TextMetricCell label="Battery Health" value={reading?.batteryHealth} />
      </div>
    </section>
  );
};

export const EvChargingCard: React.FC<{ reading: TelemetryReading | null }> = ({ reading }) => {
  const isEvActive = Boolean(
    reading &&
      (() => {
        const st = (reading.evStatus || '').toLowerCase();
        if (st && /idle|standby|stop|disconnect|off|not/.test(st)) return false;
        if (st && /charg|activ|supply|on|connect/.test(st)) return true;
        return (
          (reading.evPowerW !== null && reading.evPowerW > 2) ||
          (reading.evCurrentA !== null && reading.evCurrentA > 0.2)
        );
      })(),
  );

  const statusText = reading?.evStatus || (isEvActive ? 'Charging Active' : 'Not Provided');
  const etaStr = formatEta(reading?.evEtaMinutes);
  const progressStr =
    reading?.evProgressPct !== null && reading?.evProgressPct !== undefined
      ? `${reading.evProgressPct.toFixed(1)}%`
      : null;

  return (
    <section className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5 transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-700/80 flex flex-col">
      <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-100 truncate">EV Charging Information</h2>
            <p className="text-xs text-slate-400 truncate">Vehicle Supply &amp; Output</p>
          </div>
        </div>
        <span className={`text-xs font-semibold whitespace-nowrap shrink-0 ${isEvActive ? 'text-cyan-400' : 'text-slate-400'}`}>
          {statusText}
        </span>
      </div>

      <div className="rounded-lg bg-[#070B14] border border-slate-800/70 px-4 py-3 mb-4 flex items-center justify-center min-h-[126px]">
        <svg width="100%" height="106" viewBox="0 0 320 106" fill="none" role="img" aria-label="Electric vehicle charging illustration">
          <rect
            x="16"
            y="20"
            width="38"
            height="68"
            rx="6"
            fill="#0F2942"
            stroke={isEvActive ? '#06B6D4' : '#334155'}
            strokeWidth="2"
          />
          <rect x="23" y="29" width="24" height="14" rx="2" fill="#070B14" stroke="#38BDF8" strokeOpacity="0.5" />
          <path
            d="M37 50 L31 60 H37 L33 70"
            stroke="#22C55E"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={isEvActive ? 1 : 0.25}
          />
          <path
            d="M54 58 C82 58, 82 74, 114 74"
            stroke={isEvActive ? '#06B6D4' : '#334155'}
            strokeWidth="3"
            strokeLinecap="round"
            className={isEvActive ? 'animate-energy-flow' : ''}
          />
          <g transform="translate(114, 30)">
            <path
              d="M18 32 L40 12 H112 L138 30 L166 34 C174 35, 178 41, 178 48 V56 H8 V40 C8 35, 12 33, 18 32 Z"
              fill="#13233D"
              stroke={isEvActive ? '#06B6D4' : '#334155'}
              strokeWidth="2"
            />
            <path d="M46 16 H106 L126 30 H32 L46 16 Z" fill="#0B1628" />
            <circle cx="44" cy="58" r="12" fill="#070B14" stroke="#64748B" strokeWidth="3" />
            <circle cx="44" cy="58" r="4" fill={isEvActive ? '#06B6D4' : '#475569'} />
            <circle cx="142" cy="58" r="12" fill="#070B14" stroke="#64748B" strokeWidth="3" />
            <circle cx="142" cy="58" r="4" fill={isEvActive ? '#06B6D4' : '#475569'} />
          </g>
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-auto">
        <MetricCell label="Charging Voltage" value={reading?.evVoltageV} unit="V" />
        <MetricCell label="Charging Current" value={reading?.evCurrentA} unit="A" />
        <MetricCell label="Power Supplied to EV" value={reading?.evPowerW} unit="W" decimals={1} />
        <div className="rounded-lg bg-[#090F1D] border border-slate-800/70 px-3.5 py-2.5">
          <div className="text-xs text-slate-400 mb-1">Progress · Est. Time</div>
          {progressStr || etaStr ? (
            <div className="font-mono-tabular text-base font-bold text-slate-100 leading-tight">
              {progressStr || 'N/A'} <span className="text-slate-600 font-normal">·</span> {etaStr || 'N/A'}
            </div>
          ) : (
            <div className="text-xs font-medium text-slate-500">Not Provided by Hardware</div>
          )}
        </div>
      </div>
    </section>
  );
};
