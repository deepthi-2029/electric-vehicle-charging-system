import type {
  AcquisitionType,
  ConnectedDevice,
  DiscoveryReport,
  TelemetryReading,
} from '../types/telemetry';

const FIELD_ALIASES: Record<string, string[]> = {
  solarVoltageV: [
    'solar_voltage', 'solar_v', 'pv_voltage', 'pv_v', 'panel_voltage',
    'v_solar', 'solarvoltage', 'solar voltage', 'pv voltage', 'panel voltage',
  ],
  solarCurrentA: [
    'solar_current', 'solar_i', 'solar_a', 'pv_current', 'pv_i',
    'panel_current', 'i_solar', 'solarcurrent', 'solar current', 'pv current',
  ],
  solarPowerW: [
    'solar_power', 'solar_p', 'solar_w', 'pv_power', 'pv_w',
    'panel_power', 'solarpower', 'solar power', 'pv power', 'solar generation',
  ],
  solarEnergyWh: [
    'solar_energy', 'solar_wh', 'solar_kwh', 'pv_energy', 'energy_generated',
    'solar_energy_wh', 'total_energy', 'daily_energy', 'solar energy',
  ],
  solarStatus: [
    'solar_status', 'pv_status', 'solar_state', 'solar_charging_status',
    'mppt_status', 'solar status',
  ],
  batteryPercentage: [
    'battery_percentage', 'battery_pct', 'battery_percent', 'battery_soc',
    'soc', 'batt_soc', 'batt_pct', 'battery_level', 'battery percentage', 'state of charge',
  ],
  batteryVoltageV: [
    'battery_voltage', 'battery_v', 'batt_voltage', 'batt_v', 'v_batt',
    'bat_voltage', 'battery voltage',
  ],
  batteryCurrentA: [
    'battery_current', 'battery_i', 'battery_a', 'batt_current', 'batt_i',
    'i_batt', 'bat_current', 'battery current',
  ],
  batteryStatus: [
    'battery_status', 'batt_status', 'battery_state', 'battery_mode',
    'battery status', 'battery charging status',
  ],
  batteryHealth: [
    'battery_health', 'batt_health', 'soh', 'battery_soh', 'battery health',
  ],
  evStatus: [
    'ev_status', 'ev_charging_status', 'charging_status', 'charger_status',
    'ev_state', 'ev status', 'ev charging status', 'charging status',
  ],
  evVoltageV: [
    'ev_voltage', 'ev_v', 'charging_voltage', 'charge_voltage',
    'output_voltage', 'ev voltage', 'charging voltage',
  ],
  evCurrentA: [
    'ev_current', 'ev_i', 'ev_a', 'charging_current', 'charge_current',
    'output_current', 'ev current', 'charging current',
  ],
  evPowerW: [
    'ev_power', 'ev_w', 'charging_power', 'charge_power', 'output_power',
    'power_to_ev', 'ev power', 'charging power',
  ],
  evProgressPct: [
    'ev_progress', 'ev_soc', 'ev_battery_pct', 'charging_progress',
    'ev_percentage', 'ev progress', 'charging progress',
  ],
  evEtaMinutes: [
    'ev_eta', 'ev_eta_minutes', 'estimated_charging_time',
    'remaining_time', 'eta_minutes', 'estimated charging time', 'eta',
  ],
};

const DEVICE_LIST_KEYS = new Set([
  'connected_devices', 'devices', 'clients', 'stations', 'wifi_clients',
  'connected_clients', 'ap_clients', 'sta_list', 'device_list',
]);

const FALLBACK_ENDPOINTS = [
  '/data',
  '/status',
  '/api/status',
  '/api/data',
  '/readings',
  '/sensors',
  '/telemetry',
  '/json',
];

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

const ALIAS_LOOKUP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [canonical, aliases] of Object.entries(FIELD_ALIASES)) {
    map[normalizeKey(canonical)] = canonical;
    for (const a of aliases) {
      map[normalizeKey(a)] = canonical;
    }
  }
  return map;
})();

