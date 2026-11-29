"""
device_client.py
Private-network IP validation, HTTP endpoint discovery, and hardware polling
for the Solar EV Charging System dashboard.
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

import requests

from data_parser import TelemetryReading, parse_html_payload, parse_json_payload


# Safe candidate JSON endpoints frequently exposed by ESP32/ESP8266 projects.
# Only probed after checking the root webpage and any endpoints discovered inside its scripts.
FALLBACK_ENDPOINT_CANDIDATES = [
    "/data",
    "/status",
    "/api/status",
    "/api/data",
    "/readings",
    "/sensors",
    "/telemetry",
    "/json",
    "/values",
    "/devices",
]


@dataclass
class DiscoveryReport:
    base_url: str
    active_endpoint: str
    acquisition_type: str  # "json_root", "json_endpoint", "html_parsed", "html_fallback"
    http_status: int
    content_type: str
    discovered_script_urls: List[str] = field(default_factory=list)
    raw_preview: str = ""
    diagnostic_message: str = ""


@dataclass
class ConnectionResult:
    ok: bool
    reading: Optional[TelemetryReading] = None
    discovery: Optional[DiscoveryReport] = None
    error_message: str = ""


def validate_local_ip(raw_input: str) -> Tuple[bool, str, str]:
    """
    Validate user-entered IPv4 address (with optional port, e.g. 192.168.4.1 or 192.168.4.1:8080).
    Restricts connections strictly to private RFC 1918 LAN IPv4 addresses:
      - 10.0.0.0/8
      - 172.16.0.0/12
      - 192.168.0.0/16
    Blocks loopback, link-local metadata (169.254.0.0/16), multicast, and public IPs.
    Returns (is_valid, normalized_base_url, error_message).
    """
    if not raw_input or not raw_input.strip():
        return False, "", "Please enter the Wi-Fi module IP address (for example: 192.168.4.1)."

    cleaned = raw_input.strip()
    if "://" in cleaned:
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"}:
            return False, "", "Only HTTP/HTTPS local network addresses are supported."
        host_port = parsed.netloc
    else:
        host_port = cleaned.split("/", 1)[0]

    # Reject credentials or query injection in host field
    if "@" in host_port or " " in host_port:
        return False, "", "Invalid IP address format."

    if ":" in host_port:
        host_part, port_part = host_port.rsplit(":", 1)
        if not port_part.isdigit():
            return False, "", "Port must be a valid number between 1 and 65535."
        port_num = int(port_part)
        if port_num < 1 or port_num > 65535:
            return False, "", "Port must be between 1 and 65535."
        port_suffix = f":{port_num}"
    else:
        host_part = host_port
        port_suffix = ""

    try:
        ip_obj = ipaddress.ip_address(host_part)
    except ValueError:
        return (
            False,
            "",
            f"'{host_part}' is not a valid IPv4 address. Enter a local IP such as 192.168.4.1.",
        )

    if ip_obj.version != 4:
        return False, "", "Only IPv4 private network addresses are supported."

    if ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
        return (
            False,
            "",
            f"IP address {host_part} is blocked. Enter a private local network IP (192.168.x.x, 10.x.x.x, or 172.16-31.x.x).",
        )

    if not ip_obj.is_private:
        return (
            False,
            "",
            f"Public IP address {host_part} is not allowed. Connect only to a local Wi-Fi module IP (e.g. 192.168.4.1).",
        )

    scheme = "https" if cleaned.lower().startswith("https://") else "http"
    return True, f"{scheme}://{host_part}{port_suffix}", ""


def _is_same_target(candidate_url: str, base_url: str) -> bool:
    """Ensure discovered relative/absolute URLs stay strictly on the validated local module."""
    base_parsed = urlparse(base_url)
    cand_parsed = urlparse(candidate_url)
    return (
        cand_parsed.scheme in {"http", "https"}
        and cand_parsed.netloc == base_parsed.netloc
    )


def _extract_js_endpoints(html_text: str, base_url: str) -> List[str]:
    """
    Inspect HTML & <script> blocks for fetch(), XMLHttpRequest, jQuery, or EventSource
    calls that reveal how the module's webpage fetches live readings.
    """
    patterns = [
        r"""fetch\(\s*['"]([^'"]+)['"]""",
        r"""\.open\(\s*['"][A-Z]+['"]\s*,\s*['"]([^'"]+)['"]""",
        r"""\$\.(?:getJSON|get|ajax)\(\s*['"]([^'"]+)['"]""",
        r"""new\s+EventSource\(\s*['"]([^'"]+)['"]""",
        r"""url\s*:\s*['"](/[^'"]+)['"]""",
    ]
    found: List[str] = []
    seen = set()
    for pat in patterns:
        for match in re.findall(pat, html_text, flags=re.IGNORECASE):
            raw_ep = match.strip()
            if not raw_ep or raw_ep.startswith("javascript:") or raw_ep.startswith("data:"):
                continue
            resolved = urljoin(base_url + "/", raw_ep)
            if _is_same_target(resolved, base_url) and resolved not in seen:
                seen.add(resolved)
                found.append(resolved)
    return found


def _safe_http_get(
    url: str,
    base_url: str,
    timeout: Tuple[float, float] = (3.0, 4.0),
) -> requests.Response:
    """Perform a single bounded HTTP GET without following redirects off the local device."""
    resp = requests.get(
        url,
        timeout=timeout,
        allow_redirects=False,
        headers={"Accept": "application/json, text/html, */*;q=0.8"},
    )
    if resp.is_redirect or resp.status_code in {301, 302, 303, 307, 308}:
        loc = resp.headers.get("Location", "")
        if loc:
            next_url = urljoin(url, loc)
            if _is_same_target(next_url, base_url):
                resp = requests.get(
                    next_url,
                    timeout=timeout,
                    allow_redirects=False,
                    headers={"Accept": "application/json, text/html, */*;q=0.8"},
                )
    return resp


def _try_parse_json_response(resp: requests.Response) -> Tuple[bool, Any]:
    content_type = resp.headers.get("Content-Type", "").lower()
    text = resp.text.strip()
    if not text:
        return False, None
    looks_json = (
        "application/json" in content_type
        or text.startswith("{")
        or text.startswith("[")
    )
    if not looks_json:
        return False, None
    try:
        return True, resp.json()
    except ValueError:
        return False, None


def discover_and_connect(raw_ip: str) -> ConnectionResult:
    """
    Validate IP, reach the Wi-Fi module, inspect its root response and scripts,
    identify whether data comes from JSON or HTML, and fetch the initial reading.
    """
    valid, base_url, err = validate_local_ip(raw_ip)
    if not valid:
        return ConnectionResult(ok=False, error_message=err)

    try:
        root_resp = _safe_http_get(f"{base_url}/", base_url)
    except requests.exceptions.ConnectTimeout:
        return ConnectionResult(
            ok=False,
            error_message=(
                f"Connection timed out while reaching {base_url}. "
                "Verify that your computer is connected to the Wi-Fi module's network and the module is powered on."
            ),
        )
    except requests.exceptions.ReadTimeout:
        return ConnectionResult(
            ok=False,
            error_message=f"The device at {base_url} accepted the connection but took too long to respond.",
        )
    except requests.exceptions.ConnectionError:
        return ConnectionResult(
            ok=False,
            error_message=(
                f"Could not connect to {base_url}. Make sure you are on the same local/AP Wi-Fi network as the ESP32 module."
            ),
        )
    except requests.exceptions.RequestException as exc:
        return ConnectionResult(ok=False, error_message=f"Network error: {exc}")

    if root_resp.status_code >= 400:
        return ConnectionResult(
            ok=False,
            error_message=f"Device responded with HTTP {root_resp.status_code} at {base_url}/.",
        )

    content_type = root_resp.headers.get("Content-Type", "unknown")
    is_json, json_data = _try_parse_json_response(root_resp)

    # Case 1: Root URL directly returns JSON
    if is_json:
        reading = parse_json_payload(json_data, acquisition_type="json_root", timestamp=datetime.now())
        report = DiscoveryReport(
            base_url=base_url,
            active_endpoint=f"{base_url}/",
            acquisition_type="json_root",
            http_status=root_resp.status_code,
            content_type=content_type,
            raw_preview=root_resp.text[:2500],
            diagnostic_message=(
                f"Root URL returned structured JSON ({reading.matched_field_count} mapped metrics/devices)."
            ),
        )
        return ConnectionResult(ok=True, reading=reading, discovery=report)

    # Case 2: Root URL returns HTML; inspect <script> blocks for JSON endpoints
    html_text = root_resp.text
    js_endpoints = _extract_js_endpoints(html_text, base_url)

    candidate_urls: List[str] = list(js_endpoints)
    for suffix in FALLBACK_ENDPOINT_CANDIDATES:
        candidate = f"{base_url}{suffix}"
        if candidate not in candidate_urls:
            candidate_urls.append(candidate)

    best_json_result: Optional[Tuple[str, TelemetryReading, requests.Response]] = None
    for cand_url in candidate_urls:
        try:
            cand_resp = _safe_http_get(cand_url, base_url, timeout=(2.0, 2.5))
            if cand_resp.status_code != 200:
                continue
            cand_is_json, cand_json = _try_parse_json_response(cand_resp)
            if cand_is_json:
                parsed_cand = parse_json_payload(
                    cand_json,
                    acquisition_type="json_endpoint",
                    timestamp=datetime.now(),
                )
                # Prefer an endpoint with matched telemetry fields, or keep first valid JSON object
                if parsed_cand.matched_field_count > 0:
                    best_json_result = (cand_url, parsed_cand, cand_resp)
                    break
                if best_json_result is None:
                    best_json_result = (cand_url, parsed_cand, cand_resp)
        except requests.exceptions.RequestException:
            continue

    if best_json_result is not None:
        ep_url, ep_reading, ep_resp = best_json_result
        report = DiscoveryReport(
            base_url=base_url,
            active_endpoint=ep_url,
            acquisition_type="json_endpoint",
            http_status=ep_resp.status_code,
            content_type=ep_resp.headers.get("Content-Type", "application/json"),
            discovered_script_urls=js_endpoints,
            raw_preview=ep_resp.text[:2500],
            diagnostic_message=(
                f"Discovered JSON telemetry endpoint at {ep_url} "
                f"({ep_reading.matched_field_count} mapped fields)."
            ),
        )
        return ConnectionResult(ok=True, reading=ep_reading, discovery=report)

    # Case 3: Parse the HTML webpage itself via BeautifulSoup
    html_reading = parse_html_payload(
        html_text,
        acquisition_type="html_parsed",
        timestamp=datetime.now(),
    )
    diag = (
        f"Parsed {html_reading.matched_field_count} field(s) directly from HTML at {base_url}/."
        if html_reading.matched_field_count > 0
        else (
            f"Connected to {base_url}/ (HTTP {root_resp.status_code}), but no JSON API or "
            "recognized sensor labels were found in the HTML."
        )
    )
    report = DiscoveryReport(
        base_url=base_url,
        active_endpoint=f"{base_url}/",
        acquisition_type=html_reading.acquisition_type,
        http_status=root_resp.status_code,
        content_type=content_type,
        discovered_script_urls=js_endpoints,
        raw_preview=html_text[:2500],
        diagnostic_message=diag,
    )
    return ConnectionResult(ok=True, reading=html_reading, discovery=report)


def poll_device(discovery: DiscoveryReport) -> ConnectionResult:
    """
    Fetch a fresh reading from the already-discovered endpoint without
    re-running full endpoint probing on every 3–5 second refresh cycle.
    """
    try:
        resp = _safe_http_get(discovery.active_endpoint, discovery.base_url, timeout=(2.5, 3.5))
    except requests.exceptions.Timeout:
        return ConnectionResult(
            ok=False,
            error_message=f"Polling timeout from {discovery.active_endpoint}.",
        )
    except requests.exceptions.ConnectionError:
        return ConnectionResult(
            ok=False,
            error_message=f"Device disconnected or unreachable at {discovery.active_endpoint}.",
        )
    except requests.exceptions.RequestException as exc:
        return ConnectionResult(ok=False, error_message=f"Polling error: {exc}")

    if resp.status_code >= 400:
        return ConnectionResult(
            ok=False,
            error_message=f"Device returned HTTP {resp.status_code} during polling.",
        )

    is_json, json_data = _try_parse_json_response(resp)
    if is_json:
        reading = parse_json_payload(
            json_data,
            acquisition_type=discovery.acquisition_type,
            timestamp=datetime.now(),
        )
    else:
        reading = parse_html_payload(
            resp.text,
            acquisition_type=discovery.acquisition_type,
            timestamp=datetime.now(),
        )

    updated_report = DiscoveryReport(
        base_url=discovery.base_url,
        active_endpoint=discovery.active_endpoint,
        acquisition_type=reading.acquisition_type,
        http_status=resp.status_code,
        content_type=resp.headers.get("Content-Type", discovery.content_type),
        discovered_script_urls=discovery.discovered_script_urls,
        raw_preview=resp.text[:2500],
        diagnostic_message=discovery.diagnostic_message,
    )
    return ConnectionResult(ok=True, reading=reading, discovery=updated_report)
