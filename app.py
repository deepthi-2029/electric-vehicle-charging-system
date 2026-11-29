"""
app.py
Solar EV Charging System — Smart Monitoring Dashboard
Run locally with:
    streamlit run app.py
"""

from __future__ import annotations

import html
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
import plotly.graph_objects as go
import streamlit as st

from data_parser import SimulatedHardwareGenerator, TelemetryReading
from device_client import DiscoveryReport, discover_and_connect, poll_device


st.set_page_config(
    page_title="Solar EV Charging System",
    page_icon="⚡",
    layout="wide",
    initial_sidebar_state="collapsed",
)


def load_styles() -> None:
    css_path = Path(__file__).parent / "styles.css"
    if css_path.exists():
        st.markdown(f"<style>{css_path.read_text(encoding='utf-8')}</style>", unsafe_allow_html=True)


def init_state() -> None:
    defaults: Dict[str, Any] = {
        "mode": "disconnected",  # "disconnected" | "live" | "demo"
        "ip_input": "192.168.4.1",
        "discovery": None,
        "latest_reading": None,
        "last_fetch_time": None,
        "last_error": "",
        "consecutive_failures": 0,
        "refresh_interval_sec": 4,
        "history": [],
        "sim_generator": SimulatedHardwareGenerator(),
    }
    for key, val in defaults.items():
        if key not in st.session_state:
            st.session_state[key] = val


def append_history(reading: TelemetryReading) -> None:
    entry = {
        "timestamp": reading.timestamp,
        "battery_percentage": reading.battery_percentage,
        "solar_voltage_v": reading.solar_voltage_v,
        "solar_current_a": reading.solar_current_a,
        "solar_power_w": reading.solar_power_w,
        "ev_power_w": reading.ev_power_w,
    }
    st.session_state.history.append(entry)
    # Keep last 300 samples in memory for smooth responsive plotting
    if len(st.session_state.history) > 300:
        st.session_state.history = st.session_state.history[-300:]


def reset_session_data() -> None:
    st.session_state.history = []
    st.session_state.latest_reading = None
    st.session_state.last_fetch_time = None
    st.session_state.consecutive_failures = 0


def connect_live(ip_str: str) -> None:
    st.session_state.last_error = ""
    with st.spinner(f"Connecting to Wi-Fi module at {ip_str} and discovering telemetry..."):
        res = discover_and_connect(ip_str)
    if not res.ok or res.reading is None or res.discovery is None:
        st.session_state.last_error = res.error_message or "Unable to connect to device."
        return
    # Switch cleanly to live hardware mode and clear any prior simulated history
    reset_session_data()
    st.session_state.mode = "live"
    st.session_state.discovery = res.discovery
    st.session_state.latest_reading = res.reading
    st.session_state.last_fetch_time = res.reading.timestamp
    append_history(res.reading)


def start_demo_mode() -> None:
    reset_session_data()
    st.session_state.last_error = ""
    st.session_state.discovery = None
    st.session_state.sim_generator = SimulatedHardwareGenerator()
    st.session_state.mode = "demo"
    reading = st.session_state.sim_generator.next_reading()
    st.session_state.latest_reading = reading
    st.session_state.last_fetch_time = reading.timestamp
    append_history(reading)


def disconnect_all() -> None:
    st.session_state.mode = "disconnected"
    st.session_state.discovery = None
    st.session_state.last_error = ""
    st.session_state.consecutive_failures = 0


def fetch_once() -> None:
    mode = st.session_state.mode
    if mode == "demo":
        reading = st.session_state.sim_generator.next_reading()
        st.session_state.latest_reading = reading
        st.session_state.last_fetch_time = reading.timestamp
        st.session_state.last_error = ""
        append_history(reading)
    elif mode == "live" and st.session_state.discovery is not None:
        res = poll_device(st.session_state.discovery)
        if res.ok and res.reading is not None:
            st.session_state.latest_reading = res.reading
            st.session_state.discovery = res.discovery
            st.session_state.last_fetch_time = res.reading.timestamp
            st.session_state.last_error = ""
            st.session_state.consecutive_failures = 0
            append_history(res.reading)
        else:
            st.session_state.consecutive_failures += 1
            st.session_state.last_error = res.error_message or "Failed to read data from module."