export function validateLocalIp(rawInput: string): {
  valid: boolean;
  baseUrl: string;
  error: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      baseUrl: '',
      error: 'Please enter the Wi-Fi module IP address (for example: 192.168.4.1).',
    };
  }

  let scheme = 'http';
  let hostPort = trimmed;
  if (trimmed.includes('://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, baseUrl: '', error: 'Only HTTP/HTTPS local addresses are supported.' };
      }
      scheme = parsed.protocol.replace(':', '');
      hostPort = parsed.host;
    } catch {
      return { valid: false, baseUrl: '', error: 'Invalid URL or IP address format.' };
    }
  } else {
    hostPort = trimmed.split('/')[0];
  }

  if (hostPort.includes('@') || hostPort.includes(' ')) {
    return { valid: false, baseUrl: '', error: 'Invalid IP address format.' };
  }

  let host = hostPort;
  let portSuffix = '';
  if (hostPort.includes(':')) {
    const idx = hostPort.lastIndexOf(':');
    host = hostPort.slice(0, idx);
    const portStr = hostPort.slice(idx + 1);
    const portNum = Number(portStr);
    if (!/^\d+$/.test(portStr) || portNum < 1 || portNum > 65535) {
      return { valid: false, baseUrl: '', error: 'Port must be a number between 1 and 65535.' };
    }
    portSuffix = `:${portNum}`;
  }

  const octets = host.split('.');
  if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) {
    return {
      valid: false,
      baseUrl: '',
      error: `'${host}' is not a valid IPv4 address. Enter a local IP such as 192.168.4.1.`,
    };
  }

  const [a, b] = octets.map(Number);
  const isPrivateRFC1918 =
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168);

  if (!isPrivateRFC1918) {
    return {
      valid: false,
      baseUrl: '',
      error: `IP ${host} is outside private LAN ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Public, loopback, and metadata IPs are blocked.`,
    };
  }

  return { valid: true, baseUrl: `${scheme}://${host}${portSuffix}`, error: '' };
}

function parseNumeric(raw: unknown, canonical: string): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;

  const text = String(raw).trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (['na', 'n/a', 'null', 'none', 'nan', '--', '-', 'unavailable'].includes(lower)) return null;

  const match = text.replace(/,/g, '').match(/[-+]?\d+(?:\.\d+)?/);
  if (!match) return null;
  let val = Number(match[0]);
  const unit = text.slice((match.index ?? 0) + match[0].length).trim().toLowerCase();

  if (canonical.endsWith('V')) {
    if (unit.startsWith('mv')) val /= 1000;
    else if (unit.startsWith('kv')) val *= 1000;
  } else if (canonical.endsWith('A')) {
    if (unit.startsWith('ma')) val /= 1000;
  } else if (canonical.endsWith('W')) {
    if (unit.startsWith('kw')) val *= 1000;
    else if (unit.startsWith('mw')) val /= 1000;
  } else if (canonical.endsWith('Wh')) {
    if (unit.startsWith('kwh')) val *= 1000;
  } else if (canonical === 'evEtaMinutes') {
    if (/^(h|hr|hrs|hour|hours)\b/.test(unit)) val *= 60;
    else if (/^(s|sec|secs)\b/.test(unit)) val /= 60;
  }
  return Number.isFinite(val) ? Math.round(val * 1000) / 1000 : null;
}

function emptyReading(sourceMode: 'live' | 'demo', acquisitionType: AcquisitionType): TelemetryReading {
  return {
    timestamp: new Date(),
    sourceMode,
    acquisitionType,
    solarVoltageV: null,
    solarCurrentA: null,
    solarPowerW: null,
    solarEnergyWh: null,
    solarStatus: null,
    batteryPercentage: null,
    batteryVoltageV: null,
    batteryCurrentA: null,
    batteryStatus: null,
    batteryHealth: null,
    evStatus: null,
    evVoltageV: null,
    evCurrentA: null,
    evPowerW: null,
    evProgressPct: null,
    evEtaMinutes: null,
    connectedDevices: [],
    matchedFieldCount: 0,
    unmappedFields: {},
    notes: [],
  };
}

