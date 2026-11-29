export type ConnectionMode = 'disconnected' | 'live' | 'demo';

export type AcquisitionType =
  | 'json_root'
  | 'json_endpoint'
  | 'html_parsed'
  | 'html_fallback'
  | 'demo_sim';

export interface ConnectedDevice {
  name: string;
  ip: string;
  status: string;
  mac?: string;
  rssi?: string;
  extra?: Record<string, string>;
}

export interface TelemetryReading {
  timestamp: Date;
  sourceMode: 'live' | 'demo';
  acquisitionType: AcquisitionType;

  solarVoltageV: number | null;
  solarCurrentA: number | null;
  solarPowerW: number | null;
  solarEnergyWh: number | null;
  solarStatus: string | null;

  batteryPercentage: number | null;
  batteryVoltageV: number | null;
  batteryCurrentA: number | null;
  batteryStatus: string | null;
  batteryHealth: string | null;

  evStatus: string | null;
  evVoltageV: number | null;
  evCurrentA: number | null;
  evPowerW: number | null;
  evProgressPct: number | null;
  evEtaMinutes: number | null;

  connectedDevices: ConnectedDevice[];
  matchedFieldCount: number;
  unmappedFields: Record<string, string>;
  notes: string[];
}

export interface DiscoveryReport {
  baseUrl: string;
  activeEndpoint: string;
  acquisitionType: AcquisitionType;
  httpStatus: number;
  contentType: string;
  discoveredScriptUrls: string[];
  rawPreview: string;
  diagnosticMessage: string;
}

export interface TelemetryHistoryPoint {
  timestamp: Date;
  label: string;
  batteryPercentage: number | null;
  solarVoltageV: number | null;
  solarCurrentA: number | null;
  solarPowerW: number | null;
  evPowerW: number | null;
}