def fmt_metric(val: Optional[float], unit: str, decimals: int = 2) -> str:
    if val is None:
        return '<span class="metric-na">Not Provided by Hardware</span>'
    formatted = f"{val:.{decimals}f}"
    return f'{html.escape(formatted)}<span class="metric-unit">{html.escape(unit)}</span>'


def fmt_energy(wh_val: Optional[float]) -> str:
    if wh_val is None:
        return '<span class="metric-na">Not Provided by Hardware</span>'
    if wh_val >= 1000.0:
        return f'{wh_val / 1000.0:.2f}<span class="metric-unit">kWh</span>'
    return f'{wh_val:.1f}<span class="metric-unit">Wh</span>'


def fmt_eta(minutes: Optional[float]) -> str:
    if minutes is None:
        return '<span class="metric-na">Not Provided by Hardware</span>'
    if minutes >= 60.0:
        hrs = int(minutes // 60)
        rem = int(round(minutes % 60))
        return f'{hrs}h {rem:02d}m'
    return f'{int(round(minutes))}<span class="metric-unit">min</span>'


def fmt_text(val: Optional[str], fallback: str = "Not Provided by Hardware") -> str:
    if val is None or not str(val).strip():
        return f'<span class="metric-na">{html.escape(fallback)}</span>'
    return html.escape(str(val))


def is_solar_active(reading: Optional[TelemetryReading]) -> bool:
    if reading is None:
        return False
    if reading.solar_power_w is not None and reading.solar_power_w > 1.5:
        return True
    if reading.solar_current_a is not None and reading.solar_current_a > 0.1:
        return True
    if reading.solar_status:
        st_low = reading.solar_status.lower()
        return any(k in st_low for k in ("charg", "activ", "generat", "mppt", "on"))
    return False


def get_battery_visual_state(reading: Optional[TelemetryReading]) -> str:
    if reading is None:
        return "unknown"
    status = (reading.battery_status or "").lower()
    if "discharg" in status:
        return "discharging"
    if "charg" in status:
        return "charging"
    if "idle" in status or "full" in status or "standby" in status:
        return "idle"
    if reading.battery_current_a is not None:
        if reading.battery_current_a > 0.1:
            return "charging"
        if reading.battery_current_a < -0.1:
            return "discharging"
        return "idle"
    if reading.battery_percentage is not None:
        return "idle"
    return "unknown"


def is_ev_charging_active(reading: Optional[TelemetryReading]) -> bool:
    if reading is None:
        return False
    if reading.ev_status:
        st_low = reading.ev_status.lower()
        if any(neg in st_low for neg in ("idle", "standby", "stop", "disconnect", "off", "not")):
            return False
        if any(pos in st_low for pos in ("charg", "activ", "supply", "on", "connect")):
            return True
    if reading.ev_power_w is not None and reading.ev_power_w > 2.0:
        return True
    if reading.ev_current_a is not None and reading.ev_current_a > 0.2:
        return True
    return False


def render_solar_card(reading: Optional[TelemetryReading]) -> str:
    active = is_solar_active(reading)
    status_label = html.escape(reading.solar_status) if (reading and reading.solar_status) else (
        "Generating" if active else "Not Provided"
    )
    status_cls = "state-solar" if active else "state-idle"
    sun_cls = "sun-rays-active" if active else ""
    flow_cls = "flow-line-active" if active else ""
    flow_stroke = "#facc15" if active else "#334155"
    panel_glow = "rgba(250, 204, 21, 0.22)" if active else "rgba(51, 65, 85, 0.2)"

    svg = f"""
    <svg width="100%" height="114" viewBox="0 0 320 114" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Solar panel energy flow diagram">
      <g class="{sun_cls}">
        <circle cx="44" cy="36" r="15" fill="#f59e0b" fill-opacity="0.9"/>
        <circle cx="44" cy="36" r="23" stroke="#facc15" stroke-opacity="{0.55 if active else 0.18}" stroke-width="2" stroke-dasharray="4 4"/>
      </g>
      <path d="M68 46 L108 58" stroke="#facc15" stroke-opacity="{0.75 if active else 0.2}" stroke-width="2" class="{flow_cls}"/>
      <g transform="translate(108, 28)">
        <polygon points="14,6 96,6 108,58 2,58" fill="#0f2942" stroke="{flow_stroke}" stroke-width="2"/>
        <line x1="36" y1="6" x2="29" y2="58" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5"/>
        <line x1="58" y1="6" x2="55" y2="58" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5"/>
        <line x1="78" y1="6" x2="82" y2="58" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5"/>
        <line x1="10" y1="24" x2="100" y2="24" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5"/>
        <line x1="6" y1="41" x2="104" y2="41" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5"/>
        <rect x="47" y="58" width="14" height="16" fill="#334155"/>
        <rect x="34" y="74" width="40" height="5" rx="2" fill="#475569"/>
      </g>
      <path d="M222 57 H296" stroke="{flow_stroke}" stroke-width="3" stroke-linecap="round" class="{flow_cls}"/>
      <polygon points="294,51 306,57 294,63" fill="{flow_stroke}"/>
      <circle cx="262" cy="57" r="14" fill="{panel_glow}" opacity="{0.9 if active else 0.35}"/>
      <text x="262" y="42" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="Plus Jakarta Sans, sans-serif">DC Bus</text>
    </svg>
    """

    v_html = fmt_metric(reading.solar_voltage_v if reading else None, "V")
    i_html = fmt_metric(reading.solar_current_a if reading else None, "A")
    p_html = fmt_metric(reading.solar_power_w if reading else None, "W", 1)
    e_html = fmt_energy(reading.solar_energy_wh if reading else None)

    return f"""
    <div class="iot-card">
      <div class="card-header">
        <div class="card-title-group">
          <div class="card-icon icon-solar">☀</div>
          <div>
            <div class="card-title">Solar Panel Monitoring</div>
            <div class="card-sub">Photovoltaic Array Telemetry</div>
          </div>
        </div>
        <div class="state-text {status_cls}">{status_label}</div>
      </div>
      <div class="visual-stage">{svg}</div>
      <div class="metric-grid">
        <div class="metric-item">
          <div class="metric-label">Solar Voltage</div>
          <div class="metric-value">{v_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Solar Current</div>
          <div class="metric-value">{i_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Power Generation</div>
          <div class="metric-value">{p_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Energy Generated</div>
          <div class="metric-value">{e_html}</div>
        </div>
      </div>
    </div>
    """


def render_battery_card(reading: Optional[TelemetryReading]) -> str:
    b_state = get_battery_visual_state(reading)
    pct = reading.battery_percentage if reading else None
    fill_width = max(0.0, min(100.0, pct)) if pct is not None else 0.0

    fill_class_map = {
        "charging": "battery-fill-charging",
        "discharging": "battery-fill-discharging",
        "idle": "battery-fill-idle",
        "unknown": "battery-fill-unknown",
    }
    state_label_map = {
        "charging": ("Charging", "state-active"),
        "discharging": ("Discharging", "state-warn"),
        "idle": ("Idle / Float", "state-cyan"),
        "unknown": ("Not Provided", "state-idle"),
    }
    raw_status = reading.battery_status if (reading and reading.battery_status) else state_label_map[b_state][0]
    state_cls = state_label_map[b_state][1]
    pct_display = f"{pct:.1f}%" if pct is not None else "N/A"
    fill_cls = fill_class_map[b_state]

    v_html = fmt_metric(reading.battery_voltage_v if reading else None, "V")
    i_html = fmt_metric(reading.battery_current_a if reading else None, "A")
    health_html = fmt_text(reading.battery_health if reading else None)
    status_html = fmt_text(raw_status)

    return f"""
    <div class="iot-card">
      <div class="card-header">
        <div class="card-title-group">
          <div class="card-icon icon-battery">🔋</div>
          <div>
            <div class="card-title">Battery Monitoring</div>
            <div class="card-sub">Energy Storage Pack</div>
          </div>
        </div>
        <div class="state-text {state_cls}">{html.escape(str(raw_status))}</div>
      </div>
      <div class="visual-stage">
        <div class="battery-shell-wrap">
          <div class="battery-body" role="img" aria-label="Battery charge level {html.escape(pct_display)}">
            <div class="battery-fill {fill_cls}" style="width: {fill_width:.1f}%;"></div>
            <div class="battery-cap"></div>
          </div>
          <div class="battery-readout">
            <div class="battery-pct-big">{html.escape(pct_display)}</div>
            <div class="card-sub">State: <span class="{state_cls}">{html.escape(str(raw_status))}</span></div>
          </div>
        </div>
      </div>
      <div class="metric-grid">
        <div class="metric-item">
          <div class="metric-label">Battery Voltage</div>
          <div class="metric-value">{v_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Battery Current</div>
          <div class="metric-value">{i_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Charge Mode</div>
          <div class="metric-value" style="font-size: 0.98rem;">{status_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Battery Health</div>
          <div class="metric-value" style="font-size: 0.98rem;">{health_html}</div>
        </div>
      </div>
    </div>
    """


def render_ev_card(reading: Optional[TelemetryReading]) -> str:
    ev_active = is_ev_charging_active(reading)
    ev_status_txt = (
        reading.ev_status
        if (reading and reading.ev_status)
        else ("Charging Active" if ev_active else "Not Provided")
    )
    status_cls = "state-cyan" if ev_active else "state-idle"
    cable_cls = "ev-cable-active" if ev_active else ""
    cable_color = "#06b6d4" if ev_active else "#334155"
    bolt_opacity = "1" if ev_active else "0.25"

    svg = f"""
    <svg width="100%" height="114" viewBox="0 0 320 114" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Electric vehicle charging station illustration">
      <rect x="16" y="24" width="38" height="68" rx="6" fill="#0f2942" stroke="{cable_color}" stroke-width="2"/>
      <rect x="23" y="33" width="24" height="14" rx="2" fill="#070b14" stroke="#38bdf8" stroke-opacity="0.5"/>
      <path d="M37 54 L31 64 H37 L33 74" stroke="#22c55e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity="{bolt_opacity}"/>
      <path d="M54 62 C82 62, 82 78, 114 78" stroke="{cable_color}" stroke-width="3" stroke-linecap="round" class="{cable_cls}"/>
      <g transform="translate(114, 34)">
        <path d="M18 32 L40 12 H112 L138 30 L166 34 C174 35, 178 41, 178 48 V56 H8 V40 C8 35, 12 33, 18 32 Z" fill="#13233d" stroke="{cable_color}" stroke-width="2"/>
        <path d="M46 16 H106 L126 30 H32 L46 16 Z" fill="#0b1628"/>
        <circle cx="44" cy="58" r="12" fill="#070b14" stroke="#64748b" stroke-width="3"/>
        <circle cx="44" cy="58" r="4" fill="{cable_color}"/>
        <circle cx="142" cy="58" r="12" fill="#070b14" stroke="#64748b" stroke-width="3"/>
        <circle cx="142" cy="58" r="4" fill="{cable_color}"/>
      </g>
    </svg>
    """

    v_html = fmt_metric(reading.ev_voltage_v if reading else None, "V")
    i_html = fmt_metric(reading.ev_current_a if reading else None, "A")
    p_html = fmt_metric(reading.ev_power_w if reading else None, "W", 1)
    prog_html = fmt_metric(reading.ev_progress_pct if reading else None, "%", 1)
    eta_html = fmt_eta(reading.ev_eta_minutes if reading else None)

    return f"""
    <div class="iot-card">
      <div class="card-header">
        <div class="card-title-group">
          <div class="card-icon icon-ev">⚡</div>
          <div>
            <div class="card-title">EV Charging Information</div>
            <div class="card-sub">Vehicle Supply &amp; Output</div>
          </div>
        </div>
        <div class="state-text {status_cls}">{html.escape(str(ev_status_txt))}</div>
      </div>
      <div class="visual-stage">{svg}</div>
      <div class="metric-grid">
        <div class="metric-item">
          <div class="metric-label">Charging Voltage</div>
          <div class="metric-value">{v_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Charging Current</div>
          <div class="metric-value">{i_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Power to EV</div>
          <div class="metric-value">{p_html}</div>
        </div>
        <div class="metric-item">
          <div class="metric-label">Progress / Est. Time</div>
          <div class="metric-value" style="font-size: 1.02rem;">{prog_html} <span style="color:#64748b;font-weight:400;">·</span> {eta_html}</div>
        </div>
      </div>
    </div>
    """


def render_devices_section(reading: Optional[TelemetryReading]) -> None:
    st.markdown("### Connected Device Information")
    if reading is None:
        st.info("Connect to your Wi-Fi module or enable Demo Mode to inspect connected station devices.")
        return

    devices = reading.connected_devices
    if not devices:
        st.info("No connected device list was provided by the Wi-Fi module in the current response.")
        return

    rows_html = []
    for dev in devices:
        extra_bits = ", ".join(f"{k}: {v}" for k, v in dev.extra.items())
        detail_parts = [p for p in [dev.mac, dev.rssi, extra_bits] if p]
        details_str = " · ".join(detail_parts) if detail_parts else "Not Provided"
        status_lower = dev.status.lower()
        st_cls = "state-active" if any(w in status_lower for w in ("connect", "active", "host", "online")) else "state-idle"
        rows_html.append(
            f"<tr>"
            f"<td><strong>{html.escape(dev.name)}</strong></td>"
            f"<td class='mono-num'>{html.escape(dev.ip)}</td>"
            f"<td class='{st_cls}'>{html.escape(dev.status)}</td>"
            f"<td class='mono-num' style='color:#94a3b8;font-size:0.8rem;'>{html.escape(details_str)}</td>"
            f"</tr>"
        )

    table_html = f"""
    <div class="iot-card" style="padding:0.9rem 1.1rem;">
      <table class="device-table">
        <thead>
          <tr>
            <th>Device Name / Identifier</th>
            <th>IP Address</th>
            <th>Connection Status</th>
            <th>Hardware Details (MAC / RSSI / Extra)</th>
          </tr>
        </thead>
        <tbody>
          {''.join(rows_html)}
        </tbody>
      </table>
    </div>
    """
    st.markdown(table_html, unsafe_allow_html=True)


def build_plotly_chart(
    df: pd.DataFrame,
    y_col: str,
    title: str,
    unit: str,
    color: str,
    y_range: Optional[List[float]] = None,
) -> Optional[go.Figure]:
    series = df[["timestamp", y_col]].dropna()
    if len(series) < 2:
        return None

    fig = go.Figure()
    fig.add_trace(
        go.Scatter(
            x=series["timestamp"],
            y=series[y_col],
            mode="lines+markers",
            line=dict(color=color, width=2.4),
            marker=dict(size=5, color=color),
            fill="tozeroy",
            fillcolor="rgba(6, 182, 212, 0.08)" if color == "#06b6d4" else (
                "rgba(34, 197, 94, 0.08)" if color == "#22c55e" else "rgba(245, 158, 11, 0.08)"
            ),
            hovertemplate=f"%{{x|%H:%M:%S}}<br><b>%{{y:.2f}} {unit}</b><extra></extra>",
        )
    )
    fig.update_layout(
        title=dict(text=f"{title} ({unit})", font=dict(size=14, color="#f1f5f9")),
        paper_bgcolor="#0f172a",
        plot_bgcolor="#090f1d",
        font=dict(color="#94a3b8", family="JetBrains Mono, monospace", size=11),
        margin=dict(l=46, r=18, t=42, b=36),
        height=275,
        xaxis=dict(
            gridcolor="rgba(148,163,184,0.1)",
            zeroline=False,
            tickformat="%H:%M:%S",
        ),
        yaxis=dict(
            gridcolor="rgba(148,163,184,0.1)",
            zeroline=False,
            range=y_range,
        ),
        showlegend=False,
    )
    return fig


def render_analytics_section() -> None:
    st.markdown("### Live Session Telemetry Analytics")
    history = st.session_state.history
    if len(history) < 2:
        st.info(
            "Collecting session readings in memory. At least 2 live samples are required before plotting time-series charts."
        )
        return

    df = pd.DataFrame(history)
    charts_spec = [
        ("battery_percentage", "Battery Percentage Over Time", "%", "#22c55e", [0, 105]),
        ("solar_voltage_v", "Solar Voltage Over Time", "V", "#facc15", None),
        ("solar_current_a", "Solar Current Over Time", "A", "#f59e0b", None),
        ("solar_power_w", "Solar Power Generation Over Time", "W", "#eab308", None),
        ("ev_power_w", "EV Charging Power Over Time", "W", "#06b6d4", None),
    ]

    row1 = st.columns(2)
    row2 = st.columns(2)
    row3 = st.columns(1)
    slots = [row1[0], row1[1], row2[0], row2[1], row3[0]]

    for slot, (col_name, title, unit, color, y_range) in zip(slots, charts_spec):
        with slot:
            fig = build_plotly_chart(df, col_name, title, unit, color, y_range)
            if fig is None:
                st.caption(f"{title}: Waiting for at least 2 valid hardware readings for `{col_name}`.")
            else:
                st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})


