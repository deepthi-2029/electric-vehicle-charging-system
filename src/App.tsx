/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Wifi, WifiOff, AlertTriangle, Terminal } from 'lucide-react';
import { BatteryMonitoringCard, EvChargingCard, SolarPanelCard } from './components/MonitoringCards';
import { TelemetryCharts } from './components/TelemetryCharts';
import { StreamlitCodeViewer } from './components/StreamlitCodeViewer';
import {
  connectLocalModule,
  pollLocalModule,
  SimulatedHardwareGenerator,
} from './lib/hardwareClient';
import type {
  ConnectionMode,
  DiscoveryReport,
  TelemetryHistoryPoint,
  TelemetryReading,
} from './types/telemetry';

type ActiveTab = 'monitor' | 'analytics' | 'devices' | 'python';

function formatTimestamp(date: Date | null): string {
  if (!date) return 'Never';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatShortTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitor');
  const [ipInput, setIpInput] = useState<string>('192.168.4.1');
  const [mode, setMode] = useState<ConnectionMode>('demo');
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [isPolling, setIsPolling] = useState<boolean>(false);
  const [refreshIntervalSec, setRefreshIntervalSec] = useState<number>(4);

  const [discovery, setDiscovery] = useState<DiscoveryReport | null>(null);
  const [latestReading, setLatestReading] = useState<TelemetryReading | null>(null);
  const [lastFetchTime, setLastFetchTime] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [consecutiveFailures, setConsecutiveFailures] = useState<number>(0);
  const [history, setHistory] = useState<TelemetryHistoryPoint[]>([]);

  const simRef = useRef<SimulatedHardwareGenerator>(new SimulatedHardwareGenerator());

  const pushReading = useCallback((reading: TelemetryReading) => {
    setLatestReading(reading);
    setLastFetchTime(reading.timestamp);
    setHistory((prev) => {
      const next: TelemetryHistoryPoint[] = [
        ...prev,
        {
          timestamp: reading.timestamp,
          label: formatShortTime(reading.timestamp),
          batteryPercentage: reading.batteryPercentage,
          solarVoltageV: reading.solarVoltageV,
          solarCurrentA: reading.solarCurrentA,
          solarPowerW: reading.solarPowerW,
          evPowerW: reading.evPowerW,
        },
      ];
      return next.length > 180 ? next.slice(-180) : next;
    });
  }, []);

  // Seed initial Demo Mode samples on mount so preview charts and cards are immediately alive
  useEffect(() => {
    simRef.current = new SimulatedHardwareGenerator();
    const initialPoints: TelemetryHistoryPoint[] = [];
    let last: TelemetryReading | null = null;
    for (let i = 0; i < 6; i += 1) {
      const sample = simRef.current.nextReading();
      const ts = new Date(Date.now() - (5 - i) * 4000);
      sample.timestamp = ts;
      last = sample;
      initialPoints.push({
        timestamp: ts,
        label: formatShortTime(ts),
        batteryPercentage: sample.batteryPercentage,
        solarVoltageV: sample.solarVoltageV,
        solarCurrentA: sample.solarCurrentA,
        solarPowerW: sample.solarPowerW,
        evPowerW: sample.evPowerW,
      });
    }
    if (last) {
      setLatestReading(last);
      setLastFetchTime(last.timestamp);
      setHistory(initialPoints);
    }
  }, []);

  const handleStartDemo = () => {
    simRef.current = new SimulatedHardwareGenerator();
    setDiscovery(null);
    setErrorMessage('');
    setConsecutiveFailures(0);
    setHistory([]);
    setMode('demo');
    const first = simRef.current.nextReading();
    pushReading(first);
  };

  const handleDisconnect = () => {
    setMode('disconnected');
    setDiscovery(null);
    setErrorMessage('');
    setConsecutiveFailures(0);
  };

  const handleConnectLive = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsConnecting(true);
    setErrorMessage('');
    const result = await connectLocalModule(ipInput);
    setIsConnecting(false);

    if (!result.ok || !result.reading || !result.discovery) {
      setErrorMessage(result.error || 'Unable to connect to Wi-Fi module.');
      return;
    }

    // Clear simulated history before recording live hardware readings
    setHistory([]);
    setConsecutiveFailures(0);
    setDiscovery(result.discovery);
    setMode('live');
    pushReading(result.reading);
  };

  const handleRefreshNow = useCallback(async () => {
    if (mode === 'disconnected') return;
    setIsPolling(true);
    if (mode === 'demo') {
      const next = simRef.current.nextReading();
      pushReading(next);
      setErrorMessage('');
    } else if (mode === 'live' && discovery) {
      const res = await pollLocalModule(discovery);
      if (res.ok && res.reading) {
        pushReading(res.reading);
        setErrorMessage('');
        setConsecutiveFailures(0);
      } else {
        setConsecutiveFailures((c) => c + 1);
        setErrorMessage(res.error || 'Polling error from hardware.');
      }
    }
    setIsPolling(false);
  }, [discovery, mode, pushReading]);

  useEffect(() => {
    if (mode === 'disconnected' || refreshIntervalSec <= 0) return;
    const id = window.setInterval(() => {
      void handleRefreshNow();
    }, refreshIntervalSec * 1000);
    return () => window.clearInterval(id);
  }, [mode, refreshIntervalSec, handleRefreshNow]);

  const statusLabel =
    mode === 'live'
      ? consecutiveFailures > 0
        ? `Connection Interrupted (${consecutiveFailures} retries failed)`
        : `Connected · Live Hardware (${discovery?.baseUrl || ipInput})`
      : mode === 'demo'
        ? 'Connected · Demo Mode (Simulated)'
        : 'Disconnected';

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col">
      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="border-b border-slate-800/80 bg-[#070B14]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <span className="text-base sm:text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            Solar EV Charging System
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['monitor', 'Monitor'],
                ['analytics', 'Analytics'],
                ['devices', 'Connected Devices'],
                ['python', 'Streamlit Project'],
              ] as Array<[ActiveTab, string]>
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tabKey
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={mode === 'demo' ? handleDisconnect : handleStartDemo}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'demo'
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              {mode === 'demo' ? 'Exit Demo Mode' : 'Demo Mode'}
            </button>
          </div>
        </div>

        {/* Mobile Tab Strip */}
        <div className="md:hidden border-t border-slate-800/70 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
          {(
            [
              ['monitor', 'Monitor'],
              ['analytics', 'Analytics'],
              ['devices', 'Devices'],
              ['python', 'Streamlit Code'],
            ] as Array<[ActiveTab, string]>
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setActiveTab(tabKey)}
              className={`py-1 whitespace-nowrap shrink-0 ${
                activeTab === tabKey ? 'text-cyan-400 font-semibold' : 'text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6 flex-1">
        {/* Project Subtitle & Connection Telemetry Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-100">
              Electric Vehicle Charging Using Solar Panel
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              ESP32 / Wi-Fi Module Smart Telemetry Dashboard · Connect over Local IP or Run Streamlit Locally
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <span className="inline-flex items-center gap-2 font-medium text-slate-200">
              {mode === 'live' && consecutiveFailures === 0 && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
              {mode === 'demo' && <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />}
              {mode === 'disconnected' && <WifiOff className="w-3.5 h-3.5 text-slate-500" />}
              {mode === 'live' && consecutiveFailures > 0 && (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              )}
              <span>{statusLabel}</span>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              Last Successful Fetch:{' '}
              <strong className="font-mono-tabular text-slate-200">{formatTimestamp(lastFetchTime)}</strong>
            </span>
          </div>
        </div>

        {/* Dedicated IP Address Connection Panel */}
        <form
          onSubmit={handleConnectLive}
          className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
        >
          <div className="lg:col-span-4">
            <label htmlFor="module-ip" className="block text-xs font-medium text-slate-300 mb-1.5">
              Wi-Fi Module IP Address (Local Network)
            </label>
            <div className="relative">
              <Wifi className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="module-ip"
                type="text"
                value={ipInput}
                onChange={(e) => setIpInput(e.target.value)}
                placeholder="192.168.4.1"
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#070B14] border border-slate-700/80 text-sm font-mono-tabular text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <button
              type="submit"
              disabled={isConnecting}
              className="w-full px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {isConnecting ? 'Discovering...' : 'Connect'}
            </button>
          </div>

          <div className="lg:col-span-2">
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={mode === 'disconnected'}
              className="w-full px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-sm font-medium border border-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              Disconnect
            </button>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="refresh-select" className="block text-xs font-medium text-slate-300 mb-1.5">
              Auto-Refresh
            </label>
            <select
              id="refresh-select"
              value={refreshIntervalSec}
              onChange={(e) => setRefreshIntervalSec(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700/80 text-sm text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value={3}>Every 3 seconds</option>
              <option value={4}>Every 4 seconds</option>
              <option value={5}>Every 5 seconds</option>
              <option value={10}>Every 10 seconds</option>
              <option value={0}>Manual Only</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <button
              type="button"
              onClick={() => void handleRefreshNow()}
              disabled={mode === 'disconnected' || isPolling}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-sm font-medium border border-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isPolling ? 'animate-spin' : ''}`} />
              Refresh Now
            </button>
          </div>
        </form>

        {/* Demo Mode Clear Notice */}
        {mode === 'demo' && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-200">
            <div>
              <strong className="font-semibold text-amber-300">SIMULATED DATA — DEMO MODE</strong> · Displaying
              synthetic Solar, Battery, and EV readings for demonstration. Connect a real Wi-Fi module IP or run{' '}
              <code className="font-mono-tabular text-amber-100">streamlit run app.py</code> locally for live hardware.
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('python')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-100 underline underline-offset-4 cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              View Streamlit Files
            </button>
          </div>
        )}

        {/* Error Banner */}
        {errorMessage && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-4 py-3 text-sm text-rose-200 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>{errorMessage}</div>
          </div>
        )}

        {/* Main View Content */}
        {activeTab === 'monitor' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <SolarPanelCard reading={latestReading} />
              <BatteryMonitoringCard reading={latestReading} />
              <EvChargingCard reading={latestReading} />
            </div>

            <section className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">Connected Device Information</h2>
                  <p className="text-xs text-slate-400">Stations &amp; clients reported by the Wi-Fi module</p>
                </div>
                <span className="font-mono-tabular text-xs text-slate-400">
                  {latestReading?.connectedDevices.length ?? 0} device(s)
                </span>
              </div>
              {!latestReading || latestReading.connectedDevices.length === 0 ? (
                <div className="rounded-lg bg-[#070B14] border border-slate-800/60 p-5 text-xs text-slate-400">
                  {mode === 'disconnected'
                    ? 'Connect to your Wi-Fi module or enable Demo Mode to inspect connected devices.'
                    : 'No connected device list was provided by the Wi-Fi module.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-800 text-xs text-slate-400">
                        <th className="py-2.5 px-3 font-semibold">Device Name / ID</th>
                        <th className="py-2.5 px-3 font-semibold">IP Address</th>
                        <th className="py-2.5 px-3 font-semibold">Connection Status</th>
                        <th className="py-2.5 px-3 font-semibold">MAC / Signal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {latestReading.connectedDevices.map((dev, i) => {
                        const online = /connect|active|host|online/i.test(dev.status);
                        return (
                          <tr key={`${dev.ip}-${i}`} className="hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 px-3 font-medium text-slate-100">{dev.name}</td>
                            <td className="py-2.5 px-3 font-mono-tabular text-slate-300">{dev.ip}</td>
                            <td className={`py-2.5 px-3 font-medium ${online ? 'text-emerald-400' : 'text-slate-400'}`}>
                              {dev.status}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-xs text-slate-400">
                              {[dev.mac, dev.rssi].filter(Boolean).join(' · ') || 'Not Provided'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Session Telemetry Analytics</h2>
                <p className="text-xs text-slate-400">
                  Live curves plotted strictly from readings collected in this session
                </p>
              </div>
              <TelemetryCharts history={history} />
            </section>
          </div>
        )}

        {activeTab === 'analytics' && (
          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">Session Telemetry Analytics</h2>
              <p className="text-xs text-slate-400">
                Hover over any chart to inspect exact timestamped readings collected during this session
              </p>
            </div>
            <TelemetryCharts history={history} />
          </section>
        )}

        {activeTab === 'devices' && (
          <section className="rounded-xl bg-[#0F172A] border border-slate-800/80 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-100">Connected Device Information</h2>
                <p className="text-xs text-slate-400">
                  Client stations connected to the Wi-Fi module access point
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-slate-400">
                {latestReading?.connectedDevices.length ?? 0} active record(s)
              </span>
            </div>
            {!latestReading || latestReading.connectedDevices.length === 0 ? (
              <div className="rounded-lg bg-[#070B14] border border-slate-800/60 p-6 text-sm text-slate-400">
                No connected device list available. Connect to a Wi-Fi module or start Demo Mode.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {latestReading.connectedDevices.map((dev, i) => (
                  <div key={`${dev.ip}-${i}`} className="rounded-lg bg-[#070B14] border border-slate-800/70 p-4 space-y-2">
                    <div className="font-semibold text-slate-100">{dev.name}</div>
                    <div className="font-mono-tabular text-sm text-cyan-300">{dev.ip}</div>
                    <div className="text-xs text-emerald-400 font-medium">{dev.status}</div>
                    <div className="font-mono-tabular text-xs text-slate-400">
                      {[dev.mac, dev.rssi].filter(Boolean).join(' · ') || 'No MAC/RSSI reported'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'python' && <StreamlitCodeViewer />}
      </main>
    </div>
  );
}
