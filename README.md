# Solar EV Charging System — Smart Monitoring Dashboard

An interactive Python + Streamlit Industrial IoT monitoring dashboard for the ECE college project **"Electric Vehicle Charging Using Solar Panel"**.

Connect directly to your ESP32 / Wi-Fi module over its local IP address (for example `192.168.4.1`) to discover its live telemetry format (JSON API or HTML webpage), parse actual sensor readings, and monitor Solar Panel, Battery, EV Charging, and Connected Devices in real time.

## Project Structure

- `app.py` — Main Streamlit dashboard UI, live polling fragment, and Plotly analytics charts.
- `device_client.py` — Private-network IPv4 validation (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`), HTTP endpoint discovery, and polling client.
- `data_parser.py` — Centralized `FIELD_ALIASES` hardware mapping, unit scaling (`mV`→`V`, `mA`→`A`, `kW`→`W`, `kWh`→`Wh`), BeautifulSoup HTML/table parser, and Demo Mode simulator.
- `styles.css` — Dark navy/charcoal Industrial IoT theme with CSS/SVG energy flow, battery fill, and EV charging animations.
- `requirements.txt` — Python package dependencies.
- `README.md` — Installation, execution, and hardware integration guide.

## Installation & Running Locally

1. **Create and activate a Python virtual environment** (Python 3.10+ recommended):

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate        # macOS / Linux
   # .venv\Scripts\activate         # Windows PowerShell
   ```

2. **Install dependencies**:

   ```bash
   pip install -r requirements.txt
   ```

3. **Run the Streamlit dashboard**:

   ```bash
   streamlit run app.py
   ```

4. Open the local URL shown in your terminal (typically `http://localhost:8501`).

## How to Connect Your Wi-Fi Module (ESP32 / ESP8266)

1. Power on your solar EV charging controller and its Wi-Fi module.
2. On your laptop, connect to the Wi-Fi network hosted by the module (or ensure both your laptop and ESP32 are on the same local router network).
3. Enter the module's IP address (for example `192.168.4.1`) in the **Wi-Fi Module IP Address** input box and click **Connect**.
4. On connect, the dashboard automatically:
   - Validates that the IP is a private local network address.
   - Fetches `http://<ip>/` and checks if it returns JSON.
   - If HTML is returned, inspects `<script>` tags for `fetch()`, `XMLHttpRequest`, or `EventSource` endpoints and probes common microcontroller paths (`/data`, `/status`, `/api/status`, `/readings`, etc.).
   - Falls back to parsing HTML tables, `<dl>` tags, element IDs, and `Label: Value` lines using BeautifulSoup.
5. **Customizing Field Names**:
   - After connecting, expand **Hardware Discovery & Raw Response Inspector** at the bottom of the dashboard to view any unmapped keys or raw HTML/JSON from your module.
   - Add your module's exact field names to `FIELD_ALIASES` at the top of `data_parser.py`.

## Demo Mode

If your hardware is not currently powered on, click **Demo Mode** in the top connection bar. Demo Mode is clearly labelled **SIMULATED DATA — DEMO MODE** and never mixes simulated values with live hardware sessions.
