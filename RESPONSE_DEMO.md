# Lahore response demo

## Forecast

Open **Rainfall Forecast** and choose **Run forecast now**. The default 16:00 PKT
campus scenario applies 60 mm uniformly over two hours, assumes CN 90 and follows
one extra hour of drainage. The clock is simulated. This is a hypothetical PMD
bulletin, with no live alert subscription. The campus rectangle is illustrative.
The first result can use coarser terrain while the final grid computes.

The versioned source is public/data/fis/alerts.json. ForecastRun.tsx validates
the first usable demo entry. Bounds are [west, south, east, north] in WGS84.
A future adapter needs authoritative issue and validity timestamps, zone-aware
onset, provenance, units, authentication, expiry and cancellation handling before
accepting live observations. Never store restricted credentials in the public site.

## River

Draw the first corner on the bank to flood or explicitly select left or right
looking downstream. The source sits on valid land cells adjacent to the mapped
channel. If the rectangle misses the shore the demo uses the closest eligible
shore cell within 650 m and shows its offset. The opposite bank and channel are
masked. The hydraulic solver determines subsequent movement. This does not model
erosion, levee failure mechanics or a calibrated river hydrograph.

## Road check

In Urban or Riverine Flooding, pause playback, open **Rescue route** and select
**Start**, then click the origin and destination on the map. Select **Damage**
and click a road to simulate a closure. The route recalculates on a time change.
Damage reports last for the current panel session. The original path is gray,
wet links are red, damage is orange and the candidate is teal. No candidate
means the local graph could not connect the selected junctions using dry links.

The demo fetches the existing OSM traffic tiles built during deployment,
observes one-way links and samples polylines at intervals of at most seven metres.
The 1 cm exclusion is a demo rule. Sampling can miss hazards. Junction snapping
allows 125 m of unchecked access at each end. The 4.5 km limit applies to straight
line endpoint separation. Search covers the endpoint tile rectangle plus one
tile on each side. No turn restrictions, road inspections or vehicle clearances
are available. Nearby cameras are ranked by distance, without a sightline test.
Synthetic views and preview rain cannot establish passability. Use authorized
feeds and field confirmation before any operational assessment. No dispatch is sent.
