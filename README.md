# DrawMapPhone2

DrawMap for phones and tablets: https://geomaticsllc.github.io/DrawMapPhone2/?data=maine

It is the [DrawMapWeb2 web page](https://github.com/geomaticsLLC/DrawMapWeb2) made for touch screens. It draws the
same layers, except the lakes, rivers and small streams, with the same `DrawMap_LinesAndPoints.cfg` settings (symbols, fill colors, Find, Route).
The point symbols (`LAYERn_SYMBOL_TYPE`) are `DOT`, `SQUARE`, `TRIANGLE`, `DIAMOND`, `CROSS` and `STAR`.

Points, lines and polygons can be colored by the value of a .DBF field, with single values or with
ranges of numbers:

```
LAYER3_COLOR_FIELD=PARTY
LAYER3_COLOR_VALUES=D:BLUE:Democrat, R:RED:Republican, I:GREEN:Independent

LAYER1_COLOR_FIELD=ELEV
LAYER1_COLOR_RANGES=0-100:BLUE, 100-500:GREEN, 500+:RED
```

All the rules are in the [DrawMapWeb2 README](https://github.com/geomaticsLLC/DrawMapWeb2#colors-by-value-color_field).

## Using it

| To do this | Do this |
|---|---|
| Move the map | Drag it with one finger. |
| Zoom | Spread two fingers to zoom in, pinch them to zoom out; double-tap to zoom in; or use **+** and **−**. |
| Show the whole map | **Full** |
| Read the map scale | The scale box at the lower right, for example `1" = 4,990 ft`, or `1" = 2.5 mi` above 5,280 ft: the ground distance to one inch of screen. `LAYERn_MAX_SCALE` and `_MIN_SCALE` use the same scale, always in feet (miles × 5,280). |
| Go back to the last view | **◀ Prev** (and **Next ▶**). |
| Show where you are | **Tools ▾** → **Show my location**, or the round button with the target symbol at the lower right (above the scale box): the map centers on your location with a blue dot, zooming in to street level if the map is zoomed far out. The pale circle around the dot shows how accurate the location is. The browser asks once whether the page may use your location; the location stays on the phone. If you are outside the map's area, the map is not moved. Tap the button again to update. |
| Keep the map on you as you move | **Tools ▾** → **Follow my location**: every few seconds the map centers on your location, at the scale on the screen. The round button is blue while it follows. Dragging the map, or going to another place, pauses it (the button turns pale); tap the round button to follow again. Zooming does not pause it. Choose **Follow my location** again to stop. The screen stays on while following if the phone allows it; following stops while the phone is locked or another app is in front, and goes on when you come back. |
| See a feature's record | **ID**, then tap near a road or a point, or anywhere inside a polygon. **Close** keeps ID on for the next tap; **Cancel** in the record box, or tapping **ID** again, stops it. You can still drag the map in ID mode. |
| Fastest route | **Tools ▾** → **Route** → **Start-Stop**, then tap the start and the stop. The route is drawn and its streets are listed in miles; the next tap starts another route, and every route found is listed. **Multi-Stop**: tap the start, then each stop; each stop adds a leg, listed after a line with the running total, and **Done** finishes the route. **Export to Google**, under the list, opens the route as Google Maps driving directions. **End** turns the tool off; **✕** removes the route. |
| Where you can drive in a given time | **Tools ▾** → **Show** → **Area within time limit**: tap a starting point, then type minutes of driving, for example `5, 10, 15`; the roads you can reach in each time are shaded. **Area by time rings**: tap a starting point, then tick 5 to 10 and/or 10 to 15 minutes; only the roads you first reach in that time are shaded. Both list the miles of road, and another tap replaces the area. **End** stops the tool; **✕** removes the area. |
| Go to a latitude and longitude | **Tools ▾** → **Find** → **Lat-Lon…**, type them and tap **Go to**: the map centers there with a yellow dot. Latitude up to 45 and longitude 65 to 72 west (the minus sign may be left out). **Remove dot** in the same box removes it. |
| Copy a latitude and longitude | **Tools ▾** → **Show** → **Lat-Lon**, then tap a spot on the map: its latitude and longitude (for example `43.657012, -70.258134`) show at the top of the map and are copied, ready to paste into **Find** → **Lat-Lon…** or Google Maps, and the spot gets the yellow dot. It stays on for the next tap; **Cancel** in that box ends it. |
| Measure distances | **Tools ▾** → **Measure** → **Distance**, then tap the points one after another. Each segment shows its bearing and distance, for example `Segment 1, N 45.7388 E, 1,089 ft (0.21 mi.)`, and the running total. A **+** crosshair marks the middle of the map: drag the map to put it on the next spot, and a pale green box shows the bearing and distance to it and the total with it. **Done** finishes the measurement and leaves it on the map; the next tap starts a new one. **End** turns it off. |
| Elevation profile | With a contour layer (a layer with `LAYERn_INDEX_FIELD`, such as the Biddeford 2 ft contours in the Maine map; zoom in closer than 1" = 300 ft to see them), Distance has a **Profile** button under **End**. It shows the heights along the line in a panel at the bottom of the map, read where the line crosses the contours: the lowest and highest point, the climb, the descent and the steepest slope (over 20 ft or more). A finger on the chart shows the height there and a red dot on the map line; a dashed stretch crosses the same contour twice. **Save CSV…** downloads the points. |
| Measure an area | **Tools ▾** → **Measure** → **Area by polygon**, then tap the corners. The area is shaded, and its perimeter and area are shown in feet, square feet, acres and square miles; the pale green box shows them with the crosshair as the next corner. **Done** finishes the area; **End** turns it off. |
| Open Google Maps here | **Tools ▾** → **Show** → **Google Map**: Google Maps opens at the center of the map, at about the same scale. |
| Elevation | With a contour layer (such as the Biddeford 2 ft contours in the Maine map): **Tools ▾** → **Show** → **Elevation**, then tap a spot. Its height, worked out from the nearest contours around it, shows at the top of the map, for example `about 41.3 ft (between the 40 and 42 ft contours)`; a yellow dot marks the spot. It works at any zoom, also when the contours are not drawn. Outside the contours the height is not known. It stays on for the next tap; **Cancel** in that box ends it. |
| Street View | **Tools ▾** → **Show** → **Street View**, then tap a street: Google Street View opens (in a new tab, or the Google Maps app) at the point on the street nearest the tap. It stays on for the next tap (it has a check mark in the list); choose it again to stop. A tap away from every street says so in the status bar. Some browsers (Safari on the iPhone) hold the new tab back, because finding the street takes a moment after the tap; then an **Open Street View** button shows under the prompt, and tapping it opens Street View there. Only that point is sent to Google. |
| Turn a layer off or on | Tap its row in the legend (the check box shows whether it is drawn). ID ignores layers that are off. |
| Which layer is on top | The legend lists the layers in the reverse order they are drawn: the layer on top of the Legend list is drawn last, topmost, and the layer at the bottom of the Legend list is drawn first, bottommost. The order is set with `LAYER_ORDER_BOTTOM_TO_TOP` in the CFG, whatever the LAYERn numbers. To change it on the phone, hold a layer's row in the legend and drag it up or down: a black line shows where it will go, and the layer moves there when you lift your finger. The phone remembers it; drag it back to undo. See the DrawMapWeb2 README. |
| Hide the legend | Tap **LEGEND** (the title row, with its small arrow): the legend folds away to that row. Tap it again to open it. The phone remembers it. |
| Shorten the legend | Tap the small arrow left of a layer's name: its list of colors is hidden and only the name shows, while the layer stays on the map. Tap it again to show the list. The phone remembers it. |
| Layers shown only when zoomed in | A layer with `LAYERn_MAX_SCALE` (or `_MIN_SCALE`) in the CFG is drawn only at those scales; outside them its name in the legend is gray, and ID and MapTips skip it. See the DrawMapWeb2 README. |
| Get a new version | When a new version is published, a yellow bar at the top says **A new version of DrawMap (YYYYMMDD:HH) is ready**: tap **Reload** to load it, or **Later**. |
| See which version you have | **Tools ▾** → **How to use DrawMap Phone**: the last line gives the date and hour it was published (`YYYYMMDD:HH`), for example `20261220:08`; a second release in the same hour ends in `.1`, the next in `.2`. If it is earlier than the latest release, reload the page. (The computer versions show theirs with the `V` key.) |
| Help | **Tools ▾** → **How to use DrawMap Phone** (the last entry in the list). Its last line gives the version. |

- Find a street (**Tools ▾** → **Find** → **Street…**): type a street name, or part of one, and tap **Find**. One match zooms straight to it; several are listed, and a tap on a row zooms there. The
  street is highlighted in yellow until the next Find.
- Find an intersection (**Tools ▾** → **Find** → **Intersection…**): type two street names separated by `&`, for example
  `MAIN ST & ELM`, to zoom to where they meet. One name lists every intersection on that street.
- Find an address (**Tools ▾** → **Find** → **Address…**): type a house number and street, for example `25 MAIN ST`, with a comma and the
  town if needed. A red dot marks the number on the street.
- Bookmarks (**Tools ▾** → **Bookmarks**): **New…** saves the current map view under a name, and **Mark Here** saves it under the next number and marks the center of the map with that number; tap a name
  later to zoom back to it, or tap **✕** then **Delete?** to delete it. Bookmarks are kept between sessions, so they are still there the next time
  you open the page on the same phone and browser.
- Markups (**Tools ▾** → **Markups…**): your own points and lines, each with a text, drawn on the map in
  magenta. **New…** asks Point or Line and the text; then tap the spot (a line: tap its points, then **Done**).
  The latitude, longitude and map scale are saved with it. Tap a markup in the list to go back to it at that
  scale; **Delete** removes the one picked. Markups are kept in this browser on this phone.
- Copying a location from Google Maps: in the Google Maps app, touch and hold the spot. A pin
  drops and its latitude and longitude (for example `43.49260, -70.45340`) appear in the search
  box at the top; tap them in the panel below to copy them. On a computer, right-click the spot
  instead and click the first line of the menu. Then in DrawMapPhone2 tap **Tools ▾** → **Find** → **Lat-Lon…**, paste into **Latitude** and tap **Go to**: the map centers on that spot at its
  current scale. (Google's **Share** link does not hold the location, so copy the numbers.)

The toolbar is one row of joined buttons, 32 pixels high: Full, +, −, ◀ Prev, Next ▶, ID and **Tools ▾** (on narrow
phones Prev and Next show only their arrows). **Tools ▾** is blue while one of its tools is on. Tools lists, in groups separated by lines: Measure ▸; Find ▸, Show ▸,
Route ▸; MapTips ▸ (only when a layer has MapTips), Bookmarks, Markups; Show my location, Follow my location; and the help. Measure ▸ holds Distance and Area by polygon. Show ▸ holds Lat-Lon, Elevation, Google Map, Street View, Area within time limit and Area by time rings (the phone has no Counts within a box). Choosing a tool turns the other tools off; zooming, moving the map, Prev, Next, Show my location, Follow my location, Google Map and Bookmarks do not. A tool that is on (for example Start-Stop, Distance, Street View or Follow my location) has a check mark in the list; the ID button is blue while ID is on.

Street names are shown along the roads, in black, when you zoom in to 500 feet to the inch on
the screen or closer. To keep the map readable, labels go on the longest straight stretches, overlapping
labels are left out, and a name is not repeated within about 3 inches. The layer settings are
`LAYERn_LABEL_FIELDS` (for example `StreetName,Suffix`, joined with spaces) and
`LAYERn_LABEL_SCALE` (feet to the inch: 500 for Maine, default 200), as in the DrawMapWeb2 web page.
`LAYERn_LABEL_POSITION=ON_INDEX` puts contour numbers in the index contours instead, in the line's
color with a gap in the line (`ON_LINE`: in every line; `ABOVE`: the default).
`LAYERn_HIGHLIGHT` (for example `302+:ORANGE:Over 300 ft`) draws a see-through band under the lines
whose value is in its ranges, as in the DrawMapWeb2 web page.

MapTips (`LAYERn_MAPTIP`): on a computer the box with a feature's fields shows when the mouse rests
on it; the phone has no mouse, so a tap shows it. With no tool on, tap a road or a
point of a layer with MapTips, or anywhere inside a flood zone or conserved area: a small box shows the fields, for example `MAIN ST`. Its text is small (72% of the other text), so the box covers little of the map; a long text goes on over more lines. A finger is not as
exact as a mouse, so a tap reaches at least 4 mm on the screen (or 10 feet on the ground, if that is farther). It goes at
the next touch or when the map moves; a double-tap still zooms in. **Tools ▾ → MapTips** (there only
when a layer has `LAYERn_MAPTIP`) lists those layers with a check mark for each one that is on, and
**All On** and **All Off**; the speech bubble after the check box in the legend does the same (gold: on,
white with a red slash: off). The choice is kept in the phone's browser, one set per data set. The
settings are in the [DrawMapWeb2 README](https://github.com/geomaticsLLC/DrawMapWeb2#maptips-maptip).

Route and the two time areas use the road network file (`ME_E911ROADS.rgraph`, about 31 MB) built by the Windows DrawMap.
It is downloaded the first time one of them is chosen, not when the map opens.

The phone has no keyboard, so it has no keyboard shortcuts and no **Shortcuts…** entry in its Tools list.
The computer versions (DrawMapPC2 and DrawMapWeb2) have both: see
[Keyboard shortcuts](https://github.com/geomaticsLLC/DrawMapWeb2#keyboard-shortcuts) in the DrawMapWeb2 README.

Bookmarks, markups, the layers turned off or folded in the legend and the last map view are kept in the phone's
browser, one set per data set. The map opens where you left it. They are not shared with the
computer version or with other phones.

Shape files in UTM, Web Mercator, or State Plane (Transverse Mercator, for example
NAD_1983_StatePlane_Maine_West_FIPS_1802_Feet) are drawn; the projection is read from the .PRJ file.

## Flood zones and conserved lands

The Maine map has the FEMA flood zones (LAYER11) and the conserved lands (LAYER12) of the whole state, with the same colors, order and MapTips as
DrawMapPC2 and DrawMapWeb2. They lie under all the other layers. Tap a layer's check box in the legend to turn it off.
The flood zones are a general picture, not an official flood determination: use the FEMA map for that.

## Data

This site has no map data of its own. `?data=maine` reads the files published with the DrawMapWeb2
page (`DrawMapWeb2/data/maine/`; this site's `data/maine/files.json`, written by
`tools\make-manifest.ps1`, lists them with their addresses there), so both sites always show the
same data: update the data there only, then run `tools\make-manifest.ps1` here. The phone downloads the .shp files (218 MB for Maine, about 100 MB as
GitHub sends them compressed), so Wi-Fi is better than a cellular connection the first time. The .shx files are not used.

The map shows as soon as the small layers are read (about 6 MB). The layers with a .shp file over 8 MB (the roads, the flood zones, the conserved lands and the
Biddeford contours) follow one after the other while the map can already be used: the status bar says `loading...` for them,
and Elevation and Profile turn on when the contours are there. A tool that needs such a layer (**Find** → **Street…** or **Address…**) waits
for it. These big layers must lie inside the area of the small ones, which sets the full map view.

The browser keeps the .shp files, so a later visit does not download them again unless they have changed (`files.json` has a
hash of each). Clearing the browser's data for the site, or a phone short of space, removes them; they are then downloaded again.

ID and MapTips read only the one record they need from the .dbf file, but the first search with Find → Street, Intersection or Address reads the whole .dbf file of its layer (about 73 MB for the roads,
23 MB for the intersections). The
street names for the labels come from a small names file, `ME_E911ROADS.labels` (about 0.8 MB),
written by the Windows DrawMap, so the roads .dbf file is not downloaded to draw the labels.

The one file kept here is `data/maine/DrawMap_LinesAndPoints.txt`: it wins over the DrawMapWeb2 copy,
so the phone's settings can differ from the web page's. Like that copy it has a commented-out stub
line (starting with an apostrophe) for each newer setting, for every layer, for example
`'LAYER1_MAPTIP_FORMAT={RD1} & {RD2}`, `'LAYER1_MIN_SCALE=` and `'LAYER1_MAX_SCALE=`; they change
nothing until the apostrophe is removed and a value filled in. The phone has no Counts within a box,
so it reads the `COUNT_GROUP` and `COUNT_SUM` stubs but does not use them. After changing the file,
run `tools\make-manifest.ps1` and publish.

Phones cannot open folders. On a computer, **Open Folder…** on the start page opens your own folder of Shape files
as in the DrawMapWeb2 web page.

## Testing on this computer

```
powershell -ExecutionPolicy Bypass -File tools\devserver.ps1 -Port 8768
```

Then open http://localhost:8768/?data=maine. The test server serves the sample data from
`..\DrawMapWeb2\data` at `/DrawMapWeb2/data/`, as GitHub Pages does. In Edge or Chrome, press F12 and turn
on the device toolbar (Ctrl+Shift+M) to see a phone-sized screen.

After changing a .js or .css file, run `tools\set-version.ps1` so phones load the new files instead
of the old ones. It also writes the date and hour of publishing, which the page shows at the end of the help.