def render_discovery_inspector() -> None:
    discovery: Optional[DiscoveryReport] = st.session_state.discovery
    reading: Optional[TelemetryReading] = st.session_state.latest_reading
    if st.session_state.mode != "live" or discovery is None:
        return

    with st.expander("Hardware Discovery & Raw Response Inspector", expanded=(discovery.acquisition_type == "html_fallback")):
        st.write(f"**Active Endpoint:** `{discovery.active_endpoint}`")
        st.write(f"**Acquisition Mode:** `{discovery.acquisition_type}` · HTTP `{discovery.http_status}` · `{discovery.content_type}`")
        st.write(f"**Discovery Summary:** {discovery.diagnostic_message}")

        if discovery.discovered_script_urls:
            st.write("**Discovered Script Endpoints:**", ", ".join(f"`{u}`" for u in discovery.discovered_script_urls))

        if reading and reading.notes:
            for note in reading.notes:
                st.warning(note)

        if reading and reading.unmapped_fields:
            st.write("**Unmapped Hardware Fields Found (Add to `FIELD_ALIASES` in `data_parser.py` if needed):**")
            st.json(reading.unmapped_fields)

        if discovery.raw_preview:
            st.write("**Raw Hardware Response Preview (First 2,500 chars):**")
            st.code(discovery.raw_preview, language="json" if "json" in discovery.acquisition_type else "html")