function flattenObject(obj: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenObject(v as Record<string, unknown>, full));
    } else {
      out[full] = v;
      if (prefix && !(k in out)) out[k] = v;
    }
  }
  return out;
}

function extractDevices(arr: unknown[]): ConnectedDevice[] {
  const devices: ConnectedDevice[] = [];
  arr.forEach((item, idx) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const norm: Record<string, string> = {};
      for (const [k, v] of Object.entries(rec)) {
        if (v !== null && v !== undefined && String(v).trim() !== '') {
          norm[normalizeKey(k)] = String(v).trim();
        }
      }
      const name = norm.name || norm.device_name || norm.hostname || norm.id || `Device ${idx + 1}`;
      const ip = norm.ip || norm.ip_address || norm.ipv4 || 'Not Provided';
      let status = norm.status || norm.state || norm.connection_status || 'Connected';
      if (status === 'true' || status === '1') status = 'Connected';
      if (status === 'false' || status === '0') status = 'Disconnected';
      devices.push({
        name,
        ip,
        status,
        mac: norm.mac || norm.mac_address,
        rssi: norm.rssi || norm.signal,
      });
    }
  });
  return devices;
}

function finalizeDerived(reading: TelemetryReading): void {
  if (reading.solarPowerW === null && reading.solarVoltageV !== null && reading.solarCurrentA !== null) {
    reading.solarPowerW = Math.round(reading.solarVoltageV * reading.solarCurrentA * 100) / 100;
  }
  if (reading.evPowerW === null && reading.evVoltageV !== null && reading.evCurrentA !== null) {
    reading.evPowerW = Math.round(reading.evVoltageV * reading.evCurrentA * 100) / 100;
  }
  if (reading.solarStatus === null && reading.solarPowerW !== null) {
    reading.solarStatus = reading.solarPowerW > 1 ? 'Generating' : 'Standby / Low Light';
  }
  if (reading.batteryStatus === null && reading.batteryCurrentA !== null) {
    if (reading.batteryCurrentA > 0.08) reading.batteryStatus = 'Charging';
    else if (reading.batteryCurrentA < -0.08) reading.batteryStatus = 'Discharging';
    else reading.batteryStatus = 'Idle';
  }
}

export function parseJsonPayload(payload: unknown, acquisitionType: AcquisitionType): TelemetryReading {
  const reading = emptyReading('live', acquisitionType);
  if (Array.isArray(payload)) {
    reading.connectedDevices = extractDevices(payload);
    reading.matchedFieldCount = reading.connectedDevices.length > 0 ? 1 : 0;
    return reading;
  }
  if (!payload || typeof payload !== 'object') return reading;

  const flat = flattenObject(payload as Record<string, unknown>);
  for (const [k, v] of Object.entries(flat)) {
    const leaf = normalizeKey(k.split('.').pop() || k);
    if (DEVICE_LIST_KEYS.has(leaf) && Array.isArray(v)) {
      reading.connectedDevices.push(...extractDevices(v));
      reading.matchedFieldCount += 1;
      continue;
    }
    const canonical = ALIAS_LOOKUP[normalizeKey(k)] || ALIAS_LOOKUP[leaf];
    if (!canonical) {
      if (!Array.isArray(v) && Object.keys(reading.unmappedFields).length < 30) {
        reading.unmappedFields[k] = String(v);
      }
      continue;
    }
    if (['solarStatus', 'batteryStatus', 'batteryHealth', 'evStatus'].includes(canonical)) {
      if (v !== null && v !== undefined && String(v).trim()) {
        (reading as unknown as Record<string, unknown>)[canonical] = String(v).trim();
        reading.matchedFieldCount += 1;
      }
    } else {
      const parsed = parseNumeric(v, canonical);
      if (parsed !== null) {
        (reading as unknown as Record<string, unknown>)[canonical] = parsed;
        reading.matchedFieldCount += 1;
      }
    }
  }
  finalizeDerived(reading);
  return reading;
}

