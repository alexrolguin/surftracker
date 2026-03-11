# Surf Tracker

Real-time surf conditions for beaches — swell, wind, and wave data to help you decide if it's worth heading out.

## Features

- **Live conditions**: Wave height, swell height, swell period, swell direction
- **Wind data**: Speed and direction (critical for surf quality)
- **Surf quality indicator**: Quick "Good to go" / "Fair" / "Not ideal" assessment
- **Hourly forecast**: See how conditions change throughout the day
- **Multiple beaches**: California, Hawaii, and East Coast spots pre-loaded

## Data source

Uses the free [Open-Meteo](https://open-meteo.com/) APIs:
- **Marine API** — wave height, swell height/period/direction
- **Weather API** — wind speed and direction

No API key required.

## Run locally

**Important:** Use the included server (it proxies API requests to avoid CORS):

```bash
python3 server.py
```

Then open **http://localhost:3333**

## Adding beaches

Edit the `<select>` in `index.html` and add options with `value="latitude,longitude"`. You can find coordinates for any spot via Google Maps or similar.
