#!/usr/bin/env python3
"""
Surf Tracker server with API proxy.
Serves the app and proxies Open-Meteo requests to avoid CORS issues.
"""
import http.server
import json
import urllib.request
import urllib.error
from urllib.parse import urlparse, parse_qs

PORT = 3333
MARINE_API = "https://marine-api.open-meteo.com/v1/marine"
WEATHER_API = "https://api.open-meteo.com/v1/forecast"


def fetch_url(url):
    req = urllib.request.Request(url, headers={"User-Agent": "SurfTracker/1.0"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode())


class SurfTrackerHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=".", **kwargs)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/conditions":
            self.handle_conditions(parsed.query)
            return
        super().do_GET()

    def handle_conditions(self, query):
        params = parse_qs(query)
        lat = params.get("lat", [None])[0]
        lon = params.get("lon", [None])[0]
        past_days = params.get("past_days", [None])[0]
        if not lat or not lon:
            self.send_error(400, "Missing lat or lon")
            return
        try:
            lat, lon = float(lat), float(lon)
        except ValueError:
            self.send_error(400, "Invalid lat or lon")
            return
        try:
            past_days = int(past_days) if past_days else 30
            past_days = max(1, min(30, past_days))
        except (ValueError, TypeError):
            past_days = 30

        base = f"latitude={lat}&longitude={lon}&timezone=auto"
        marine_url = f"{MARINE_API}?{base}&current=wave_height,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period&hourly=wave_height,swell_wave_height,swell_wave_period,swell_wave_direction&daily=wave_height_max,swell_wave_height_max,swell_wave_period_max&past_days={past_days}&forecast_days=2&cell_selection=nearest"
        weather_url = f"{WEATHER_API}?{base}&current=wind_speed_10m,wind_direction_10m&hourly=wind_speed_10m,wind_direction_10m&daily=wind_speed_10m_max&past_days={past_days}&forecast_days=2"

        try:
            marine = fetch_url(marine_url)
            weather = fetch_url(weather_url)
        except urllib.error.HTTPError as e:
            self.send_error(502, f"Upstream API error: {e.code}")
            return
        except Exception as e:
            self.send_error(502, str(e))
            return

        if marine.get("error"):
            self.send_error(502, marine.get("reason", "Marine API error"))
            return
        if weather.get("error"):
            self.send_error(502, weather.get("reason", "Weather API error"))
            return

        body = json.dumps({"marine": marine, "weather": weather}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(body))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with http.server.HTTPServer(("", PORT), SurfTrackerHandler) as httpd:
        print(f"Surf Tracker running at http://localhost:{PORT}")
        print("(Using local API proxy — no CORS issues)")
        httpd.serve_forever()