def render_dashboard_body() -> None:
    mode = st.session_state.mode
    reading: Optional[TelemetryReading] = st.session_state.latest_reading

    if mode == "demo":
        st.markdown(
            """
            <div class="demo-banner">
              <div><strong>SIMULATED DATA — DEMO MODE</strong> · Displaying synthetic solar, battery, and EV telemetry for demonstration only.</div>
              <div class="mono-num">Connect a real Wi-Fi module IP above to monitor live hardware</div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    if st.session_state.last_error:
        st.error(st.session_state.last_error)

    # Top 3 Monitoring Cards
    col_solar, col_batt, col_ev = st.columns(3, gap="medium")
    with col_solar:
        st.markdown(render_solar_card(reading), unsafe_allow_html=True)
    with col_batt:
        st.markdown(render_battery_card(reading), unsafe_allow_html=True)
    with col_ev:
        st.markdown(render_ev_card(reading), unsafe_allow_html=True)

    st.markdown("<div style='height:1.1rem;'></div>", unsafe_allow_html=True)
    render_devices_section(reading)

    st.markdown("<div style='height:1.1rem;'></div>", unsafe_allow_html=True)
    render_analytics_section()

    render_discovery_inspector()


def render_header_and_connection_panel() -> None:
    mode = st.session_state.mode
    last_ts: Optional[datetime] = st.session_state.last_fetch_time
    ts_str = last_ts.strftime("%Y-%m-%d %H:%M:%S") if last_ts else "Never"

    if mode == "live":
        if st.session_state.consecutive_failures > 0:
            dot_cls = "status-dot-error"
            status_text = f"Connection Interrupted ({st.session_state.consecutive_failures} retry failures)"
        else:
            dot_cls = "status-dot-live"
            ep = st.session_state.discovery.base_url if st.session_state.discovery else st.session_state.ip_input
            status_text = f"Connected — Live Hardware ({html.escape(ep)})"
    elif mode == "demo":
        dot_cls = "status-dot-demo"
        status_text = "Connected — Demo Mode (Simulated)"
    else:
        dot_cls = "status-dot-offline"
        status_text = "Disconnected"

    st.markdown(
        f"""
        <div class="hero-header">
          <div>
            <h1 class="hero-title">Solar EV Charging System</h1>
            <p class="hero-subtitle">Electric Vehicle Charging Using Solar Panel · Industrial IoT Telemetry Console</p>
          </div>
          <div class="status-row">
            <span class="status-indicator">
              <span class="status-dot {dot_cls}"></span>
              <span>{status_text}</span>
            </span>
            <span style="color:#475569;">|</span>
            <span>Last Successful Fetch: <strong class="mono-num">{html.escape(ts_str)}</strong></span>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )

    with st.container(border=True):
        c1, c2, c3, c4, c5, c6 = st.columns([2.4, 1.0, 1.0, 1.15, 1.25, 1.1], vertical_alignment="bottom")
        with c1:
            ip_val = st.text_input(
                "Wi-Fi Module IP Address (Local Network)",
                value=st.session_state.ip_input,
                placeholder="e.g. 192.168.4.1",
                help="Enter your ESP32/Wi-Fi module private LAN IP address (192.168.x.x, 10.x.x.x, or 172.16-31.x.x).",
            )
            st.session_state.ip_input = ip_val
        with c2:
            if st.button("Connect", type="primary", use_container_width=True):
                connect_live(ip_val)
                st.rerun()
        with c3:
            if st.button("Disconnect", use_container_width=True, disabled=(mode == "disconnected")):
                disconnect_all()
                st.rerun()
        with c4:
            demo_label = "Exit Demo" if mode == "demo" else "Demo Mode"
            if st.button(demo_label, use_container_width=True):
                if mode == "demo":
                    disconnect_all()
                else:
                    start_demo_mode()
                st.rerun()
        with c5:
            interval_options = {"3 seconds": 3, "4 seconds": 4, "5 seconds": 5, "10 seconds": 10, "Manual Only": 0}
            current_label = next(
                (lbl for lbl, sec in interval_options.items() if sec == st.session_state.refresh_interval_sec),
                "4 seconds",
            )
            chosen_label = st.selectbox(
                "Auto-Refresh",
                options=list(interval_options.keys()),
                index=list(interval_options.keys()).index(current_label),
            )
            st.session_state.refresh_interval_sec = interval_options[chosen_label]
        with c6:
            if st.button("Refresh Now", use_container_width=True, disabled=(mode == "disconnected")):
                with st.spinner("Fetching readings..."):
                    fetch_once()
                st.rerun()


def main() -> None:
    load_styles()
    init_state()
    render_header_and_connection_panel()

    mode = st.session_state.mode
    interval_sec = st.session_state.refresh_interval_sec
    run_every = interval_sec if (mode in {"live", "demo"} and interval_sec > 0) else None

    if hasattr(st, "fragment"):
        @st.fragment(run_every=run_every)
        def live_monitor_fragment() -> None:
            if st.session_state.mode in {"live", "demo"} and run_every is not None:
                fetch_once()
            render_dashboard_body()

        live_monitor_fragment()
    else:
        render_dashboard_body()


if __name__ == "__main__":
    main()