export function parseHtmlPayload(htmlText: string): TelemetryReading {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());

  const pairs: Array<[string, string]> = [];
  const devices: ConnectedDevice[] = [];

  doc.querySelectorAll('table').forEach((table) => {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length === 0) return;
    const headers = Array.from(rows[0].querySelectorAll('th, td')).map((c) => c.textContent?.trim() || '');
    const headerNorms = headers.map(normalizeKey);
    const isDeviceTable = headerNorms.some((h) =>
      ['ip', 'ip_address', 'mac', 'mac_address', 'device', 'device_name', 'hostname'].includes(h),
    );
    if (isDeviceTable && rows.length > 1) {
      rows.slice(1).forEach((row) => {
        const cols = Array.from(row.querySelectorAll('td, th')).map((c) => c.textContent?.trim() || '');
        if (cols.some(Boolean)) {
          const obj: Record<string, string> = {};
          cols.forEach((val, idx) => {
            obj[headers[idx] || `col_${idx}`] = val;
          });
          devices.push(...extractDevices([obj]));
        }
      });
    } else {
      rows.forEach((row) => {
        const cols = Array.from(row.querySelectorAll('th, td')).map((c) => c.textContent?.trim() || '');
        if (cols.length === 2 && cols[0]) pairs.push([cols[0], cols[1]]);
      });
    }
  });

  const textLines = (doc.body?.textContent || '').split(/\n+/);
  for (const line of textLines) {
    const trimmed = line.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 1 && colonIdx < 45) {
      pairs.push([trimmed.slice(0, colonIdx).trim(), trimmed.slice(colonIdx + 1).trim()]);
    }
  }

  const reading = emptyReading('live', 'html_parsed');
  reading.connectedDevices = devices;
  for (const [lbl, val] of pairs) {
    const canonical = ALIAS_LOOKUP[normalizeKey(lbl)];
    if (!canonical) continue;
    if (['solarStatus', 'batteryStatus', 'batteryHealth', 'evStatus'].includes(canonical)) {
      if (val) {
        (reading as unknown as Record<string, unknown>)[canonical] = val;
        reading.matchedFieldCount += 1;
      }
    } else {
      const parsed = parseNumeric(val, canonical);
      if (parsed !== null) {
        (reading as unknown as Record<string, unknown>)[canonical] = parsed;
        reading.matchedFieldCount += 1;
      }
    }
  }
  finalizeDerived(reading);
  if (reading.matchedFieldCount === 0 && devices.length === 0) {
    reading.acquisitionType = 'html_fallback';
    reading.notes.push(
      'Webpage was reachable, but no matching JSON endpoints or recognizable HTML labels were detected.',
    );
  }
  return reading;
}

