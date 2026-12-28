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

## Susceptibility baseline

The Susceptibility tab consumes the published EI-5 predictions from
[M. Waleed (2026), GFSM v1](https://doi.org/10.5281/zenodo.20568218)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
See [Waleed et al., Scientific Data](https://doi.org/10.1038/s41597-026-08338-1).
The authors used XGBoost and nine environmental predictors with Aqueduct
baseline five-year modelled flood labels. No model is retrained in the portal.

To reproduce the Pages layer from the project root with Python 3.11 or newer,
run `python -m pip install rasterio pillow numpy`, then
`python scripts/preprocessing/build_gfsm.py`. The regional archive is temporary.
The build checks its published MD5, reads georeferencing from the TIFFs and
reprojects classes by nearest neighbour to a 30 projected metre Web Mercator
grid, clipping to the project district boundary. The output PNG and metadata
are in public/data/gfsm. CI caches them by input and script content. A local
build without these assets explicitly reports an unavailable layer.

The percentages count classified display cell centres in the district and in
the first demo alert rectangle, which includes areas around the campus.
They are neither surveyed area estimates nor event probabilities. Zero is
masked and excluded. Classes 1 through 5 represent consecutive 0.2-wide
susceptibility intervals. No continuous scores are reconstructed. Use the
map to select sites for inspection. The storm solver, camera depths and
routing checks never substitute these classes for measurements. Before
operational use, evaluate against independent local flood outlines, surveyed
depths and road inspections across held-out events and neighbourhoods.

## Navigation and city display

Overview includes Susceptibility. Forecast includes the PMD example.
Flooding switches between Urban and Riverine. Response includes Departments
and Cameras. The selector above the left panel changes the current view.
The legend starts closed. Use Map options for traffic, Orange Line and map styles.

Orange Line is a schematic based on station points in the
[PITB tender](https://pitb.gov.pk/system/files/Tender%20Doc-WiFi-%28DC-15%29-25-Mar-24.pdf#page=78).
Chauburji is approximate. Straight segments, shuttle movements, platform and deck
dimensions are illustrative. The central section is drawn without a viaduct.
The layer flattens display terrain only. It supplies no flood protection,
timetable or route connectivity. Ambient traffic runs independently of the model.

Each synthetic camera uses a different preset sector. The cone is illustrative
and does not model obstruction or verify a camera installation. A manual damage
report adds barricades to synthetic views covering that point. The rescue panel
can also reconstruct a report or a sampled wet point on the direct route even
when no fixed camera covers it. These scenes cannot confirm the hazard or the
condition of an alternative route. No graphics are composited on external feeds.

## Using the map without WebGL 2

The portal switches to a north-up 2D map if WebGL 2 cannot start or the
graphics context is lost. Open the portal with `?map=2d` to bypass 3D on
a slower device. Map options also offers **Switch to 2D** for the current
session. Reload the normal URL to try 3D again.

Both modes use the same Web Mercator storm grids, depth and hazard thresholds,
and local rain and breach solver. The 2D view draws the district, generalised
WorldCover built-up areas, waterways, and OSM roads from the portal. The
traffic preparation step builds the road overview and junction tiles. Street
and satellite backgrounds need an external tile connection. The 2D view omits
3D structures, animated traffic, trains, individual agents and street photos.

City playback holds up to six decoded storm frames and two peak grids in
its caches. The simulation clock waits for the two frames needed for a blend.
If a download fails, click **Retry**. Pause before checking a demonstration
route. Rain streaks, surface highlights and road widths are illustrative.
This remains an uncalibrated demonstration for training only.
