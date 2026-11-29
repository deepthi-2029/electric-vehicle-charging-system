"""
data_parser.py
Hardware response parsing, unit normalization, and centralized field mapping
for the Solar EV Charging System dashboard.

HOW TO CUSTOMIZE FOR YOUR HARDWARE:
1. Connect to your ESP32 / Wi-Fi module in the dashboard and open the
   "Hardware Discovery & Raw Inspection" expander to see the exact JSON keys
   or HTML labels your module sends.
2. Add your module's field names to `FIELD_ALIASES` below.
   You do not need to modify app.py or device_client.py.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover - fallback only if bs4 is absent
    BeautifulSoup = None  # type: ignore


# ==============================================================================
# CENTRALIZED HARDWARE FIELD MAPPINGS (Edit this section to match your module)
# ==============================================================================
# Keys on the left are canonical dashboard metrics.
# Lists on the right are case-insensitive aliases matched against JSON keys,
# nested JSON paths (e.g. "solar.voltage"), HTML element IDs, or HTML labels.
FIELD_ALIASES: Dict[str, List[str]] = {
    # A. Solar Panel Monitoring
    "solar_voltage_v": [
        "solar_voltage", "solar_v", "pv_voltage", "pv_v", "panel_voltage",
        "v_solar", "v_pv", "solarvoltage", "panelvoltage", "solar volt",
        "pv volt", "panel voltage", "solar_panel_voltage",
    ],
    "solar_current_a": [
        "solar_current", "solar_i", "solar_a", "pv_current", "pv_i",
        "panel_current", "i_solar", "i_pv", "solarcurrent", "panelcurrent",
        "solar current", "pv current", "panel current", "solar_panel_current",
    ],
    "solar_power_w": [
        "solar_power", "solar_p", "solar_w", "pv_power", "pv_w",
        "panel_power", "p_solar", "solarpower", "solar power", "pv power",
        "solar generation", "solar_generation", "power_generated",
    ],
    "solar_energy_wh": [
        "solar_energy", "solar_wh", "solar_kwh", "pv_energy", "energy_generated",
        "solar_energy_wh", "total_energy", "daily_energy", "energy_wh",
        "solar energy", "energy generated",
    ],
    "solar_status": [
        "solar_status", "pv_status", "solar_state", "solar_charging_status",
        "mppt_status", "solar status", "solar charging status",
    ],

    # B. Battery Monitoring
    "battery_percentage": [
        "battery_percentage", "battery_pct", "battery_percent", "battery_soc",
        "soc", "batt_soc", "batt_pct", "battery_level", "battery",
        "battery percentage", "state of charge", "battery level",
    ],
    "battery_voltage_v": [
        "battery_voltage", "battery_v", "batt_voltage", "batt_v", "v_batt",
        "v_bat", "bat_voltage", "batteryvoltage", "battery voltage",
        "battery volt",
    ],
    "battery_current_a": [
        "battery_current", "battery_i", "battery_a", "batt_current", "batt_i",
        "i_batt", "i_bat", "bat_current", "batterycurrent", "battery current",
    ],
    "battery_status": [
        "battery_status", "batt_status", "battery_state", "batt_state",
        "battery_mode", "battery status", "battery charging status",
    ],
    "battery_health": [
        "battery_health", "batt_health", "soh", "battery_soh",
        "battery health", "state of health",
    ],
    "battery_capacity_wh": [
        "battery_capacity_wh", "battery_capacity", "batt_capacity_wh",
        "pack_capacity_wh", "battery capacity",
    ],

    # C. EV Charging Information
    "ev_status": [
        "ev_status", "ev_charging_status", "charging_status", "charger_status",
        "ev_state", "charge_state", "ev status", "ev charging status",
        "charging status",
    ],
    "ev_voltage_v": [
        "ev_voltage", "ev_v", "charging_voltage", "charge_voltage",
        "output_voltage", "charger_voltage", "v_ev", "ev voltage",
        "charging voltage",
    ],
    "ev_current_a": [
        "ev_current", "ev_i", "ev_a", "charging_current", "charge_current",
        "output_current", "charger_current", "i_ev", "ev current",
        "charging current",
    ],
    "ev_power_w": [
        "ev_power", "ev_w", "charging_power", "charge_power", "output_power",
        "power_to_ev", "ev_load_w", "ev power", "charging power",
        "power supplied",
    ],
    "ev_progress_pct": [
        "ev_progress", "ev_soc", "ev_battery_pct", "charging_progress",
        "ev_percentage", "ev progress", "charging progress", "ev soc",
    ],
    "ev_eta_minutes": [
        "ev_eta", "ev_eta_minutes", "estimated_charging_time",
        "remaining_time", "time_remaining", "eta_minutes", "charge_eta",
        "estimated charging time", "eta",
    ],
    "ev_target_energy_wh": [
        "ev_target_wh", "ev_remaining_wh", "ev_energy_remaining_wh",
        "ev_capacity_wh", "ev target energy",
    ],
}

DEVICE_LIST_KEYS = [
    "connected_devices", "devices", "clients", "stations", "wifi_clients",
    "connected_clients", "ap_clients", "sta_list", "device_list",
]

DEVICE_FIELD_ALIASES = {
    "name": ["name", "device_name", "hostname", "host", "id", "device_id", "device", "client_name", "label"],
    "ip": ["ip", "ip_address", "ipaddress", "ipv4", "addr", "address", "client_ip"],
    "mac": ["mac", "mac_address", "macaddress", "bssid", "hw_addr"],
    "status": ["status", "state", "connection_status", "connected", "online"],
    "rssi": ["rssi", "signal", "signal_strength", "dbm"],
    "details": ["details", "info", "type", "role", "uptime", "rx_bytes", "tx_bytes"],
}


@dataclass
class ConnectedDevice:
    name: str
    ip: str
    status: str
    mac: Optional[str] = None
    rssi: Optional[str] = None
    extra: Dict[str, str] = field(default_factory=dict)


@dataclass
class TelemetryReading:
    timestamp: datetime
    source_mode: str  # "live" or "demo"
    acquisition_type: str  # "json_root", "json_endpoint", "html_parsed", "html_fallback", "demo_sim"

    # Solar Panel Monitoring
    solar_voltage_v: Optional[float] = None
    solar_current_a: Optional[float] = None
    solar_power_w: Optional[float] = None
    solar_energy_wh: Optional[float] = None
    solar_status: Optional[str] = None

    # Battery Monitoring
    battery_percentage: Optional[float] = None
    battery_voltage_v: Optional[float] = None
    battery_current_a: Optional[float] = None
    battery_status: Optional[str] = None
    battery_health: Optional[str] = None

    # EV Charging Information
    ev_status: Optional[str] = None
    ev_voltage_v: Optional[float] = None
    ev_current_a: Optional[float] = None
    ev_power_w: Optional[float] = None
    ev_progress_pct: Optional[float] = None
    ev_eta_minutes: Optional[float] = None

    # Connected Devices
    connected_devices: List[ConnectedDevice] = field(default_factory=list)

    # Diagnostics & transparency
    derived_fields: List[str] = field(default_factory=list)
    unmapped_fields: Dict[str, Any] = field(default_factory=dict)
    matched_field_count: int = 0
    notes: List[str] = field(default_factory=list)


def _normalize_key(key: str) -> str:
    """Normalize key names for resilient alias matching."""
    cleaned = re.sub(r"[^a-z0-9]+", "_", str(key).strip().lower())
    return cleaned.strip("_")


def _build_alias_lookup() -> Dict[str, str]:
    lookup: Dict[str, str] = {}
    for canonical, aliases in FIELD_ALIASES.items():
        lookup[_normalize_key(canonical)] = canonical
        for alias in aliases:
            lookup[_normalize_key(alias)] = canonical
    return lookup


ALIAS_LOOKUP = _build_alias_lookup()


def _parse_numeric_with_unit(raw: Any, canonical_field: str) -> Optional[float]:
    """
    Parse numbers from ints, floats, or strings such as '18.4 V', '1450 mA',
    '1.25 kW', '84%', '45 min', '1.5 h'. Returns None if not a valid number.
    """
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return None if (math.isnan(val) or math.isinf(val)) else val

    text = str(raw).strip()
    if not text:
        return None

    lowered = text.lower()
    if lowered in {"na", "n/a", "null", "none", "nan", "--", "-", "unavailable", "not available"}:
        return None

    match = re.search(r"[-+]?\d+(?:\.\d+)?", text.replace(",", ""))
    if not match:
        return None
    val = float(match.group(0))
    unit_part = text[match.end():].strip().lower()

    # Unit scaling to canonical units (V, A, W, Wh, minutes, %)
    if canonical_field.endswith("_v"):
        if unit_part.startswith("mv"):
            val /= 1000.0
        elif unit_part.startswith("kv"):
            val *= 1000.0
    elif canonical_field.endswith("_a"):
        if unit_part.startswith("ma"):
            val /= 1000.0
    elif canonical_field.endswith("_w"):
        if unit_part.startswith("kw"):
            val *= 1000.0
        elif unit_part.startswith("mw"):
            val /= 1000.0
    elif canonical_field.endswith("_wh"):
        if unit_part.startswith("kwh"):
            val *= 1000.0
    elif canonical_field == "ev_eta_minutes":
        if re.match(r"^(h|hr|hrs|hour|hours)\b", unit_part):
            val *= 60.0
        elif re.match(r"^(s|sec|secs|second|seconds)\b", unit_part):
            val /= 60.0

    return val


def _normalize_status_text(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    if isinstance(raw, bool):
        return "Active" if raw else "Inactive"
    text = str(raw).strip()
    if not text or text.lower() in {"null", "none", "n/a", "na", "--", "-"}:
        return None
    return text


def _flatten_json(payload: Any, prefix: str = "") -> Dict[str, Any]:
    """Flatten nested JSON dictionaries into dot-keys and leaf keys."""
    flat: Dict[str, Any] = {}
    if isinstance(payload, dict):
        for k, v in payload.items():
            full_key = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, dict):
                flat.update(_flatten_json(v, full_key))
            elif isinstance(v, list):
                flat[full_key] = v
            else:
                flat[full_key] = v
                if prefix and str(k) not in flat:
                    flat[str(k)] = v
    return flat


def _extract_devices_from_list(raw_list: List[Any]) -> List[ConnectedDevice]:
    devices: List[ConnectedDevice] = []
    for idx, item in enumerate(raw_list):
        if isinstance(item, dict):
            norm_map = {_normalize_key(k): v for k, v in item.items()}

            def pick(aliases: List[str]) -> Optional[str]:
                for a in aliases:
                    ak = _normalize_key(a)
                    if ak in norm_map and norm_map[ak] not in (None, ""):
                        return str(norm_map[ak]).strip()
                return None

            name = pick(DEVICE_FIELD_ALIASES["name"]) or f"Device {idx + 1}"
            ip = pick(DEVICE_FIELD_ALIASES["ip"]) or "Not Provided"
            status = pick(DEVICE_FIELD_ALIASES["status"]) or "Connected"
            if status.lower() in {"true", "1", "yes"}:
                status = "Connected"
            elif status.lower() in {"false", "0", "no"}:
                status = "Disconnected"
            mac = pick(DEVICE_FIELD_ALIASES["mac"])
            rssi = pick(DEVICE_FIELD_ALIASES["rssi"])
            used_keys = set()
            for group in DEVICE_FIELD_ALIASES.values():
                for a in group:
                    used_keys.add(_normalize_key(a))
            extra = {
                str(k): str(v)
                for k, v in item.items()
                if _normalize_key(k) not in used_keys and v not in (None, "")
            }
            devices.append(
                ConnectedDevice(
                    name=name,
                    ip=ip,
                    status=status,
                    mac=mac,
                    rssi=rssi,
                    extra=extra,
                )
            )
        elif isinstance(item, str) and item.strip():
            ip_match = re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", item)
            devices.append(
                ConnectedDevice(
                    name=item.strip(),
                    ip=ip_match.group(0) if ip_match else "Not Provided",
                    status="Connected",
                )
            )
    return devices


def _finalize_derived_metrics(
    mapped: Dict[str, Any],
    derived_fields: List[str],
    notes: List[str],
) -> None:
    """
    Compute derived values ONLY when genuine underlying hardware values exist
    and the hardware did not already supply the target metric.
    """
    # Solar Power = Solar V * Solar I if both are present
    if (
        mapped.get("solar_power_w") is None
        and mapped.get("solar_voltage_v") is not None
        and mapped.get("solar_current_a") is not None
    ):
        mapped["solar_power_w"] = round(
            mapped["solar_voltage_v"] * mapped["solar_current_a"], 2
        )
        derived_fields.append("solar_power_w")

    # EV Power = EV V * EV I if both are present
    if (
        mapped.get("ev_power_w") is None
        and mapped.get("ev_voltage_v") is not None
        and mapped.get("ev_current_a") is not None
    ):
        mapped["ev_power_w"] = round(
            mapped["ev_voltage_v"] * mapped["ev_current_a"], 2
        )
        derived_fields.append("ev_power_w")

    # Infer Solar Status ONLY if power/current clearly exists and status omitted
    if mapped.get("solar_status") is None and mapped.get("solar_power_w") is not None:
        mapped["solar_status"] = (
            "Generating" if mapped["solar_power_w"] > 1.0 else "Standby / Low Light"
        )
        derived_fields.append("solar_status")

    # Infer Battery Status ONLY from signed current if hardware omitted status
    if mapped.get("battery_status") is None and mapped.get("battery_current_a") is not None:
        curr = mapped["battery_current_a"]
        if curr > 0.08:
            mapped["battery_status"] = "Charging"
        elif curr < -0.08:
            mapped["battery_status"] = "Discharging"
        else:
            mapped["battery_status"] = "Idle"
        derived_fields.append("battery_status")

    # Estimate EV Charging ETA ONLY if real EV power > 5W and real target remaining Wh is provided
    if (
        mapped.get("ev_eta_minutes") is None
        and mapped.get("ev_power_w") is not None
        and mapped["ev_power_w"] > 5.0
        and mapped.get("ev_target_energy_wh") is not None
        and mapped["ev_target_energy_wh"] > 0
    ):
        eta_hours = mapped["ev_target_energy_wh"] / mapped["ev_power_w"]
        mapped["ev_eta_minutes"] = round(eta_hours * 60.0, 1)
        derived_fields.append("ev_eta_minutes")
        notes.append("Estimated EV charging time computed from hardware remaining energy and live EV power.")


def parse_json_payload(
    payload: Any,
    acquisition_type: str = "json_root",
    timestamp: Optional[datetime] = None,
) -> TelemetryReading:
    """Parse an arbitrary hardware JSON dict into a TelemetryReading."""
    now = timestamp or datetime.now()
    mapped: Dict[str, Any] = {}
    unmapped: Dict[str, Any] = {}
    devices: List[ConnectedDevice] = []
    derived_fields: List[str] = []
    notes: List[str] = []
    matched_count = 0

    if isinstance(payload, list):
        # Some ESP32 endpoints return just a list of connected devices
        devices = _extract_devices_from_list(payload)
        return TelemetryReading(
            timestamp=now,
            source_mode="live",
            acquisition_type=acquisition_type,
            connected_devices=devices,
            matched_field_count=1 if devices else 0,
        )

    if not isinstance(payload, dict):
        return TelemetryReading(
            timestamp=now,
            source_mode="live",
            acquisition_type=acquisition_type,
            notes=["Hardware returned JSON that is neither an object nor a list."],
        )

    flat = _flatten_json(payload)

    # First check for connected devices lists
    for key, val in flat.items():
        norm = _normalize_key(key.split(".")[-1])
        if norm in {_normalize_key(k) for k in DEVICE_LIST_KEYS} and isinstance(val, list):
            devices.extend(_extract_devices_from_list(val))
            matched_count += 1

    # Match scalar metrics
    for raw_key, raw_val in flat.items():
        if isinstance(raw_val, list):
            continue
        leaf_norm = _normalize_key(raw_key.split(".")[-1])
        full_norm = _normalize_key(raw_key)
        canonical = ALIAS_LOOKUP.get(full_norm) or ALIAS_LOOKUP.get(leaf_norm)
        if not canonical:
            unmapped[raw_key] = raw_val
            continue

        if canonical in {"solar_status", "battery_status", "battery_health", "ev_status"}:
            parsed_str = _normalize_status_text(raw_val)
            if parsed_str is not None and mapped.get(canonical) is None:
                mapped[canonical] = parsed_str
                matched_count += 1
        else:
            parsed_num = _parse_numeric_with_unit(raw_val, canonical)
            if parsed_num is not None and mapped.get(canonical) is None:
                mapped[canonical] = round(parsed_num, 3)
                matched_count += 1

    _finalize_derived_metrics(mapped, derived_fields, notes)

    return TelemetryReading(
        timestamp=now,
        source_mode="live",
        acquisition_type=acquisition_type,
        solar_voltage_v=mapped.get("solar_voltage_v"),
        solar_current_a=mapped.get("solar_current_a"),
        solar_power_w=mapped.get("solar_power_w"),
        solar_energy_wh=mapped.get("solar_energy_wh"),
        solar_status=mapped.get("solar_status"),
        battery_percentage=mapped.get("battery_percentage"),
        battery_voltage_v=mapped.get("battery_voltage_v"),
        battery_current_a=mapped.get("battery_current_a"),
        battery_status=mapped.get("battery_status"),
        battery_health=mapped.get("battery_health"),
        ev_status=mapped.get("ev_status"),
        ev_voltage_v=mapped.get("ev_voltage_v"),
        ev_current_a=mapped.get("ev_current_a"),
        ev_power_w=mapped.get("ev_power_w"),
        ev_progress_pct=mapped.get("ev_progress_pct"),
        ev_eta_minutes=mapped.get("ev_eta_minutes"),
        connected_devices=devices,
        derived_fields=derived_fields,
        unmapped_fields=unmapped,
        matched_field_count=matched_count,
        notes=notes,
    )


def parse_html_payload(
    html_text: str,
    acquisition_type: str = "html_parsed",
    timestamp: Optional[datetime] = None,
) -> TelemetryReading:
    """
    Inspect an HTML page served by the Wi-Fi module using BeautifulSoup
    and extract labeled sensor readings and connected device tables.
    """
    now = timestamp or datetime.now()
    mapped: Dict[str, Any] = {}
    unmapped: Dict[str, Any] = {}
    devices: List[ConnectedDevice] = []
    derived_fields: List[str] = []
    notes: List[str] = []
    matched_count = 0

    if BeautifulSoup is None:
        from html.parser import HTMLParser

        class _SimpleHTMLTableParser(HTMLParser):
            def __init__(self) -> None:
                super().__init__()
                self.in_ignored = False
                self.in_table = False
                self.in_row = False
                self.in_cell = False
                self.tables: List[List[List[str]]] = []
                self.cur_table: List[List[str]] = []
                self.cur_row: List[str] = []
                self.cur_cell: List[str] = []
                self.lines: List[str] = []
                self.cur_line: List[str] = []

            def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
                t = tag.lower()
                if t in {"script", "style", "noscript"}:
                    self.in_ignored = True
                elif t == "table":
                    self.in_table = True
                    self.cur_table = []
                elif t == "tr" and self.in_table:
                    self.in_row = True
                    self.cur_row = []
                elif t in {"td", "th"} and self.in_row:
                    self.in_cell = True
                    self.cur_cell = []
                for k, v in attrs:
                    if k.lower() == "id" and v:
                        self._pending_id = v

            def handle_endtag(self, tag: str) -> None:
                t = tag.lower()
                if t in {"script", "style", "noscript"}:
                    self.in_ignored = False
                elif t in {"td", "th"} and self.in_cell:
                    self.in_cell = False
                    self.cur_row.append("".join(self.cur_cell).strip())
                elif t == "tr" and self.in_row:
                    self.in_row = False
                    if self.cur_row:
                        self.cur_table.append(self.cur_row)
                elif t == "table" and self.in_table:
                    self.in_table = False
                    if self.cur_table:
                        self.tables.append(self.cur_table)
                elif t in {"p", "div", "li", "br", "h1", "h2", "h3", "h4"} and self.cur_line:
                    txt = "".join(self.cur_line).strip()
                    if txt:
                        self.lines.append(txt)
                    self.cur_line = []

            def handle_data(self, data: str) -> None:
                if self.in_ignored:
                    return
                if self.in_cell:
                    self.cur_cell.append(data)
                self.cur_line.append(data)

        hp = _SimpleHTMLTableParser()
        hp.feed(html_text)
        extracted_pairs: List[Tuple[str, str]] = []
        for tbl in hp.tables:
            if tbl:
                hdr_norms = [_normalize_key(h) for h in tbl[0]]
                has_dev = any(
                    h in {"ip", "ip_address", "mac", "mac_address", "device", "device_name", "hostname", "client"}
                    for h in hdr_norms
                )
                if has_dev and len(tbl) > 1:
                    for row in tbl[1:]:
                        row_dict = {(tbl[0][i] if i < len(tbl[0]) else f"col_{i}"): row[i] for i in range(len(row))}
                        devices.extend(_extract_devices_from_list([row_dict]))
                        matched_count += 1
                else:
                    for row in tbl:
                        if len(row) == 2 and row[0]:
                            extracted_pairs.append((row[0], row[1]))
        for line in hp.lines:
            if ":" in line:
                lbl, val = line.split(":", 1)
                if 2 <= len(lbl.strip()) <= 45 and 1 <= len(val.strip()) <= 60:
                    extracted_pairs.append((lbl.strip(), val.strip()))
    else:
        soup = BeautifulSoup(html_text, "html.parser")
        for tag in soup(["script", "style", "noscript"]):
            tag.decompose()

        extracted_pairs = []

        # 1. Inspect tables (both key-value tables and multi-column device tables)
        for table in soup.find_all("table"):
            rows = table.find_all("tr")
            if not rows:
                continue
            header_cells = [c.get_text(" ", strip=True) for c in rows[0].find_all(["th", "td"])]
            header_norms = [_normalize_key(h) for h in header_cells]
            has_device_headers = any(
                h in {"ip", "ip_address", "mac", "mac_address", "device", "device_name", "hostname", "client"}
                for h in header_norms
            )
            if has_device_headers and len(rows) > 1:
                for row in rows[1:]:
                    cols = [c.get_text(" ", strip=True) for c in row.find_all(["td", "th"])]
                    if not cols or all(not c for c in cols):
                        continue
                    row_dict = {
                        (header_cells[i] if i < len(header_cells) else f"col_{i}"): cols[i]
                        for i in range(len(cols))
                    }
                    devices.extend(_extract_devices_from_list([row_dict]))
                    matched_count += 1
            else:
                for row in rows:
                    cols = [c.get_text(" ", strip=True) for c in row.find_all(["th", "td"])]
                    if len(cols) == 2 and cols[0]:
                        extracted_pairs.append((cols[0], cols[1]))

        # 2. Definition lists <dl><dt>Label</dt><dd>Value</dd></dl>
        for dt in soup.find_all("dt"):
            dd = dt.find_next_sibling("dd")
            if dd:
                extracted_pairs.append((dt.get_text(" ", strip=True), dd.get_text(" ", strip=True)))

        # 3. Elements with meaningful IDs / classes
        for el in soup.find_all(attrs={"id": True}):
            el_id = str(el.get("id", "")).strip()
            el_text = el.get_text(" ", strip=True)
            if el_id and el_text and len(el_text) <= 60:
                extracted_pairs.append((el_id, el_text))

        # 4. Line-by-line "Label: Value" text extraction
        visible_lines = [line.strip() for line in soup.get_text("\n").splitlines() if line.strip()]
        for line in visible_lines:
            if ":" in line:
                parts = line.split(":", 1)
                lbl, val = parts[0].strip(), parts[1].strip()
                if 2 <= len(lbl) <= 45 and 1 <= len(val) <= 60:
                    extracted_pairs.append((lbl, val))

            # Detect standalone IPv4 rows mentioning connected client if no table existed
            ip_match = re.search(r"\b(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b", line)
            if ip_match and any(w in line.lower() for w in ["device", "client", "station", "connected", "esp", "phone", "laptop"]):
                devices.append(
                    ConnectedDevice(
                        name=line[:48],
                        ip=ip_match.group(0),
                        status="Connected",
                    )
                )

    for raw_label, raw_val in extracted_pairs:
        norm_label = _normalize_key(raw_label)
        canonical = ALIAS_LOOKUP.get(norm_label)
        if not canonical:
            if raw_label not in unmapped and len(unmapped) < 40:
                unmapped[raw_label] = raw_val
            continue

        if canonical in {"solar_status", "battery_status", "battery_health", "ev_status"}:
            parsed_str = _normalize_status_text(raw_val)
            if parsed_str is not None and mapped.get(canonical) is None:
                mapped[canonical] = parsed_str
                matched_count += 1
        else:
            parsed_num = _parse_numeric_with_unit(raw_val, canonical)
            if parsed_num is not None and mapped.get(canonical) is None:
                mapped[canonical] = round(parsed_num, 3)
                matched_count += 1

    _finalize_derived_metrics(mapped, derived_fields, notes)

    final_acq = acquisition_type if matched_count > 0 else "html_fallback"
    if matched_count == 0:
        notes.append(
            "Webpage was reachable, but no matching sensor labels or JSON endpoints were detected. "
            "If the page updates values via JavaScript or uses custom labels, inspect the raw HTML below "
            "and add your field names to FIELD_ALIASES in data_parser.py."
        )

    return TelemetryReading(
        timestamp=now,
        source_mode="live",
        acquisition_type=final_acq,
        solar_voltage_v=mapped.get("solar_voltage_v"),
        solar_current_a=mapped.get("solar_current_a"),
        solar_power_w=mapped.get("solar_power_w"),
        solar_energy_wh=mapped.get("solar_energy_wh"),
        solar_status=mapped.get("solar_status"),
        battery_percentage=mapped.get("battery_percentage"),
        battery_voltage_v=mapped.get("battery_voltage_v"),
        battery_current_a=mapped.get("battery_current_a"),
        battery_status=mapped.get("battery_status"),
        battery_health=mapped.get("battery_health"),
        ev_status=mapped.get("ev_status"),
        ev_voltage_v=mapped.get("ev_voltage_v"),
        ev_current_a=mapped.get("ev_current_a"),
        ev_power_w=mapped.get("ev_power_w"),
        ev_progress_pct=mapped.get("ev_progress_pct"),
        ev_eta_minutes=mapped.get("ev_eta_minutes"),
        connected_devices=devices,
        derived_fields=derived_fields,
        unmapped_fields=unmapped,
        matched_field_count=matched_count,
        notes=notes,
    )


class SimulatedHardwareGenerator:
    """
    Deterministic + smooth physics-inspired simulator strictly for DEMO MODE.
    Never used when connected to a real hardware IP address.
    """

    def __init__(self) -> None:
        self.tick = 0
        self.battery_soc = 64.2
        self.ev_soc = 42.0
        self.energy_wh = 318.4

    def next_reading(self) -> TelemetryReading:
        self.tick += 1
        phase = self.tick * 0.28

        # Simulated solar irradiance envelope (18V MPPT array up to ~180W)
        irradiance = max(0.25, 0.78 + 0.18 * math.sin(phase) + 0.06 * math.cos(phase * 1.7))
        solar_v = round(17.8 + 1.4 * irradiance + 0.15 * math.sin(phase * 2.1), 2)
        solar_i = round(8.6 * irradiance + 0.25 * math.cos(phase * 1.3), 2)
        solar_p = round(solar_v * solar_i, 1)
        self.energy_wh = round(self.energy_wh + (solar_p * 4.0 / 3600.0), 2)

        # Simulated EV charging state (cycles cleanly so animations can be observed)
        ev_active = (self.tick % 18) < 13
        if ev_active:
            ev_v = round(13.8 + 0.12 * math.sin(phase), 2)
            ev_i = round(5.2 + 0.4 * math.sin(phase * 0.7), 2)
            ev_p = round(ev_v * ev_i, 1)
            self.ev_soc = min(100.0, round(self.ev_soc + 0.15, 1))
            ev_status = "Charging Active"
            ev_eta = round(max(1.0, ((100.0 - self.ev_soc) / 100.0) * 95.0), 1)
        else:
            ev_v = 13.4
            ev_i = 0.0
            ev_p = 0.0
            ev_status = "Standby (Vehicle Idle)"
            ev_eta = None

        # Battery power balance: Solar generation minus EV draw
        net_power = solar_p - ev_p
        batt_v = round(12.6 + (self.battery_soc / 100.0) * 1.6, 2)
        batt_i = round(net_power / batt_v, 2)
        self.battery_soc = max(15.0, min(99.5, round(self.battery_soc + (batt_i * 0.015), 1)))

        if batt_i > 0.25:
            batt_status = "Charging"
        elif batt_i < -0.25:
            batt_status = "Discharging"
        else:
            batt_status = "Idle"

        devices = [
            ConnectedDevice(
                name="ESP32-Solar-Controller",
                ip="192.168.4.1",
                status="Access Point Host",
                mac="24:6F:28:A1:9C:04",
                rssi="-38 dBm",
                extra={"Firmware": "Demo-Sim v1.0"},
            ),
            ConnectedDevice(
                name="Student-Monitoring-Laptop",
                ip="192.168.4.2",
                status="Connected",
                mac="A8:5E:45:12:8B:F1",
                rssi="-44 dBm",
            ),
            ConnectedDevice(
                name="EV-BMS-Telemetry-Node",
                ip="192.168.4.3",
                status="Connected" if ev_active else "Idle",
                mac="DC:A6:32:77:09:E2",
                rssi="-56 dBm",
            ),
        ]

        return TelemetryReading(
            timestamp=datetime.now(),
            source_mode="demo",
            acquisition_type="demo_sim",
            solar_voltage_v=solar_v,
            solar_current_a=solar_i,
            solar_power_w=solar_p,
            solar_energy_wh=self.energy_wh,
            solar_status="MPPT Active" if solar_p > 15.0 else "Low Irradiance",
            battery_percentage=self.battery_soc,
            battery_voltage_v=batt_v,
            battery_current_a=batt_i,
            battery_status=batt_status,
            battery_health="Good (Simulated)",
            ev_status=ev_status,
            ev_voltage_v=ev_v,
            ev_current_a=ev_i,
            ev_power_w=ev_p,
            ev_progress_pct=self.ev_soc,
            ev_eta_minutes=ev_eta,
            connected_devices=devices,
            matched_field_count=16,
            notes=["SIMULATED DEMO DATA: Not connected to physical Wi-Fi hardware."],
        )