function extractScriptEndpoints(htmlText: string, baseUrl: string): string[] {
  const regexes = [
    /fetch\(\s*['"]([^'"]+)['"]/gi,
    /\.open\(\s*['"][A-Z]+['"]\s*,\s*['"]([^'"]+)['"]/gi,
    /\$\.(?:getJSON|get|ajax)\(\s*['"]([^'"]+)['"]/gi,
  ];
  const baseOrigin = new URL(baseUrl).origin;
  const results = new Set<string>();
  for (const rx of regexes) {
    let m: RegExpExecArray | null;
    while ((m = rx.exec(htmlText)) !== null) {
      try {
        const resolved = new URL(m[1], `${baseUrl}/`);
        if (resolved.origin === baseOrigin) results.add(resolved.toString());
      } catch {
        // ignore invalid relative path
      }
    }
  }
  return Array.from(results);
}

export async function connectLocalModule(rawIp: string): Promise<{
  ok: boolean;
  reading?: TelemetryReading;
  discovery?: DiscoveryReport;
  error?: string;
}> {
  const check = validateLocalIp(rawIp);
  if (!check.valid) return { ok: false, error: check.error };

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);

  try {
    const rootResp = await fetch(`${check.baseUrl}/`, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!rootResp.ok) {
      return { ok: false, error: `Device responded with HTTP ${rootResp.status} at ${check.baseUrl}/.` };
    }
    const contentType = rootResp.headers.get('content-type') || 'text/plain';
    const text = await rootResp.text();
    const trimmed = text.trim();

    if (contentType.includes('application/json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const json = JSON.parse(trimmed);
      const reading = parseJsonPayload(json, 'json_root');
      return {
        ok: true,
        reading,
        discovery: {
          baseUrl: check.baseUrl,
          activeEndpoint: `${check.baseUrl}/`,
          acquisitionType: 'json_root',
          httpStatus: rootResp.status,
          contentType,
          discoveredScriptUrls: [],
          rawPreview: trimmed.slice(0, 2000),
          diagnosticMessage: `Root URL returned structured JSON (${reading.matchedFieldCount} mapped fields).`,
        },
      };
    }

    const scriptEndpoints = extractScriptEndpoints(text, check.baseUrl);
    const candidates = [
      ...scriptEndpoints,
      ...FALLBACK_ENDPOINTS.map((ep) => `${check.baseUrl}${ep}`),
    ];

    for (const url of candidates) {
      try {
        const epResp = await fetch(url, { signal: AbortSignal.timeout(2200) });
        if (!epResp.ok) continue;
        const epText = (await epResp.text()).trim();
        if (epText.startsWith('{') || epText.startsWith('[')) {
          const epJson = JSON.parse(epText);
          const reading = parseJsonPayload(epJson, 'json_endpoint');
          return {
            ok: true,
            reading,
            discovery: {
              baseUrl: check.baseUrl,
              activeEndpoint: url,
              acquisitionType: 'json_endpoint',
              httpStatus: epResp.status,
              contentType: epResp.headers.get('content-type') || 'application/json',
              discoveredScriptUrls: scriptEndpoints,
              rawPreview: epText.slice(0, 2000),
              diagnosticMessage: `Discovered JSON endpoint at ${url}.`,
            },
          };
        }
      } catch {
        // probe next candidate
      }
    }

    const htmlReading = parseHtmlPayload(text);
    return {
      ok: true,
      reading: htmlReading,
      discovery: {
        baseUrl: check.baseUrl,
        activeEndpoint: `${check.baseUrl}/`,
        acquisitionType: htmlReading.acquisitionType,
        httpStatus: rootResp.status,
        contentType,
        discoveredScriptUrls: scriptEndpoints,
        rawPreview: text.slice(0, 2000),
        diagnosticMessage:
          htmlReading.matchedFieldCount > 0
            ? `Parsed ${htmlReading.matchedFieldCount} fields from HTML webpage.`
            : 'HTML webpage loaded, but no recognized sensor fields were found.',
      },
    };
  } catch (err) {
    window.clearTimeout(timer);
    const isHttpsPreview = window.location.protocol === 'https:';
    const baseMsg =
      err instanceof DOMException && err.name === 'AbortError'
        ? `Connection timed out reaching ${check.baseUrl}.`
        : `Could not reach ${check.baseUrl} directly from the browser.`;
    const hint = isHttpsPreview
      ? ' Cloud HTTPS previews cannot reach local 192.168.x.x Wi-Fi modules directly due to browser network/CORS security. Run "streamlit run app.py" locally on your laptop while connected to the ESP32 Wi-Fi network, or click Demo Mode to preview the interface.'
      : ' Make sure your device is connected to the Wi-Fi module network and CORS is enabled, or run "streamlit run app.py" locally.';
    return { ok: false, error: `${baseMsg}${hint}` };
  }
}

export async function pollLocalModule(discovery: DiscoveryReport): Promise<{
  ok: boolean;
  reading?: TelemetryReading;
  error?: string;
}> {
  try {
    const resp = await fetch(discovery.activeEndpoint, { signal: AbortSignal.timeout(3000) });
    if (!resp.ok) {
      return { ok: false, error: `Device returned HTTP ${resp.status} during polling.` };
    }
    const text = (await resp.text()).trim();
    if (text.startsWith('{') || text.startsWith('[')) {
      return { ok: true, reading: parseJsonPayload(JSON.parse(text), discovery.acquisitionType) };
    }
    return { ok: true, reading: parseHtmlPayload(text) };
  } catch {
    return { ok: false, error: `Lost connection to ${discovery.activeEndpoint}.` };
  }
}

export class SimulatedHardwareGenerator {
  private tick = 0;
  private batterySoc = 64.2;
  private evSoc = 42.0;
  private energyWh = 318.4;

  nextReading(): TelemetryReading {
    this.tick += 1;
    const phase = this.tick * 0.28;
    const irradiance = Math.max(0.25, 0.78 + 0.18 * Math.sin(phase) + 0.06 * Math.cos(phase * 1.7));
    const solarV = Number((17.8 + 1.4 * irradiance + 0.15 * Math.sin(phase * 2.1)).toFixed(2));
    const solarI = Number((8.6 * irradiance + 0.25 * Math.cos(phase * 1.3)).toFixed(2));
    const solarP = Number((solarV * solarI).toFixed(1));
    this.energyWh = Number((this.energyWh + (solarP * 4.0) / 3600).toFixed(2));

    const evActive = this.tick % 18 < 13;
    const evV = evActive ? Number((13.8 + 0.12 * Math.sin(phase)).toFixed(2)) : 13.4;
    const evI = evActive ? Number((5.2 + 0.4 * Math.sin(phase * 0.7)).toFixed(2)) : 0.0;
    const evP = Number((evV * evI).toFixed(1));
    if (evActive) {
      this.evSoc = Math.min(100, Number((this.evSoc + 0.15).toFixed(1)));
    }
    const evStatus = evActive ? 'Charging Active' : 'Standby (Vehicle Idle)';
    const evEta = evActive ? Number(Math.max(1, ((100 - this.evSoc) / 100) * 95).toFixed(1)) : null;

    const netPower = solarP - evP;
    const battV = Number((12.6 + (this.batterySoc / 100) * 1.6).toFixed(2));
    const battI = Number((netPower / battV).toFixed(2));
    this.batterySoc = Math.max(15, Math.min(99.5, Number((this.batterySoc + battI * 0.015).toFixed(1))));

    const battStatus = battI > 0.25 ? 'Charging' : battI < -0.25 ? 'Discharging' : 'Idle';

    return {
      timestamp: new Date(),
      sourceMode: 'demo',
      acquisitionType: 'demo_sim',
      solarVoltageV: solarV,
      solarCurrentA: solarI,
      solarPowerW: solarP,
      solarEnergyWh: this.energyWh,
      solarStatus: solarP > 15 ? 'MPPT Active' : 'Low Irradiance',
      batteryPercentage: this.batterySoc,
      batteryVoltageV: battV,
      batteryCurrentA: battI,
      batteryStatus: battStatus,
      batteryHealth: 'Good (Simulated)',
      evStatus,
      evVoltageV: evV,
      evCurrentA: evI,
      evPowerW: evP,
      evProgressPct: this.evSoc,
      evEtaMinutes: evEta,
      connectedDevices: [
        {
          name: 'ESP32-Solar-Controller',
          ip: '192.168.4.1',
          status: 'Access Point Host',
          mac: '24:6F:28:A1:9C:04',
          rssi: '-38 dBm',
        },
        {
          name: 'Student-Monitoring-Laptop',
          ip: '192.168.4.2',
          status: 'Connected',
          mac: 'A8:5E:45:12:8B:F1',
          rssi: '-44 dBm',
        },
        {
          name: 'EV-BMS-Telemetry-Node',
          ip: '192.168.4.3',
          status: evActive ? 'Connected' : 'Idle',
          mac: 'DC:A6:32:77:09:E2',
          rssi: '-56 dBm',
        },
      ],
      matchedFieldCount: 16,
      unmappedFields: {},
      notes: ['SIMULATED DEMO DATA: Not connected to physical Wi-Fi hardware.'],
    };
  }
}
