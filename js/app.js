// app.js - DrawMap in the browser: draws the Shape file layers named in DrawMap_LinesAndPoints.cfg
// (LAYER1 on top), each with its own symbol, with the same tools as the desktop DrawMap.
//
// The map is a simple equirectangular view: longitude is scaled by cos(middle latitude) so one
// degree east and one degree north have about the same length on screen.  Zoom 1 shows the whole
// search box; each Zoom In doubles the scale.  The view center (centerLon, centerLat) is drawn at
// the center of the map.  All map drawing is in device pixels (CSS pixels x devicePixelRatio).
// The map image is drawn by a Web Worker (worker.js), OVERSCAN of the map size larger on every
// side, so dragging shows real map at the edges; the old image is shown moved/scaled meanwhile.

import { parseConfig, CONFIG_FILE_NAME, cssColor, parseSuffixCsv, applySuffix, fullToSuffix, inScaleRange } from './config.js?v=67';
import { pickFolder, folderFromFileList, storedFolder, canPickFolder, readText, findShapeFile, sampleFolder } from './sources.js?v=67';
import { geodeticDistance, geodeticAzimuth, quadrantBearing } from './geo.js?v=67';
import { polygonAreaSqMeters, areaText, parseLatLon, MAX_LAT, MIN_WEST, MAX_WEST } from './areatools.js?v=67';

const MARGIN_MM = 6;
const MAX_ZOOM = 2 ** 20;
const MIN_ZOOM = 2 ** -10;
const PAN_FRACTION = 0.25;          // Each pan click moves the view by this part of the map size.
const HIGHLIGHT_MS = 2000;
const OVERSCAN = 0.5;
const SCALEBAR_MAX_MM = 40;
const NORTH_ARROW_MM = 14;
const FEET_PER_MILE = 5280;
const MEASURE_PROMPT = 'Distance: tap the points one after another.  Done finishes a line; End stops Distance.';
const AREA_PROMPT = 'Area by polygon: tap the corners.  Done finishes the area; End stops Area by polygon.';
const MEASURE_DONE_PROMPT = 'Distance: tap to start a new line, or End to stop.';
const AREA_DONE_PROMPT = 'Area by polygon: tap to start a new area, or End to stop.';
const ZOOM_PROMPT_1 = 'Drag a box over the area to show.  Tap Window again to stop.';
const ZOOM_PROMPT_2 = 'Drag to the opposite corner and let go.';
const DRAG_PROMPT = 'Drag the map with one finger.';
const ID_PROMPT = 'Tap near a symbol to see its record (tap ID again to stop)';
const DOUBLE_TAP_MS = 350;          // Two taps this close in time (and DOUBLE_TAP_MM in place) zoom in.
const DOUBLE_TAP_MM = 8;
const HELP_TEXT =
  'Move the map: drag it with one finger.\n' +
  'Zoom: pinch with two fingers, double-tap to zoom in, or use + and −.\n' +
  'Full: shows the whole map again.\n' +
  'Window: drag a box over the area to zoom to it.\n' +
  'Drag: turns the other tools off, so a finger on the map only moves it; tap Drag again to stop.\n' +
  '◀ Prev and Next ▶: go back to the last map view, and forward again.\n' +
  'Show my location (in Tools, or the round button at the lower right): centers the map on where you are, with a blue dot; the pale circle shows how accurate it is.  ' +
  'The browser asks once whether this page may use your location.  Tap it again to update.\n' +
  'Follow my location (in Tools): keeps the map centered on you as you move, at the scale on the screen.  Dragging the map (or going to another place) pauses it; ' +
  'tap the round button to follow again.  Zooming does not pause it.  Choose it again to stop.  ' +
  'The screen stays on if the phone allows it; following stops while the phone is locked or another app is in front.\n' +
  'Tools ▾ opens a list (Measure, Find, Show, Route and MapTips open their own entries below them):\n' +
  '  ID: then tap near a road or a point, or inside a polygon, to see its record.  Close keeps ID on for the next tap; Cancel (or choosing ID again) stops it.\n' +
  '  Measure > Distance: tap the points one after another; the distances are listed in feet and miles.  ' +
  'A + crosshair marks the middle of the map: drag the map to put it on the next spot, and the green box shows the distance and bearing to it.  ' +
  'Done finishes a line (the next tap starts a new one); finished lines stay on the map and are listed as Line 1, Line 2 ...  End stops Distance and removes them.  ' +
  'With a contour layer, Profile (under End) shows the heights along the line, read where it crosses the contours, in a panel at the bottom: ' +
  'the lowest and highest point, the climb, the descent and the steepest slope (over 20 ft or more).  A finger on the chart shows the height there and a red dot on the map line; ' +
  'a dashed stretch crosses the same contour twice (the hilltop or hollow between is not known).  Save CSV downloads the points.\n' +
  '  Measure > Area by polygon: tap the corners of an area; it is shaded and its perimeter and area are shown in feet, square feet, acres and square miles.  ' +
  'The green box shows them with the crosshair as the next corner.  Done finishes the area; finished areas stay, listed as Area 1, Area 2 ...  End stops it and removes them.\n' +
  '  Find > Address…: type a house number and street (for example 25 Main St), and a comma and the town if needed; a red dot marks the number on the street.\n' +
  '  Find > Street…, Intersection…: type a name (or two names separated by & for where they meet), then pick one of the matches.\n' +
  '  Find > Lat-Lon…: type a latitude and longitude (or paste ones copied in Google Maps); Go to centers the map there with a yellow dot.\n' +
  '  Show > Lat-Lon: then tap a spot on the map; its latitude and longitude show at the top of the map and are copied (to paste into Find > Lat-Lon or Google Maps).  ' +
  'It stays on for the next tap; Cancel in that box ends it.\n' +
  '  Show > Elevation (only with a contour layer): then tap a spot; its height, read from the contours around it, shows at the top of the map.  ' +
  'It stays on for the next tap; Cancel in that box ends it.\n' +
  '  Show > Google Map: opens Google Maps at the center of the map, at about the same scale.\n' +
  '  Show > Street View: tap a street, and Google Street View opens at that spot (the nearest street photo).  If the browser holds the new tab back (Safari on the iPhone can), an Open Street View button shows under the prompt: tap it.  It stays on for the next tap; choose it again to stop.\n' +
  '  Show > Area within time limit: tap a starting point, then type minutes of driving (for example 5, 10, 15): the roads you can reach in each time are shaded.\n' +
  '  Show > Area by time rings: tap a starting point, then tick 5 to 10 and/or 10 to 15 minutes: only the roads you first reach in that time are shaded.  ' +
  'Both list the miles of road; another tap replaces the area, End stops the tool and ✕ removes the area.\n' +
  '  Route > Start-Stop: tap the start, then the stop; the fastest route is drawn and its streets are listed in miles.  ' +
  'The next tap starts another route; every route found is listed.\n' +
  '  Route > Multi-Stop: tap the start, then each stop; each stop adds a leg, listed after a line with the running total.  Done finishes the route.\n' +
  '  For both, Export to Google (under the list) opens the route as Google Maps driving directions; End stops the tool; ✕ removes the route.  ' +
  'The road network is downloaded the first time a Route or time tool is chosen.\n' +
  '  MapTips (only when a layer has them): with no tool on, tap a road or a point and a small box shows a few of its fields, for example the street name.  ' +
  'It goes at the next touch.  MapTips lists those layers: tap one to turn its MapTips off or on, or All On, All Off.  ' +
  'The speech bubble after the layer\'s check box in the legend does the same (gold: on; white with a red slash: off).\n' +
  '  Bookmarks: New… saves the map view on the screen under a name; Mark Here saves it under the next number and marks the center of the map ' +
  'with that number in a red circle; tap a name to go back to it.  Bookmarks are kept in this browser on this phone.\n' +
  '  Markups…: your own points and lines with a text, drawn in magenta.  New… asks Point or Line and the text; ' +
  'then tap the spot (a line: tap its points, then Done).  Tap a markup in the list to go to it at the scale it was made at; ' +
  'Delete removes the one picked.  Markups are kept in this browser on this phone.\n' +
  '  How to use DrawMap Phone: this help.\n' +
  'The legend: tap a layer to turn it off or on; an unchecked layer\'s colors are folded away.  Hold a layer and drag it up or down to change which layer is drawn on top (the top row is on top); drag it back to undo.\n' +
  'Tap LEGEND (the title, with its small arrow) to fold the legend away to its title row; tap it again to open it.  The phone remembers it.\n' +
  'A layer can be set to show only at some zoom levels (LAYERn_MIN_SCALE, _MAX_SCALE); outside them it is not drawn and its name in the legend is gray.\n' +
  'When a new version is published, a yellow bar at the top says so: tap Reload to load it.\n' +
  'Choosing a tool turns the other tools off; zooming, moving the map, Prev and Next do not.';

const $ = (id) => document.getElementById(id);
// The release number: the ?v=N this file was loaded with (tools/set-version.ps1 raises it); only for loading new files.  The end of the help shows PUBLISHED.
const APP_VERSION = new URL(import.meta.url).searchParams.get('v') || '?';
// When this release was published, YYYYMMDD:HH (written by tools/set-version.ps1): the version people see.
const PUBLISHED = '20261222:17';
const canvas = $('map');
const ctx = canvas.getContext('2d');
const ui = {
  full: $('btnFull'), zoomIn: $('btnZoomIn'), zoomOut: $('btnZoomOut'), zoomWindow: $('btnZoomWindow'), drag: $('btnDrag'),
  prev: $('btnPrev'), next: $('btnNext'),
  id: $('btnId'), measure: $('btnMeasure'), zoomLabel: $('zoomLabel'),
  bookmarks: $('btnBookmarks'), bmMenu: $('bmMenu'), markups: $('btnMarkups'),
  tools: $('btnTools'), toolsMenu: $('toolsMenu'), findItems: $('findItems'), measureDone: $('measureDone'), measureEnd: $('measureEnd'), measureProfile: $('measureProfile'), streetViewOpen: $('streetViewOpen'),
  measureLive: $('measureLive'),
  route: $('btnRoute'), multiStop: $('btnMultiStop'), routeBox: $('routeBox'), routeText: $('routeText'), routeClear: $('routeClear'),
  routeExport: $('routeExport'), driveTime: $('btnDriveTime'), rings: $('btnRings'),
  area: $('btnArea'), latLon: $('btnLatLon'), copyLatLon: $('btnCopyLatLon'), elevation: $('btnElevation'), google: $('btnGoogle'), streetView: $('btnStreetView'),
  pans: [...document.querySelectorAll('[data-pan]')],
  prompt: $('prompt'), measureBox: $('measureBox'), start: $('startPanel'),
  status: $('statusText'), progress: $('progress'), coords: $('coordText'),
  rotate: $('btnRotate'), rotateDeg: $('rotateDeg'), rotateBox: $('rotateBox'),
};

// ---- Worker requests ----
const worker = new Worker(new URL('./worker.js?v=67', import.meta.url), { type: 'module' });
const pending = new Map();
let nextId = 1;
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'progress') { ui.progress.value = m.percent; return; }
  if (m.type === 'loaded') { settle('load', m, true); return; }
  if (m.type === 'loadError') { settle('load', m, false); return; }
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  if (m.type.endsWith('Error')) p.reject(new Error(m.message));
  else p.resolve(m);
};
worker.onerror = (e) => console.error('Worker error', e.message);
function settle(key, m, ok) {
  const p = pending.get(key);
  if (!p) return;
  pending.delete(key);
  if (ok) p.resolve(m); else p.reject(new Error(m.message));
}
function request(type, payload, key) {
  const id = key || nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...payload, type, id });
  });
}

// ---- State ----
let cfg = null;             // Parsed configuration (with the files found for each layer).
let data = null;            // {searchBox, layers: [{isLine, featureCount, ...}], elapsedMs} once loaded.
let background = [255, 255, 255];
let zoomFactor = 1;
let centerLon = 0, centerLat = 0;
// <Prev / Next>: every view shown (zoom, window, wheel, pan, drag, Full Extent, Find) is kept;
// <Prev steps back through them and Next> forward again.  A new view after <Prev drops the
// views ahead of it, as a browser's Back/Forward do.
const MAX_VIEWS = 100;
let viewHistory = [], viewIndex = -1, navigating = false;
let cosLat = 1, mapScale = 0, offsetX = 0, offsetY = 0;     // screenX = offsetX + (lon - box.minX) * cosLat * mapScale
let dpr = 1, W = 0, H = 0;                                // Device pixel ratio and map size (device pixels).
// Rotate: the map is turned this many degrees clockwise about the middle of the map (0 = north up).
// Everything on the map is drawn north up (the "map frame") and then turned; taps are turned back.
let rotation = 0;
let rotateMode = false;                // Rotate is on: a one-finger drag on the map turns it.
let rotating = null;                  // A rotate drag: {a0 (finger angle at the start), r0 (rotation then)}.
let northArrowBox = null;             // The north arrow's box on the screen: a tap puts north back up.
let arrowTap = false;                 // The finger went down on the north arrow.

let mapImage = null, mapImageView = null;                 // ImageBitmap and the view it was drawn for.
let renderBusy = false, renderingView = null, failedView = null;

let idMode = false, idBusy = false;
let measureMode = false, measurePoints = [], measureTotalFeet = 0;
let measureMouse = null;              // Distance, Area: mouse position for the rubber-band line (a mouse only), or null.
let measureArea = false;              // True: measureMode is the Area tool (it shares Distance's mode).
let prof = null;                      // Elevation profile (Distance, Profile): {k, name, path, segFeet, total, points, hoverX, marker}, or null.
let measureFinished = false;          // Done was tapped: the measurement stays shown; the next tap starts a new one.
let measureDone = [];                 // Finished lines (areas): [{points, text}], kept on the map and in the box.
let measureCount = 0, measureCurrentText = '';   // The number and box text of the line (area) being tapped.
const MEASURE_LINE_COLOR = 'rgb(0,100,0)';         // Dark green.
const MEASURE_BAND_COLOR = 'rgb(144,238,144)';     // Pale green.
const AREA_FILL_COLOR = 'rgba(144,238,144,0.32)';  // Pale green, see-through.
let myLocation = null;                // Show my location: {lat, lon, accuracy (m)} of the blue dot, or null.
let goTo = null;                      // Lat, Lon: {lat, lon} of the pale yellow dot, or null.
let lastLatText = '', lastLonText = '';
let copyMode = false;                 // Copy Lat Lon: the next tap on the map copies its latitude and longitude.
let streetViewMode = false;           // Show > Street View: a tap on a street opens Google Street View there.
let streetViewBusy = false;
let elevMode = false;                 // Show > Elevation: a click on the map gives the height there.
const COPY_PROMPT = 'Lat-Lon: tap a spot on the map to copy its latitude and longitude.  Cancel ends Lat-Lon.';
let dragMode = false;
let lookups = [];                                         // Find items: [{layerIndex, label, fields, search, built, lastText}].
// Route tool: the road network is loaded by its own worker (routeworker.js) the first time Route
// is chosen (it is a large download for a phone).
let routeMode = false, routeReady = false, routeBusy = false;
let routeLoading = null;              // Promise while the road network is being loaded.
let routeStart = null;                // Snapped start point {lat, lon} while waiting for the end point.
let routeLegs = [];                   // The legs of the route shown (see route() in routeworker.js; all found), in order.
let routeExtending = false;           // The next tap adds a leg to routeLegs.
let routeMulti = false;               // True: the Route tool on is Multi-Stop, else Start-Stop.
let routeHistory = [];                // Start-Stop: the lines of each route found, for the box.
let routeLoadId = 0;                  // Stops an older folder's network from being used.
let found = null;                                         // Features found with the lookup box (highlighted).
let labelsVersion = 0;                                    // Raised when a layer's label texts arrive.
let loadStatus = '';                                      // Status bar text after loading.
let zoomWindowMode = false, zoomCornerSet = false, zoomCorner = null, zoomMouse = { x: 0, y: 0 };
let bookmarkKey = '';
let markupKey = '';                  // localStorage key of the open data folder's markups (see Manage Markups).                 // localStorage key of the open data folder's bookmarks (see Bookmarks).
// Layers on and off: a check box in front of each legend row.  A click on the row turns its layer
// off (not drawn, not found by ID) or on again.  The choice is kept in this browser, like the
// bookmarks, for each data folder (by Shape file name), so it lasts from one visit to the next.
let layersKey = '';                   // localStorage key of the open data folder's layer settings.
// Last view: the map area on the screen is kept in this browser for each data folder (saved a
// moment after each change, and when the page is closed or hidden) and shown again at the next
// visit, if it overlaps the map frame.  Full Extent shows the whole frame.
let lastViewKey = '';
let lastViewSaved = '', lastViewTimer = 0;
let layerVisible = [];                // One per layer, LAYER1 first.
let legendRows = [];                  // Per layer, LAYER1 first: its legend rows on the canvas {x, y, w, h} (null: not shown; for clicks).
let legendFolded = (() => { try { return localStorage.getItem('drawmap.legendFolded') === '1'; } catch { return false; } })();   // Hide the legend: only its title row shows.
let legendFoldRects = [];              // Per layer: where its fold arrow is pressed {x, y, w, h}, or null (see foldLegendLayer).
let foldedLayers = {};                 // Layers folded to their name in the legend: {shape file name: true}.
let foldedKey = '';                    // localStorage key of the open data folder's folded layers.
let legendTitleRect = null;            // The legend's title row {x, y, w, h}: a click folds or opens the legend.
let legendClick = -1;                 // Legend row the finger (or mouse) went down on, or -1.
let layerOrder = null;          // Drawing order, bottom first: cfg.drawOrder, or as dragged in the legend.
let layerOrderKey = '';         // localStorage key of the open data folder's layer order.
let legendDrag = null;          // While a legend row is held: { k, y0, active, slot }.
let foldClick = -1;                   // Legend fold arrow (a layer's) the finger went down on, or -1.
let tipClick = -1;                    // Legend MapTip bubble the finger went down on, or -1.
let highlight = null, highlightTimer = 0;
let dragging = false, dragStart = { x: 0, y: 0 }, dragOffset = { x: 0, y: 0 }, dragMoved = false, lastDragMoved = false;
let wheelDelta = 0;
const touches = new Map();          // Fingers (pointers) on the map: pointerId -> position.
let pinch = null;                   // Two fingers down: {d0, z0, ll0} (start distance, zoom, Lat/Lon under the midpoint).
let pinchEnded = false;             // Ignore the last finger after a pinch until all fingers are up.
let lastTap = null;                 // {t, x, y} of the last tap, for double-tap.
let dragSlop = 3;                   // Device pixels a pointer may move before a tap becomes a drag.

// ======================================================================================
// Opening a folder and loading the layers
async function openFolder(folder) {
  let entries;
  try {
    entries = await folder.entries();
  } catch (err) {
    showMessage('DrawMap', 'The folder cannot be read: ' + err.message);
    return;
  }
  // The configuration file: any .cfg file, or a .txt file whose name starts with "DrawMap" (some
  // browsers do not show .cfg files to web pages).  DrawMap_LinesAndPoints.cfg/.txt come first.
  const cfgs = entries.filter((e) => e.kind === 'file' && (/\.cfg$/i.test(e.name) || /^drawmap.*\.txt$/i.test(e.name)))
    .map((e) => e.name);
  const stem = CONFIG_FILE_NAME.replace(/\.cfg$/i, '').toLowerCase();
  let name = cfgs.find((n) => n.toLowerCase() === stem + '.cfg') || cfgs.find((n) => n.toLowerCase() === stem + '.txt');
  if (!name && cfgs.length === 1) name = cfgs[0];
  if (!name && cfgs.length > 1) name = await chooseConfig(cfgs);
  if (!name) {
    if (cfgs.length === 0) {
      // Say what the browser listed (counts and file types only), to tell a browser that hides
      // files apart from a wrong folder.
      const files = entries.filter((e) => e.kind === 'file');
      const types = new Map();
      for (const f of files) {
        const dot = f.name.lastIndexOf('.');
        const ext = dot > 0 ? f.name.substring(dot).toLowerCase() : '(none)';
        types.set(ext, (types.get(ext) || 0) + 1);
      }
      const typeList = [...types].sort((a, b) => a[0].localeCompare(b[0])).map(([e, n]) => `${e} ${n}`).join(', ');
      showMessage('DrawMap - configuration',
        `${CONFIG_FILE_NAME} was not found in the folder "${folder.name}".\n\n` +
        'Put the configuration file in the folder that holds the Shape files (or in a folder above them) and open that folder.  ' +
        'If it is there, rename it DrawMap_LinesAndPoints.txt: some browsers do not show .cfg files to web pages.\n\n' +
        `The browser listed ${files.length} files and ${entries.length - files.length} folders there` +
        (typeList ? ` (file types: ${typeList})` : '') + `; read with: ${folder.mode || 'unknown'}; ` +
        `browser: ${browserName()}.`);
    }
    return;
  }

  setStatus(`Reading ${name}...`);
  const c = parseConfig(await readText(await folder.file(name)));
  const cache = new Map();
  for (const lc of c.layers) {
    const fileName = lc.shapePath.split(/[\\/]/).pop();
    lc.displayName = `${lc.name} (${fileName})`;
    if (!/\.shp$/i.test(lc.shapePath)) continue;
    const found = await findShapeFile(folder, lc.shapePath, cache);
    if (!found) {
      c.errors.push(`${lc.name} file not found: ${lc.shapePath} (looked for ${fileName} in the folder "${folder.name}" and its subfolders).`);
    } else {
      lc.files = found;
    }
  }
  // Route tool: the road network file is found by name, like the layers.  Missing is not an
  // error: Route then says how to make it.
  if (c.routing) {
    const g = await findShapeFile(folder, c.routing.graphName, cache);
    c.routing.desc = g ? g.shp : null;
  }
  // STREET_SUFFIX_FILE: the suffix list for Find Address and the List of Suffixes button (found by name, like the layers).
  c.suffixes = [];
  if (c.suffixFile) {
    const s = await findShapeFile(folder, c.suffixFile, cache);
    if (!s) {
      c.errors.push(`STREET_SUFFIX_FILE not found: ${c.suffixFile} (looked for it in the folder "${folder.name}" and its subfolders).`);
    } else {
      const r = parseSuffixCsv(await readText(s.shp));
      if (r.error) c.errors.push(`STREET_SUFFIX_FILE ${c.suffixFile}: ${r.error}`);
      c.suffixes = r.list;
    }
  }
  if (c.errors.length > 0) {
    setStatus('Configuration problems - see message.');
    showMessage('DrawMap - configuration', `Problems in ${folder.name}/${name}:\n` + c.errors.map((s) => '  - ' + s).join('\n'));
    return;
  }
  document.title = 'DrawMap Phone';
  bookmarkKey = 'drawmap.bookmarks:' + folder.name;   // Each data folder keeps its own bookmarks.
  loadMarks();
  markupKey = 'drawmap.markups:' + folder.name;
  markupCache = null;
  layersKey = 'drawmap.layers:' + folder.name;
  foldedKey = 'drawmap.legendLayers:' + folder.name;
  foldedLayers = readFoldedLayers();
  layerOrderKey = 'drawmap.layerOrder:' + folder.name;
  layerOrder = null;
  mapTipsKey = 'drawmap.maptips:' + folder.name;
  lastViewKey = 'drawmap.lastview:' + folder.name;
  await loadLayers(c);
}

async function loadLayers(c) {
  resetMap();
  cfg = c;
  background = c.background;
  ui.start.hidden = true;
  setStatus('Loading...');
  ui.progress.value = 0;
  ui.progress.hidden = false;
  invalidate();
  let res;
  try {
    res = await request('load', {
      searchBox: c.useWholeFiles ? null : c.searchBox,
      layers: c.layers.map((lc) => ({
        name: lc.name, displayName: lc.displayName, files: lc.files,
        symbolType: lc.symbolType, symbolTypeGiven: lc.symbolTypeGiven, fill: lc.fill,
        colorField: lc.colorField, colorRanges: lc.colorRanges, colorByValue: lc.colorByValue, indexEvery: lc.indexEvery, colorFieldKey: lc.colorFieldKey, highlight: lc.highlight,
      })),
    }, 'load');
  } catch (err) {
    ui.progress.hidden = true;
    setStatus('Error - see message.');
    showMessage('DrawMap', err.message);
    return;
  }
  ui.progress.hidden = true;
  // data.searchBox (used for the view from here on) is the map frame: the extent plus 10%.
  const box = res.searchBox;
  data = { ...res, extent: res.searchBox, searchBox: res.frameBox };
  const counts = data.layers.map((l, k) =>
    `${cfg.layers[k].name}: ${l.featureCount.toLocaleString()} ${l.isLine ? 'lines' : 'points'}`).join(';  ');
  loadStatus = `${counts}   Lat ${box.minY.toFixed(6)} to ${box.maxY.toFixed(6)}, Lon ${box.minX.toFixed(6)} to ${box.maxX.toFixed(6)}  ` +
    `(${(data.elapsedMs / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s)` +
    (cfg.useWholeFiles ? '  - whole Shape files' : '');
  setStatus(loadStatus);
  loadLayerVisibility();
  setupLookup();
  setupMapTips();                   // MapTips: the switches and Tools > MapTips.
  setupRouting(c);
  showFullExtent();
  restoreLastView();
  loadLabels();
}

function resetMap() {
  stopFollow();
  setIdMode(false);
  setMeasureMode(false);
  setZoomWindowMode(false);
  setDragMode(false);
  setRotateMode(false);
  rotation = 0;
  setRouteMode(false);
  clearRoute();
  goTo = null;                         // Lat, Lon dot.
  routeReady = false;
  routeLoading = null;
  routeLoadId++;
  if (driveMode) setDriveMode(false);
  clearDriveArea();
  closeToolsMenu();
  closeBookmarkMenu();
  data = null;
  highlight = null;
  found = null;
  lookups = [];
  ui.findItems.replaceChildren();
  if (mapImage) mapImage.close();
  mapImage = null;
  mapImageView = null;
  failedView = null;
  viewHistory = [];
  viewIndex = -1;
  setZoom(1);
}

function browserName() {
  const ua = navigator.userAgent;
  const m = ua.match(/Edg\/[\d.]+/) || ua.match(/Firefox\/[\d.]+/) || ua.match(/Chrome\/[\d.]+/) || ua.match(/Version\/[\d.]+.*Safari/);
  return m ? m[0].replace('Edg/', 'Edge/') : 'unknown';
}

function chooseConfig(names) {
  const dlg = $('cfgDlg'), sel = $('cfgSelect');
  sel.innerHTML = '';
  for (const n of names) sel.add(new Option(n, n));
  sel.selectedIndex = 0;
  return new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? sel.value : null);
    sel.ondblclick = () => dlg.close('ok');
    dlg.returnValue = '';
    dlg.showModal();
  });
}

// ======================================================================================
// View
function showFullExtent() {
  if (!data) return;
  const box = data.searchBox;
  centerLon = (box.minX + box.maxX) / 2;
  centerLat = (box.minY + box.maxY) / 2;
  setZoom(1);
}

function pan(dx, dy) {
  if (!data || mapScale <= 0) return;
  const f = unturn(dx * PAN_FRACTION * W, -dy * PAN_FRACTION * H);   // The screen direction, in the map frame.
  centerLon += f.x / (cosLat * mapScale);
  centerLat -= f.y / mapScale;
  recordView();
  invalidate();
}

/** Add the current view to the <Prev/Next> list (unless it is the view already there). */
function recordView() {
  if (!data || navigating) return;
  const cur = viewHistory[viewIndex];
  if (cur && cur.zoom === zoomFactor && cur.lon === centerLon && cur.lat === centerLat) return;
  viewHistory.splice(viewIndex + 1);
  viewHistory.push({ zoom: zoomFactor, lon: centerLon, lat: centerLat });
  if (viewHistory.length > MAX_VIEWS) viewHistory.shift();
  viewIndex = viewHistory.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  ui.prev.disabled = !(data && viewIndex > 0);
  ui.next.disabled = !(data && viewIndex < viewHistory.length - 1);
}

/** <Prev (step -1) or Next> (step +1). */
function stepView(step) {
  const i = viewIndex + step;
  if (!data || i < 0 || i >= viewHistory.length) return;
  viewIndex = i;
  const v = viewHistory[i];
  centerLon = v.lon;
  centerLat = v.lat;
  navigating = true;
  setZoom(v.zoom);
  navigating = false;
}

function setZoom(z) {
  zoomFactor = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  const loaded = !!data;
  ui.zoomIn.disabled = !(loaded && zoomFactor < MAX_ZOOM);
  ui.zoomOut.disabled = !(loaded && zoomFactor > MIN_ZOOM);
  for (const b of [ui.full, ui.zoomWindow, ui.drag, ui.id, ui.measure, ui.area, ui.latLon, ui.copyLatLon, ui.bookmarks, ui.markups, ui.google, ui.streetView, ...ui.pans]) b.disabled = !loaded;
  ui.elevation.disabled = !loaded || profileLayer() < 0;        // Elevation needs a contour layer.
  for (const b of [ui.route, ui.multiStop, ui.driveTime, ui.rings]) b.disabled = !(loaded && cfg && cfg.routing);
  $('btnLocate').hidden = !loaded;
  $('btnLocateMenu').disabled = !loaded;
  $('btnFollow').disabled = !loaded;
  for (const b of ui.findItems.children) b.disabled = !loaded || !!b.dataset.notSetUp;
  recordView();
  updateHistoryButtons();
  if (loaded) computeTransform(W, H);
  ui.zoomLabel.textContent = loaded ? zoomText() : '';
  invalidate();
}

/** The scale box text, for example 1" = 50 ft, or 1" = 2.5 mi above 5,280 ft: the ground distance to one inch of screen,
 *  measured like LABEL_SCALE, MIN_SCALE and MAX_SCALE. Needs mapScale for the current view. */
function zoomText() {
  const fpi = currentFeetPerInch();
  if (!isFinite(fpi)) return '';
  if (fpi > 5280) return `1" = ${(fpi / 5280).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`;
  return `1" = ${scaleFeetText(fpi)} ft`;
}

/** Feet rounded for the zoom box: 3 significant digits from 100 ft up, whole feet from 10, one decimal below. */
function scaleFeetText(feet) {
  if (feet >= 100) {
    const p = 10 ** (Math.floor(Math.log10(feet)) - 2);
    return (Math.round(feet / p) * p).toLocaleString('en-US');
  }
  return feet >= 10 ? String(Math.round(feet)) : feet.toFixed(1);
}

function marginPx() { return MARGIN_MM * 96 * dpr / 25.4; }

function computeTransform(width, height) {
  const box = data.searchBox;
  cosLat = Math.cos((box.minY + box.maxY) / 2 * Math.PI / 180);
  if (cosLat < 0.01) cosLat = 0.01;
  const m = marginPx();
  const w = Math.max(1, width - 2 * m), h = Math.max(1, height - 2 * m);
  mapScale = Math.min(w / ((box.maxX - box.minX) * cosLat), h / (box.maxY - box.minY)) * zoomFactor;
  offsetX = width / 2 - (centerLon - box.minX) * cosLat * mapScale;
  offsetY = height / 2 - (box.maxY - centerLat) * mapScale;
}

/** The current transform as a view, extended by margin pixels on every side and moved by shift. */
function currentView(margin, shift) {
  const box = data.searchBox;
  const kx = cosLat * mapScale;
  return {
    kx, ky: mapScale,
    ox: offsetX - box.minX * kx + margin + shift.x,
    oy: offsetY + box.maxY * mapScale + margin + shift.y,
    width: W + 2 * margin, height: H + 2 * margin, dpr, vis: layerVisible.map((v) => (v ? 1 : 0)).join(''), labels: labelsVersion,
    rot: rotation,                       // Street labels are kept upright on the turned map.
  };
}

function sameView(a, b) {
  return a && b && a.ox === b.ox && a.oy === b.oy && a.kx === b.kx && a.ky === b.ky &&
    a.width === b.width && a.height === b.height && a.dpr === b.dpr && a.vis === b.vis && a.labels === b.labels && a.rot === b.rot;
}

function targetView() {
  computeTransform(W, H);
  return currentView(Math.round(Math.max(W, H) * OVERSCAN), { x: 0, y: 0 });
}

function toScreen(lon, lat) {
  const box = data.searchBox;
  return { x: offsetX + (lon - box.minX) * cosLat * mapScale, y: offsetY + (box.maxY - lat) * mapScale };
}

function screenToLatLon(p) {
  const box = data.searchBox;
  return { lon: box.minX + (p.x - offsetX) / (cosLat * mapScale), lat: box.maxY - (p.y - offsetY) / mapScale };
}

/** Symbol size (or line width for LINE layers) in device pixels. */
function dotPixels(k) {
  const lc = cfg.layers[k];
  const isLine = data ? data.layers[k].isLine : lc.symbolType === 'LINE';
  return Math.max(isLine ? 1 : 2, lc.symbolSizeMm * 96 * dpr / 25.4);
}

/** Width in pixels of a LAYERn_HIGHLIGHT band (HIGHLIGHT_SIZE_MM; 0 = no highlight). */
function highlightPixels(lc) {
  return lc.highlight && lc.highlight.length ? Math.max(2, lc.highlightSizeMm * 96 * dpr / 25.4) : 0;
}

/** The layers in legend order, top row first: LAYER_ORDER_BOTTOM_TO_TOP the other way round (default LAYER1 first). */
function legendOrder() {
  return [...currentDrawOrder()].reverse();
}

function symbolsForWorker() {
  // rank: the layer's place in LAYER_ORDER_BOTTOM_TO_TOP (0 is drawn first, at the bottom).
  return cfg.layers.map((lc, k) => ({ rank: currentDrawOrder().indexOf(k), sizePx: dotPixels(k), hlPx: highlightPixels(lc), hlOpacity: lc.highlightOpacity, classPx: lc.colorRanges.map((g) => (g.sizeMm > 0 ? Math.max(1, g.sizeMm * 96 * dpr / 25.4) : 0)), color: lc.color, fill: lc.fill, fillOpacity: lc.fillOpacity, hidden: !isLayerDrawn(k),
    label: lc.labelFields.length ? { scale: lc.labelScale, dpi: 96 * dpr, onLine: !!lc.labelOnLine, indexOnly: !!lc.labelIndexOnly } : null }));
}

/** Labels (LAYERn_LABEL_FIELDS): the worker reads each layer's texts once; the map is then redrawn. */
async function loadLabels() {
  const loadedData = data;
  for (let k = 0; k < cfg.layers.length; k++) {
    const lc = cfg.layers[k];
    if (!lc.labelFields.length || !data.layers[k].isLine) continue;
    try {
      await request('labelBuild', { layerIndex: k, fields: lc.labelFields });
    } catch (err) {
      if (data === loadedData) showMessage('Labels', err.message);
      continue;
    }
    if (data !== loadedData) return;               // Another folder was opened meanwhile.
    labelsVersion++;
    invalidate();
  }
}

// ======================================================================================
// Painting
let paintQueued = false;
function invalidate() {
  if (!paintQueued) {
    paintQueued = true;
    requestAnimationFrame(paint);
  }
}

function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (w !== canvas.width || h !== canvas.height) {
    canvas.width = w;
    canvas.height = h;
  }
  W = w;
  H = h;
}

function paint() {
  paintQueued = false;
  fitCanvas();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = cssColor(background);
  ctx.fillRect(0, 0, W, H);
  if (!data || W < 2 || H < 2) return;
  checkFollowMoved();          // Follow my location pauses when the map is moved.

  // Start a new background drawing if the view has changed (not while dragging: the overscan
  // margin is shown meanwhile, and the map is redrawn when the button is released).
  const target = targetView();
  const zt = zoomText();             // The scale also changes when the screen turns.
  if (ui.zoomLabel.textContent !== zt) ui.zoomLabel.textContent = zt;
  if (!dragging && !pinch && !rotating && (!mapImage || !sameView(mapImageView, target)) && !(renderBusy && sameView(renderingView, target)) &&
      !sameView(failedView, target)) {
    startRender(target);
  }
  ctx.save();
  turnContext();              // The map and everything on it turn with Rotate; the legend, scale bar and north arrow do not.
  if (mapImage) drawMapImage();
  if (found) drawFound();
  if (highlight) drawHighlight();
  drawDriveArea();            // Area within time limit, Area by time rings.
  drawMeasureLine();          // Distance and Area.
  drawMarkups();              // Markups.
  drawMarks();                // Bookmarks > Mark Here.
  drawGoToDot();              // Lat, Lon.
  drawMyLocation();           // Show my location.
  drawRoute();
  drawZoomWindow();
  ctx.restore();
  if (!dragging) scheduleSaveLastView();
  const R = furnitureRect();
  const legendRight = drawLegend(R);
  drawScaleBar(scaleBarRect(R, legendRight), legendRight);
  drawNorthArrow(R);
  drawMapTip();               // MapTips: on top of everything, upright.
}

/**
 * Where the legend, scale bar and north arrow go: the map frame on the screen (moved with the map
 * while dragging), cut to the canvas so they stay visible when the frame is larger than the
 * window.  The whole canvas if the frame is off the screen.
 */
function furnitureRect() {
  if (rotation) {             // The turned frame is not a rectangle on the screen; below the prompt, so it does not hide the north arrow.
    const top = ui.prompt.hidden ? 0 : Math.min(H / 2, (ui.prompt.offsetTop + ui.prompt.offsetHeight + 4) * dpr);
    return { left: 0, top, right: W, bottom: H };
  }
  const box = data.searchBox;
  const a = toScreen(box.minX, box.maxY), b = toScreen(box.maxX, box.minY);
  const r = {
    left: Math.max(0, a.x + dragOffset.x), top: Math.max(0, a.y + dragOffset.y),
    right: Math.min(W, b.x + dragOffset.x), bottom: Math.min(H, b.y + dragOffset.y),
  };
  return r.right > r.left && r.bottom > r.top ? r : { left: 0, top: 0, right: W, bottom: H };
}

/** R made narrower so the scale bar stays left of the zoom box when they are at the same height;
 *  when that leaves too little room right of the legend (legendRight), R ends above the zoom box instead. */
function scaleBarRect(R, legendRight = 0) {
  const el = ui.zoomLabel;
  if (!el.textContent || !el.offsetWidth) return R;
  const left = el.offsetLeft * dpr, top = el.offsetTop * dpr, gap = 4 * dpr;
  if (R.bottom <= top - gap || R.right <= left) return R;
  const right = Math.max(R.left + 1, left - gap);
  if (right - Math.max(R.left, legendRight) < SCALEBAR_ROOM_MM * 96 * dpr / 25.4) {
    // Above the zoom box, and above the my-location button that sits over it.
    const loc = $('btnLocate');
    const above = loc && !loc.hidden && loc.offsetWidth ? Math.min(top, loc.offsetTop * dpr) : top;
    return { ...R, bottom: Math.max(R.top + 1, above - gap) };
  }
  return { ...R, right };
}
const SCALEBAR_ROOM_MM = 45;   // Room the scale bar needs beside the zoom box (its longest bar is SCALEBAR_MAX_MM).

function startRender(v) {
  if (renderBusy) return;
  renderBusy = true;
  renderingView = v;
  request('render', { view: v, symbols: symbolsForWorker(), background }).then((res) => {
    renderBusy = false;
    if (!data) { res.bitmap.close(); return; }
    if (mapImage) mapImage.close();
    mapImage = res.bitmap;
    mapImageView = v;
    invalidate();
  }, (err) => {
    renderBusy = false;
    failedView = v;
    ui.coords.textContent = 'Drawing error: ' + err.message;
  });
}

/** mapImage where it belongs in the current view (moved by the drag; scaled as a preview). */
function drawMapImage() {
  const img = mapImageView;
  const cur = currentView(0, dragOffset);
  const sx = cur.kx / img.kx, sy = cur.ky / img.ky;
  const dx = cur.ox - img.ox * sx, dy = cur.oy - img.oy * sy;
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) {
    ctx.drawImage(mapImage, Math.round(dx), Math.round(dy));
  } else {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mapImage, dx, dy, img.width * sx, img.height * sy);
    ctx.imageSmoothingEnabled = true;
  }
}

function drawSymbol(c, shape, x, y, size) {
  const h = size / 2;
  c.beginPath();
  switch (shape) {
    case 'SQUARE': c.fillRect(x - h, y - h, size, size); return;
    case 'TRIANGLE': c.moveTo(x, y - h); c.lineTo(x + h, y + h); c.lineTo(x - h, y + h); c.closePath(); c.fill(); return;
    case 'DIAMOND': c.moveTo(x, y - h); c.lineTo(x + h, y); c.lineTo(x, y + h); c.lineTo(x - h, y); c.closePath(); c.fill(); return;
    case 'CROSS':
      c.lineWidth = Math.max(2, size / 5);
      c.moveTo(x - h, y); c.lineTo(x + h, y); c.moveTo(x, y - h); c.lineTo(x, y + h); c.stroke(); return;
    case 'STAR':                           // Five points, one straight up; the inner corners are at 0.4 of the radius.
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? h * 0.4 : h, a = (i * 36 - 90) * Math.PI / 180;
        c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      c.closePath(); c.fill(); return;
    default: c.ellipse(x, y, h, h, 0, 0, 2 * Math.PI); c.fill();
  }
}

/** The selected feature in yellow: a point symbol with a dark ring, or the whole line, wider. */
function drawHighlight() {
  const size = dotPixels(highlight.layerIndex);
  if (highlight.parts) {
    const v = currentView(0, dragOffset);
    const w = Math.max(4, size + 3);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgb(105,105,105)', w + 2], ['rgb(255,255,0)', w]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const part of highlight.parts) {
        for (let i = 0; i < part.length; i += 2) {
          const x = v.ox + part[i] * v.kx, y = v.oy - part[i + 1] * v.ky;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  } else {
    const s = toScreen(highlight.lon, highlight.lat);
    s.x += dragOffset.x;
    s.y += dragOffset.y;
    ctx.fillStyle = 'rgb(255,255,0)';
    ctx.strokeStyle = 'rgb(255,255,0)';
    drawSymbol(ctx, data.layers[highlight.layerIndex].symbolType, s.x, s.y, size);
    const ring = size * 0.75 + 2;
    ctx.strokeStyle = 'rgb(105,105,105)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, ring, ring, 0, 0, 2 * Math.PI);
    ctx.stroke();
  }
}

/** Features found with the lookup box, in yellow (lines wider, with a dark edge). */
function drawFound() {
  const size = dotPixels(found.layerIndex);
  const v = currentView(0, dragOffset);
  if (found.isLine) {
    const w = Math.max(4, size + 3);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgb(105,105,105)', w + 2], ['rgb(255,255,0)', w]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const f of found.features) {
        for (const part of f.parts) {
          for (let i = 0; i < part.length; i += 2) {
            const x = v.ox + part[i] * v.kx, y = v.oy - part[i + 1] * v.ky;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  } else {
    for (const f of found.features) {
      const x = v.ox + f.lon * v.kx, y = v.oy - f.lat * v.ky;
      ctx.fillStyle = 'rgb(255,255,0)';
      ctx.strokeStyle = 'rgb(255,255,0)';
      drawSymbol(ctx, data.layers[found.layerIndex].symbolType, x, y, size);
      const ring = size * 0.75 + 2;
      ctx.strokeStyle = 'rgb(105,105,105)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(x, y, ring, ring, 0, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
  if (found.dot) {
    // Find Address: the house number's place on the yellow segment, a red dot with a white ring.
    const x = v.ox + found.dot.lon * v.kx, y = v.oy - found.dot.lat * v.ky, r = 6 * dpr;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r, 0, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgb(220,0,0)';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
  }
}

// ---- Find (LAYERn_LOOKUP_FIELDS) ----
/** "Find Street" for the label "Street" (a label that starts with Find is kept). */
function findItemText(label) {
  return /^find\b/i.test(label) ? label : 'Find ' + label;
}

/**
 * After loading: the Find items in the Tools list, as DrawMapPC2: Address..., Street... and
 * Intersection... first (greyed out when the config file has none), then any other lookup, in
 * LOOKUP_ORDER / ADDRESS_ORDER.  Each asks for the text, then lists the matches (indexes are built
 * on first use).
 */
function setupLookup() {
  found = null;
  ui.findItems.replaceChildren();
  lookups = cfg.layers
    .map((lc, layerIndex) => ({ lc, layerIndex }))
    .filter((x) => x.lc.lookupFields.length > 0)
    .map(({ lc, layerIndex }) => ({
      layerIndex, order: lc.lookupOrder, label: lc.lookupLabel, fields: lc.lookupFields, search: lc.lookupSearch, sort: lc.lookupSort,
      suffixField: lc.lookupSuffix, built: null, lastText: '',
    }));
  // Find Address (LAYERn_ADDRESS_RANGES) items, placed among the others by ADDRESS_ORDER.
  cfg.layers.forEach((lc, layerIndex) => {
    if (lc.address) lookups.push({ layerIndex, order: lc.address.order, label: lc.address.label, address: lc.address, built: null, lastText: '' });
  });
  lookups.sort((a, b) => a.order - b.order || a.layerIndex - b.layerIndex || (a.address ? 1 : 0) - (b.address ? 1 : 0));
  const fixed = { address: null, street: null, intersection: null };
  for (const lk of lookups) {
    const key = lk.address ? 'address' : /^street$/i.test(lk.label) ? 'street' : /^intersection$/i.test(lk.label) ? 'intersection' : null;
    if (key && !fixed[key]) fixed[key] = lk;
  }
  const ordered = [fixed.address, fixed.street, fixed.intersection].map((lk, i) => lk || { placeholder: ['Address', 'Street', 'Intersection'][i] });
  ordered.push(...lookups.filter((lk) => !Object.values(fixed).includes(lk)));
  for (const lk of ordered) {
    const btn = Object.assign(document.createElement('button'), { className: 'menuItem', type: 'button' });
    btn.setAttribute('role', 'menuitem');
    if (lk.placeholder) {
      btn.textContent = lk.placeholder + '…';
      btn.disabled = true;
      btn.title = 'Not set up in the config file';
      btn.dataset.notSetUp = '1';
    } else {
      btn.textContent = (lk.address ? 'Address' : lk.label.replace(/^find\s+/i, '').replace(/^\w/, (c) => c.toUpperCase())) + '…';
      btn.disabled = !data;
      btn.onclick = () => { closeToolsMenu(); askLookup(lk); };
    }
    ui.findItems.append(btn);
  }
}

/** Find Street, Find Intersection ...: ask for the name, then find it. */
function askLookup(lk) {
  if (!data) return;
  const dlg = $('findDlg'), input = $('findText');
  $('findTitle').textContent = findItemText(lk.label);
  $('findHelp').textContent = lk.address
    ? 'Type the house number, street name, and suffix. For example: 25 Main St\n' +
      (usesSuffixes(lk) ? "If you don't know the suffix, tap List of Suffixes and pick one.\n" : '') +
      'Add a comma and the town if more than one town has that street. For example: 25 Main St, Biddeford.'
    : lk.search.length > 1
      ? `Type one name, or two names separated by & to find where they meet (for example MAIN ST & ELM).\nSearches ${lk.search.join(' and ')}.`
      : usesSuffixes(lk)
        ? "Type the street name and suffix, or part of the name. For example: Main St\nIf you don't know the suffix, tap List of Suffixes and pick one."
        : `Type a name, or part of one.\nSearches ${lk.search[0]}.`;
  input.value = lk.lastText;
  input.onkeydown = (e) => e.stopPropagation();       // Typing here is not a map shortcut.
  $('findCancel').onclick = () => dlg.close('cancel');  // Not a submit button, so Enter finds.
  setupSuffixList(lk, input);
  dlg.onclose = () => {
    let text = input.value.trim();
    if (dlg.returnValue !== 'ok' || !text) return;
    lk.lastText = text;
    if (usesSuffixes(lk)) text = fullToSuffix(text, cfg.suffixes);   // MAIN STREET is searched as MAIN ST.
    runLookup(lk, text);
  };
  dlg.returnValue = '';
  dlg.showModal();
  input.select();
}

/** Find Address, and Find boxes with LOOKUP_SUFFIX, use the STREET_SUFFIX_FILE list. */
function usesSuffixes(lk) {
  return cfg.suffixes && cfg.suffixes.length > 0 && (!!lk.address || !!lk.suffixField);
}

/**
 * The List of Suffixes button: shows the suffix list (SUFFIX and VALUE) under the text box; a tap
 * on a row puts that suffix in the text, replacing a suffix or VALUE already at the end of the street.
 */
function setupSuffixList(lk, input) {
  const btn = $('findSuffix'), list = $('suffixList');
  btn.hidden = !usesSuffixes(lk);
  list.hidden = true;
  btn.setAttribute('aria-expanded', 'false');
  if (btn.hidden) return;
  list.replaceChildren(...cfg.suffixes.map((x) => new Option(`${x.suffix.padEnd(6, ' ')} ${x.full}`, x.suffix)));
  const show = (on) => {
    list.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) list.selectedIndex = -1;
  };
  btn.onclick = () => show(list.hidden);
  list.onchange = () => {
    if (list.selectedIndex < 0) return;
    input.value = applySuffix(input.value, list.value, cfg.suffixes);
    show(false);
  };
  list.onkeydown = (e) => e.stopPropagation();
}

function ensureLookup(lk) {
  if (!lk.built) {
    const lc = cfg.layers[lk.layerIndex];
    setStatus(`Building the ${lk.label} lookup index (reading ${lc.displayName}'s .DBF file)...`);
    ui.progress.value = 0;
    ui.progress.hidden = false;
    const built = lk.address
      ? request('addressBuild', { layerIndex: lk.layerIndex, ranges: lk.address.ranges, street: lk.address.street, town: lk.address.town })
      : request('lookupBuild', { layerIndex: lk.layerIndex, fields: lk.fields, searchFields: lk.search, sortFields: lk.sort, suffixField: lk.suffixField });
    lk.built = built.finally(() => {
      ui.progress.hidden = true;
      setStatus(loadStatus);
    });
    lk.built.catch(() => { lk.built = null; });         // Try again on the next Find.
  }
  return lk.built;
}

async function runLookup(lk, text) {
  if (!data || !text) return;
  if (lk.address) { await runAddress(lk, text); return; }
  let res;
  try {
    await ensureLookup(lk);
    res = await request('lookupFind', { layerIndex: lk.layerIndex, text });
  } catch (err) {
    showMessage('Find', err.message);
    return;
  }
  if (res.rows.length === 0) {
    showMessage('Find', `No ${res.searchFields.join(' or ')} contains "${text}".`);
  } else if (res.rows.length === 1) {
    await zoomToEntry(lk, res.rows[0].index);
  } else {
    const index = await chooseEntry(lk, res, text);
    if (index !== null) await zoomToEntry(lk, index);
  }
}

/** The pick list: one row per different combination of the lookup fields.  Resolves to the entry or null. */
function chooseEntry(lk, res, text) {
  const dlg = $('lookupDlg'), table = $('lookupTable');
  const isLine = data.layers[lk.layerIndex].isLine;
  $('lookupTitle').textContent = `${lk.label}: ${res.total.toLocaleString()} matches for "${text}"`;
  const head = table.tHead.rows[0];
  head.innerHTML = '';
  for (const f of res.fields) head.insertCell().outerHTML = `<th>${f.replace(/[<>&]/g, '')}</th>`;
  if (!lk.address) head.insertCell().outerHTML = `<th>${isLine ? 'Segments' : 'Points'}</th>`;
  const body = table.tBodies[0];
  body.innerHTML = '';
  let sel = 0;
  const select = (i) => {
    body.rows[sel]?.classList.remove('sel');
    sel = Math.max(0, Math.min(body.rows.length - 1, i));
    body.rows[sel].classList.add('sel');
    body.rows[sel].scrollIntoView({ block: 'nearest' });
  };
  res.rows.forEach((r, i) => {
    const tr = body.insertRow();
    for (const v of r.values) tr.insertCell().textContent = v;
    if (!lk.address) {
      const n = tr.insertCell();
      n.textContent = r.count.toLocaleString();
      n.className = 'num';
    }
    tr.onclick = () => { select(i); dlg.close('ok'); };   // A click zooms to that entry.
  });
  $('lookupNote').textContent = (res.total > res.rows.length
    ? `Showing the first ${res.rows.length.toLocaleString()} of ${res.total.toLocaleString()}.  Type more of the name to narrow the list.  `
    : '') + 'Click a row to zoom to it.';
  select(0);
  return new Promise((resolve) => {
    dlg.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { select(sel + 1); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { select(sel - 1); e.preventDefault(); }
      else if (e.key === 'Enter') { dlg.close('ok'); e.preventDefault(); }
    };
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? res.rows[sel].index : null);
    dlg.returnValue = '';
    dlg.showModal();
    $('lookupOk').focus();
  });
}
/** Zoom to the features of a lookup entry and highlight them until Esc or the next Find. */
async function zoomToEntry(lk, index) {
  let r;
  try {
    r = await request('lookupFeatures', { layerIndex: lk.layerIndex, index });
  } catch (err) {
    showMessage('Find', err.message);
    return;
  }
  found = { layerIndex: r.layerIndex, isLine: r.isLine, features: r.features };
  const b = r.bounds;
  computeTransform(W, H);
  const MIN_SPAN = 0.004;                              // About 400 m: a single point is not zoomed in too far.
  const bw = Math.max((b.maxX - b.minX) * 1.1, MIN_SPAN), bh = Math.max((b.maxY - b.minY) * 1.1, MIN_SPAN);
  const m = marginPx();
  const need = Math.min(Math.max(1, W - 2 * m) / (bw * cosLat), Math.max(1, H - 2 * m) / bh);
  centerLon = (b.minX + b.maxX) / 2;
  centerLat = (b.minY + b.maxY) / 2;
  const n = r.features.length;
  setStatus(`Found ${r.values.join(', ')}: ${n.toLocaleString()} ${r.isLine ? (n === 1 ? 'segment' : 'segments') : (n === 1 ? 'point' : 'points')} ` +
    '(highlighted in yellow; Esc clears it).');
  setZoom(zoomFactor * need / mapScale);
}

/** Find Address: one match zooms to it; several are listed first. */
async function runAddress(lk, text) {
  let res;
  try {
    await ensureLookup(lk);
    res = await request('addressFind', { layerIndex: lk.layerIndex, text });
  } catch (err) {
    showMessage(findItemText(lk.label), err.message);
    return;
  }
  if (res.error) { showMessage(findItemText(lk.label), res.error); return; }
  const index = res.rows.length === 1 ? 0 : await chooseEntry(lk, res, text);
  if (index === null) return;
  let r;
  try {
    r = await request('addressPoint', { layerIndex: lk.layerIndex, index });
  } catch (err) {
    showMessage(findItemText(lk.label), err.message);
    return;
  }
  found = { layerIndex: r.layerIndex, isLine: true, features: r.features, dot: { lon: r.lon, lat: r.lat } };
  // Center on the dot, about 400 m across (closer than that is kept).
  computeTransform(W, H);
  const SPAN = 0.004, m = marginPx();
  const need = Math.min(Math.max(1, W - 2 * m) / (SPAN * cosLat), Math.max(1, H - 2 * m) / SPAN);
  centerLon = r.lon;
  centerLat = r.lat;
  setStatus(`Found ${r.text}: the dot is on the segment numbered ${r.from} to ${r.to}.`);
  setZoom(Math.max(zoomFactor, zoomFactor * need / mapScale));
}

function clearFound() {
  found = null;
  setStatus(loadStatus);
  invalidate();
}

function drawMeasureLine() {
  updateMeasureLive();
  if (!measureMode) return;
  for (const d of measureDone) drawMeasured(d.points, null);
  if (measurePoints.length > 0) drawMeasured(measurePoints, measureCursor());
  drawProfileMarker();
}

/** One line (area); cur: the mouse or crosshair for the one being tapped, else null. */
function drawMeasured(points, cur) {
  const pts = points.map((m) => {
    const s = toScreen(m.lon, m.lat);
    return { x: s.x + dragOffset.x, y: s.y + dragOffset.y };
  });
  ctx.lineWidth = 2 * dpr;
  ctx.lineJoin = 'miter';
  if (measureArea) drawAreaShape(pts, cur);
  // Rubber band: pale green from the last point to the mouse or the center crosshair.
  if (cur) {
    const last = pts[pts.length - 1];
    ctx.strokeStyle = MEASURE_BAND_COLOR;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(cur.x, cur.y);
    ctx.stroke();
  }
  ctx.strokeStyle = MEASURE_LINE_COLOR;
  if (pts.length >= 2) {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  const r = 3 * dpr;
  ctx.lineWidth = 1;
  for (const p of pts) {
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r, 0, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.stroke();
  }
  if (cur && cur.crosshair) drawCrosshair(cur);
}

/**
 * The next point of Distance or Area, on the screen: the mouse (when there is one on the map and
 * the map is not being dragged), else the + crosshair in the middle of the map; null when there is
 * no point yet or the measurement is finished.  On a touch screen, dragging the map moves the map
 * under the crosshair, so the live readout follows.
 */
function measureCursor() {
  if (!measureMode || measureFinished || measurePoints.length === 0 || mapScale <= 0) return null;
  if (measureMouse) return dragging ? null : measureMouse;
  return { x: W / 2, y: H / 2, crosshair: true };
}

/** The ground point under measureCursor() (the map may be offset by a drag in progress). */
function measureCursorLatLon(cur) {
  return screenToLatLon({ x: cur.x - dragOffset.x, y: cur.y - dragOffset.y });
}

/** The + crosshair in the middle of the map: black with a white edge, so it shows on any map. */
function drawCrosshair(c) {
  const arm = 12 * dpr;
  ctx.lineCap = 'butt';
  for (const [color, width] of [['#fff', 4 * dpr], ['#000', 1.5 * dpr]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(c.x - arm, c.y);
    ctx.lineTo(c.x + arm, c.y);
    ctx.moveTo(c.x, c.y - arm);
    ctx.lineTo(c.x, c.y + arm);
    ctx.stroke();
  }
}

/**
 * The live readout (pale green box): Distance: the bearing and distance from the last tapped point
 * to the mouse or crosshair, and the total with it.  Area (from the 2nd corner on): the perimeter
 * and area with the mouse or crosshair as the next corner.
 */
function updateMeasureLive() {
  const cur = measureCursor();
  if (!cur || measurePoints.length < (measureArea ? 2 : 1)) {
    ui.measureLive.hidden = true;
    return;
  }
  const m = measureCursorLatLon(cur);
  const to = cur.crosshair ? 'crosshair' : 'cursor';
  if (measureArea) {
    ui.measureLive.textContent = `With ${to}:  ` + areaLine([...measurePoints, m]);
  } else {
    const a = measurePoints[measurePoints.length - 1];
    const feet = geodeticDistance(a.lat, a.lon, m.lat, m.lon) / 0.3048;
    const bearing = feet > 0 ? quadrantBearing(geodeticAzimuth(a.lat, a.lon, m.lat, m.lon)) : '-';
    ui.measureLive.textContent = `To ${to}:  ${bearing}, ${feetAndMiles(feet)}    Total:  ${feetAndMiles(measureTotalFeet + feet)}`;
  }
  const above = ui.measureBox.hidden ? ui.prompt : ui.measureBox;
  ui.measureLive.style.top = (above.offsetTop + above.offsetHeight + 8) + 'px';
  ui.measureLive.hidden = false;
}

/**
 * Area: the shading (pale green; cur, the mouse or crosshair, is the next corner) and the dashed
 * pale green line that closes the polygon: from cur, or from the last corner, to the first corner.
 */
function drawAreaShape(pts, cur) {
  const haveMouse = !!cur;
  const shape = haveMouse ? [...pts, cur] : pts;
  if (shape.length >= 3) {
    ctx.fillStyle = AREA_FILL_COLOR;
    ctx.beginPath();
    shape.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  const from = haveMouse && pts.length >= 2 ? cur : !haveMouse && pts.length >= 3 ? pts[pts.length - 1] : null;
  if (from) {
    ctx.strokeStyle = MEASURE_BAND_COLOR;
    ctx.setLineDash([6 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(pts[0].x, pts[0].y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Lat, Lon: the pale see-through yellow dot. */
function drawGoToDot() {
  if (!goTo) return;
  const s = toScreen(goTo.lon, goTo.lat), r = 10 * dpr;
  ctx.beginPath();
  ctx.ellipse(s.x + dragOffset.x, s.y + dragOffset.y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = 'rgba(255,255,0,0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,160,0,0.7)';
  ctx.lineWidth = dpr;
  ctx.stroke();
}

function drawZoomWindow() {
  if (!zoomWindowMode || !zoomCornerSet) return;
  const a = toScreen(zoomCorner.lon, zoomCorner.lat);
  const x = Math.min(a.x, zoomMouse.x), y = Math.min(a.y, zoomMouse.y);
  const w = Math.abs(a.x - zoomMouse.x), h = Math.abs(a.y - zoomMouse.y);
  ctx.fillStyle = 'rgba(65,105,225,0.16)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgb(65,105,225)';
  ctx.lineWidth = dpr;
  ctx.setLineDash([3 * dpr, 1 * dpr]);
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
  ctx.setLineDash([]);
}

function uiFont(scale = 1, bold = false) {
  return `${bold ? 'bold ' : ''}${12 * scale * dpr}px "Segoe UI", system-ui, sans-serif`;
}

/** Ground distance of one screen pixel, east-west along the view center latitude. */
function metersPerPixel() {
  if (mapScale <= 0) return 0;
  const degPerPixel = 1 / (cosLat * mapScale);
  const pixels = Math.max(1, Math.min(100, 1 / degPerPixel));       // Keep the test line <= 1 degree.
  const lat = Math.max(-89, Math.min(89, centerLat));
  return geodeticDistance(lat, centerLon, lat, centerLon + pixels * degPerPixel) / pixels;
}

function niceNumber(max) {
  if (max <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [5, 2, 1]) if (m * p <= max) return m * p;
  return p;
}

/**
 * Scale bar centered at the bottom of R: 4 black/white segments in feet (under 1 mile) or miles.
 * It moves right if it would overlap the legend (minLeft = the legend's right edge).
 */
function drawScaleBar(R, minLeft = 0) {
  const mpp = metersPerPixel();
  if (!(mpp > 0)) return;
  const pxPerMm = 96 * dpr / 25.4;
  const margin = 4 * pxPerMm;
  ctx.font = uiFont();
  const minX = minLeft > 0 ? minLeft + 3 * pxPerMm + ctx.measureText('0').width / 2 + 4 * dpr : 0;
  // Shorter than SCALEBAR_MAX_MM if R has less room (keeping space for the end label).
  const room = R.right - margin - 4 * dpr - ctx.measureText('000 miles').width / 2 - Math.max(minX, R.left + margin);
  const maxPx = Math.max(10 * dpr, Math.min(SCALEBAR_MAX_MM * pxPerMm, room));
  const maxFeet = maxPx * mpp / 0.3048;
  let length, unit, feet;
  if (maxFeet < FEET_PER_MILE) {
    length = niceNumber(maxFeet); unit = 'ft'; feet = length;
  } else {
    length = niceNumber(maxFeet / FEET_PER_MILE); unit = length === 1 ? 'mile' : 'miles'; feet = length * FEET_PER_MILE;
  }
  if (length <= 0) return;
  const barW = feet * 0.3048 / mpp, barH = 1.6 * pxPerMm;
  const label = `${length.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${unit}`;
  ctx.textBaseline = 'top';
  const textH = 15 * dpr;
  const labelW = ctx.measureText(label).width;
  const maxLeft = R.right - margin - 4 * dpr - labelW / 2 - barW;
  const x = Math.round(Math.min(Math.max((R.left + R.right - barW) / 2, minX), Math.max(minX, maxLeft)));
  const y = Math.round(R.bottom - margin - barH);
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(x - 4 * dpr, y - textH - 4 * dpr, barW + labelW / 2 + 8 * dpr, textH + barH + 8 * dpr);
  const segW = barW / 4;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = k % 2 === 0 ? '#000' : '#fff';
    ctx.fillRect(x + k * segW, y, segW, barH);
  }
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, Math.round(barW), Math.round(barH));
  ctx.fillStyle = '#000';
  ctx.fillText('0', x - ctx.measureText('0').width / 2, y - textH);
  ctx.fillText(label, x + barW - labelW / 2, y - textH);
}

/** True north arrow at the upper right of R (meridians are vertical, so north is straight up). */
function drawNorthArrow(R) {
  const pxPerMm = 96 * dpr / 25.4;
  const h = NORTH_ARROW_MM * pxPerMm, w = h * 0.5, margin = 4 * pxPerMm;
  ctx.font = uiFont(1.3, true);
  ctx.textBaseline = 'top';
  const nW = ctx.measureText('N').width, nH = 20 * dpr;
  let cx = R.right - margin - Math.max(w, nW) / 2;
  const nTop = R.top + margin;
  const top = nTop + nH;
  let bw = Math.max(w, nW) + 8 * dpr, bh = nH + h + 8 * dpr, bx = cx - bw / 2, by = nTop - 4 * dpr;
  if (rotation) { cx -= (bh - bw) / 2; bx = cx - bh / 2; bw = bh; }   // Turned: a square box (same right edge), so the arrow fits at any angle.
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(bx, by, bw, bh);
  northArrowBox = { left: bx, top: by, right: bx + bw, bottom: by + bh };
  placeRotateBox();
  ctx.save();
  if (rotation) {
    const mx = bx + bw / 2, my = by + bh / 2;
    ctx.translate(mx, my);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.translate(-mx, -my);
  }
  const tip = [cx, top], notch = [cx, top + h * 0.75], left = [cx - w / 2, top + h], right = [cx + w / 2, top + h];
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  poly([tip, left, notch], '#000');
  poly([tip, notch, right], '#fff');
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  [tip, left, notch, right].forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#000';
  ctx.fillText('N', cx - nW / 2, nTop);
  ctx.restore();
}

/**
 * Legend at the lower left of R: the title LEGEND, then one row per layer (LAYER1 first) with a check
 * box (checked = the layer is drawn; a click on the row turns it off or on), its symbol, in its color and size, and the Shape file name.  Point layers show their symbol, line
 * layers a line, polygon layers an outlined square.  A layer with COLOR_FIELD has its name and field, then
 * a row for each range or value.  Returns the legend's right edge (0 if none).
 */
/** The legend's fold arrow: pointing down while the legend is open, right while it is folded. */
function drawFoldArrow(x, cy, w, folded) {
  ctx.save();
  ctx.fillStyle = '#555';
  ctx.beginPath();
  if (folded) { ctx.moveTo(x + w * 0.2, cy - w / 2); ctx.lineTo(x + w, cy); ctx.lineTo(x + w * 0.2, cy + w / 2); }
  else { ctx.moveTo(x, cy - w * 0.35); ctx.lineTo(x + w, cy - w * 0.35); ctx.lineTo(x + w / 2, cy + w * 0.45); }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Whether canvas position p is on the legend's title row. */
function onLegendTitle(p) {
  const r = legendTitleRect;
  return !!r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
}

/** The folded layers of this data folder: {shape file name: true}. */
function readFoldedLayers() {
  try {
    const s = JSON.parse(localStorage.getItem(foldedKey) || '{}');
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};                          // Every list open.
  }
}

/** Whether only the name of layer k shows in the legend. */
function isLegendLayerFolded(k) {
  return foldedLayers[layerKey(cfg.layers[k])] === true;
}

/** Fold layer k's legend list to its name, or open it again (the layer stays on the map); remembered in this browser. */
function foldLegendLayer(k, folded) {
  const key = layerKey(cfg.layers[k]);
  if (folded) foldedLayers[key] = true; else delete foldedLayers[key];
  try { localStorage.setItem(foldedKey, JSON.stringify(foldedLayers)); } catch { /* Not saved: it still works now. */ }
  hideMapTip();
  setStatus(`${layerTitle(k)} ${folded ? 'folded in the legend; it is still on the map.' : 'opened in the legend.'}`);
  invalidate();
}

/** The layer whose legend fold arrow is at canvas position p, or -1. */
function legendFoldAt(p) {
  return legendFoldRects.findIndex((r) => r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
}

/** Fold the legend away to its title row, or open it again; remembered in this browser. */
function setLegendFolded(folded) {
  legendFolded = folded;
  try { localStorage.setItem('drawmap.legendFolded', folded ? '1' : '0'); } catch { /* Not saved: it still works now. */ }
  hideMapTip();
  setStatus(folded ? 'Legend folded: the arrow beside LEGEND opens it again.' : 'Legend open.');
  invalidate();
}

const LEGEND_TITLE = 'LEGEND';
const LEGEND_ROW_SCALE = 1;             // A legend row is this much of the text's line height (0.8 in DrawMapPC2 and DrawMap Web; a full line here, so a finger can hit a row's check box).
const LEGEND_FONT_SCALE = 0.85;         // The legend's text is smaller than the rest (0.8 in DrawMapPC2 and DrawMap Web).
function drawLegend(R) {
  legendRows = cfg ? cfg.layers.map(() => null) : [];
  legendTitleRect = null;
  legendTipRects = cfg ? cfg.layers.map(() => null) : [];
  legendFoldRects = cfg ? cfg.layers.map(() => null) : [];
  if (!cfg || !data) return 0;
  const pxPerMm = 96 * dpr / 25.4;
  const margin = 4 * pxPerMm, pad = 4 * dpr, gap = 6 * dpr;
  const sampleW = 8 * pxPerMm;
  ctx.font = uiFont(LEGEND_FONT_SCALE);
  ctx.textBaseline = 'middle';
  const textH = 15 * dpr * LEGEND_FONT_SCALE;
  const rows = legendOrder().flatMap((k) => {      // LAYER_ORDER_BOTTOM_TO_TOP, top layer first.
    const lc = cfg.layers[k];
    const size = dotPixels(k);
    const row = {
      k, first: true, hasSymbol: true,
      label: lc.shapePath.split(/[\\/]/).pop().replace(/\.shp$/i, ''),
      size, color: cssColor(lc.color), isLine: data.layers[k].isLine,
      polygon: /^POLYGON/.test(data.layers[k].shapeType), symbol: data.layers[k].symbolType,
      fill: lc.fill ? cssColor(lc.fill, lc.fillOpacity) : null,
      h: Math.max(textH * LEGEND_ROW_SCALE, Math.min(size, 3 * textH)) + 2 * dpr,
    };
    if (!lc.colorField) return [row];
    const list = [{ ...row, label: `${row.label} (${lc.colorField})`, hasSymbol: false, h: textH * LEGEND_ROW_SCALE + 2 * dpr }];
    if (!isLayerVisible(k)) return list;           // An unchecked layer's symbol list is collapsed.
    list[0].canFold = true;                        // The arrow beside its name folds the list; the layer stays on the map.
    if (isLegendLayerFolded(k)) return list;
    for (const g of lc.colorRanges) {
      list.push({ ...row, first: false, label: g.label, ...(row.polygon ? { fill: cssColor(g.color, lc.fillOpacity) } : { color: cssColor(g.color) }),
        ...(g.sizeMm > 0 ? { lineW: Math.max(1, g.sizeMm * 96 * dpr / 25.4) } : {}) });
    }
    if (data.layers[k].classCounts[0] > 0) list.push({ ...row, first: false, label: lc.otherLabel || 'other' });
    for (const g of lc.highlight || []) {            // LAYERn_HIGHLIGHT: a band under a line.
      const bandW = highlightPixels(lc);
      list.push({ ...row, first: false, label: g.label, band: cssColor(g.color, lc.highlightOpacity), bandW, h: Math.max(row.h, bandW + 2 * dpr) });
    }
    return list;
  });
  const textW = Math.max(...rows.map((r) => ctx.measureText(r.label).width));
  ctx.font = uiFont(LEGEND_FONT_SCALE, true);
  const titleW = ctx.measureText(LEGEND_TITLE).width, titleH = textH + 4 * dpr;
  ctx.font = uiFont(LEGEND_FONT_SCALE);
  const checkW = Math.max(9 * dpr, Math.round(textH * 0.75));
  const tipW = cfg.layers.some((_, k) => hasMapTip(k)) ? checkW + gap : 0;   // The column of MapTip bubbles.
  const sx = pad + checkW + gap + tipW;   // Symbol sample, right of the check box (and the MapTip bubble).
  const arrowW = Math.round(textH * 0.5), sideW = arrowW;   // The fold arrow at the upper left (as much room at the right, so LEGEND stays centered).
  const titleBoxW = titleW + 2 * (gap + sideW + pad);
  const shown = legendFolded ? [] : rows;   // Folded: the title row only.
  const boxW = legendFolded ? titleBoxW : Math.max(sx + sampleW + gap + textW + pad, pad + titleW + pad, titleBoxW);
  const boxH = pad + titleH + shown.reduce((s, r) => s + r.h, 0) + pad;
  const x0 = Math.round(R.left + margin), y0 = Math.round(R.bottom - margin - boxH);
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(x0, y0, boxW, boxH);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, Math.round(boxW) - 1, Math.round(boxH) - 1);
  ctx.font = uiFont(LEGEND_FONT_SCALE, true);
  ctx.fillStyle = '#000';
  ctx.fillText(LEGEND_TITLE, x0 + (boxW - titleW) / 2, y0 + pad + titleH / 2);
  legendTitleRect = { x: x0, y: y0, w: boxW, h: pad + titleH };
  drawFoldArrow(x0 + pad, y0 + pad + titleH / 2, arrowW, legendFolded);
  ctx.fillStyle = '#000';
  ctx.font = uiFont(LEGEND_FONT_SCALE);
  let y = y0 + pad + titleH;
  shown.forEach((r) => {
    const cx = x0 + sx + sampleW / 2, cy = y + r.h / 2;
    const visible = isLayerVisible(r.k);
    if (r.first) {
      legendRows[r.k] = { x: x0, y, w: boxW, h: r.h };
      drawCheckBox(Math.round(x0 + pad), Math.round(cy - checkW / 2), checkW, visible);
      if (hasMapTip(r.k)) {                                  // The MapTip bubble (on or off).
        const t = { x: Math.round(x0 + pad + checkW + gap), y: Math.round(cy - checkW / 2), w: checkW, h: checkW,
          hit: { x: x0 + pad + checkW + gap * 0.2, y, w: checkW + gap * 1.6, h: r.h } };   // Taps: the gaps beside it and the row's height.
        legendTipRects[r.k] = t;
        drawMapTipToggle(t.x, t.y, t.w, isMapTipOn(r.k), visible);
      }
      if (r.canFold) {                                       // The fold arrow, just left of the name.
        const ax = x0 + sx + sampleW - arrowW;
        drawFoldArrow(ax, cy, arrowW, isLegendLayerFolded(r.k));
        legendFoldRects[r.k] = { x: x0 + sx, y, w: sampleW + gap, h: r.h };   // Taps: all the room left of the name.
      }
    } else {
      legendRows[r.k].h += r.h;                             // A click on a range's row is a click on its layer.
    }
    ctx.fillStyle = r.color;
    ctx.strokeStyle = r.color;
    if (!r.hasSymbol) {
      // The first row of a layer with COLOR_FIELD: only its name.
    } else if (r.polygon) {
      const s = Math.min(sampleW, textH * LEGEND_ROW_SCALE) * 0.8;
      if (r.fill) {
        ctx.fillStyle = r.fill;
        ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
      }
      ctx.lineWidth = r.size;
      ctx.strokeRect(cx - s / 2, cy - s / 2, s, s);
    } else if (r.isLine) {
      if (r.band) {                             // LAYERn_HIGHLIGHT: the band, then the line over it.
        ctx.save();
        ctx.strokeStyle = r.band;
        ctx.lineWidth = r.bandW;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0 + sx + r.bandW / 2, cy);
        ctx.lineTo(x0 + sx + sampleW - r.bandW / 2, cy);
        ctx.stroke();
        ctx.restore();
      }
      ctx.lineWidth = r.lineW || r.size;   // lineW: INDEX_SIZE_MM.
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(x0 + sx, cy);
      ctx.lineTo(x0 + sx + sampleW, cy);
      ctx.stroke();
    } else {
      drawSymbol(ctx, r.symbol, cx, cy, Math.min(r.size, 3 * textH));
    }
    ctx.fillStyle = visible && isLayerInScale(r.k) ? '#000' : '#808080';   // Gray: off, or outside its scales.
    ctx.fillText(r.label, x0 + sx + sampleW + gap, cy);
    y += r.h;
  });
  drawLegendDropLine(x0, boxW);           // Dragging a row to reorder the layers.
  return x0 + boxW;
}

// ======================================================================================
// Modes: ID, Measure Dist, Window and Drag exclude each other.
function setCursor() {
  canvas.classList.toggle('cross', idMode || measureMode || zoomWindowMode || routeMode || copyMode || markupMode || driveMode || streetViewMode || elevMode);
  canvas.classList.toggle('grab', dragMode || rotateMode);
}

/** Drag: the left button held down on the map moves the map (same scale). */
function setDragMode(on) {
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on && driveMode) setDriveMode(false);
  dragMode = on;
  ui.drag.setAttribute('aria-pressed', String(on));
  setCursor();
  showPrompt(on ? DRAG_PROMPT : '');
}

/** The box at the top of the map; with onCancel (Lat-Lon, Elevation) it has a Cancel button in its lower right corner. */
function showPrompt(text, onCancel) {
  ui.prompt.textContent = text;
  if (text && onCancel) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'promptCancel';
    b.textContent = 'Cancel';
    b.onclick = onCancel;
    ui.prompt.append(b);
  }
  ui.prompt.hidden = text.length === 0;
  if (rotation) invalidate();           // The turned map's north arrow sits below the prompt.
}

function setIdMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on && driveMode) setDriveMode(false);
  idMode = on;
  if (!on) closeRecord();
  ui.id.setAttribute('aria-pressed', String(on));
  setCursor();
  ui.coords.textContent = on ? ID_PROMPT : '';
}

function setMeasureMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on && driveMode) setDriveMode(false);
  measureMode = on;
  ui.measure.setAttribute('aria-pressed', String(on && !measureArea));
  ui.area.setAttribute('aria-pressed', String(on && measureArea));
  ui.measureDone.hidden = !(measureMode || routeMode);
  ui.measureEnd.hidden = !(measureMode || routeMode);
  ui.measureProfile.hidden = !(measureMode && !measureArea && profileLayer() >= 0);   // Profile: with a contour layer.
  closeProfile();
  measureMouse = null;
  clearMeasurement();
  showPrompt(on ? (measureArea ? AREA_PROMPT : MEASURE_PROMPT) : '');
  setCursor();
  invalidate();
}

/** Remove every line (area): the one being tapped and the finished ones. */
function clearMeasurement() {
  measurePoints = [];
  measureDone = [];
  measureCount = 0;
  measureCurrentText = '';
  measureTotalFeet = 0;
  measureFinished = false;
  ui.measureBox.value = '';
  ui.measureBox.hidden = true;
}

/** The box: the finished lines (areas), then the one being tapped; the newest is scrolled into view. */
function showMeasureText() {
  const text = [...measureDone.map((d) => d.text), measureCurrentText].filter((t) => t.length > 0).join('\n\n');
  ui.measureBox.value = text;
  ui.measureBox.hidden = text.length === 0;
  ui.measureBox.style.top = (ui.prompt.offsetTop + ui.prompt.offsetHeight + 8) + 'px';
  ui.measureBox.scrollTop = ui.measureBox.scrollHeight;
}

/**
 * Done (or a right-click): the line (area) is finished and stays on the map and in the box, as
 * Line n (Area n); the tool stays on and the next tap starts another.  A line of one point (an
 * area of fewer than 3 corners) is dropped and its number used again.
 */
function finishMeasurement() {
  if (!measureMode || measurePoints.length === 0 || measureFinished) return;
  if (measurePoints.length >= (measureArea ? 3 : 2)) measureDone.push({ points: measurePoints, text: measureCurrentText });
  else measureCount--;
  measurePoints = [];
  measureCurrentText = '';
  measureTotalFeet = 0;
  measureFinished = true;
  showPrompt(measureArea ? AREA_DONE_PROMPT : MEASURE_DONE_PROMPT);
  showMeasureText();
  invalidate();
}

function setZoomWindowMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on && driveMode) setDriveMode(false);
  zoomWindowMode = on;
  zoomCornerSet = false;
  ui.zoomWindow.setAttribute('aria-pressed', String(on));
  setCursor();
  showPrompt(on ? ZOOM_PROMPT_1 : '');
  invalidate();
}

/** "1,234 ft (0.23 mi.)": whole feet, then miles to two decimals. */
function feetAndMiles(feet) {
  const mi = (feet / 5280).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${Math.round(feet).toLocaleString()} ft (${mi} mi.)`;
}

/** "Corners: 4    Perimeter:  1,234 ft (0.23 mi.)    Area:  12,345 sq ft ..." for a closed polygon. */
function areaLine(pts) {
  const sqFt = polygonAreaSqMeters(pts) / 0.09290304;
  return `Corners: ${pts.length}    Perimeter:  ${feetAndMiles(polygonPerimeterFeet(pts))}    Area:  ${areaText(sqFt)}`;
}

/** Geodetic perimeter of a closed polygon of {lat, lon} points, in feet. */
function polygonPerimeterFeet(pts) {
  if (pts.length < 2) return 0;
  let meters = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    meters += geodeticDistance(a.lat, a.lon, b.lat, b.lon);
  }
  return meters / 0.3048;
}

/** Distance (area false) or Area (true) chosen in the Tools list: on, switch, or off. */
function toggleMeasure(area) {
  closeToolsMenu();
  if (!data) return;
  if (measureMode && measureArea === area) { setMeasureMode(false); return; }
  measureArea = area;
  setMeasureMode(true);
}

// ---- Lat, Lon: go to a latitude and longitude ----
function askLatLon() {
  closeToolsMenu();
  if (!data) return;
  const dlg = $('latLonDlg'), latBox = $('latText'), lonBox = $('lonText'), note = $('latLonNote'), remove = $('latLonRemove');
  $('latLonHelp').textContent = `Decimal degrees, for example 44.3106 and -69.7795.  Latitude up to ${MAX_LAT}; ` +
    `longitude ${MIN_WEST} to ${MAX_WEST} west (the minus sign may be left out).  The point may be outside the map.`;
  latBox.value = lastLatText;
  lonBox.value = lastLonText;
  note.textContent = '';
  remove.hidden = !goTo;
  remove.onclick = () => { goTo = null; invalidate(); dlg.close('cancel'); };
  for (const b of [latBox, lonBox]) b.onkeydown = (e) => e.stopPropagation();   // Typing here is not a map shortcut.
  $('latLonCancel').onclick = () => dlg.close('cancel');
  $('latLonGo').onclick = (e) => {
    const r = parseLatLon(latBox.value, lonBox.value);
    if (r.error) { e.preventDefault(); note.textContent = r.error; return; }
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return;
      lastLatText = latBox.value.trim();
      lastLonText = lonBox.value.trim();
      goToLatLon(r.lat, r.lon);
    };
  };
  dlg.onclose = null;
  dlg.returnValue = '';
  dlg.showModal();
}

// ---- Copy Lat Lon: the next tap (not a drag) on the map copies that point ----
function setCopyMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on && driveMode) setDriveMode(false);
  copyMode = on;
  ui.copyLatLon.setAttribute('aria-pressed', String(on));
  showPrompt(on ? COPY_PROMPT : '', () => setCopyMode(false));
  setCursor();
}

/** "43.657012, -70.258134": latitude first, six decimals (about 10 cm); Go to Lat Lon and Google Maps take it. */
function latLonText(lat, lon) {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

/** A tap of Copy Lat Lon: copy the point and mark it with the pale yellow dot (the tool stays on for the next tap). */
function copyLatLonAt(p) {
  const ll = screenToLatLon(p), text = latLonText(ll.lat, ll.lon);
  goTo = { lat: ll.lat, lon: ll.lon };
  invalidate();
  const show = (note) => { if (copyMode) showPrompt(`Lat-Lon:  ${text}  (${note}).  Tap another spot, or Cancel.`, () => setCopyMode(false)); };   // In the box at the top, as Elevation.
  const done = () => show('copied');
  const failed = () => {
    show('not copied');
    showMessage('Lat-Lon', `This browser did not allow copying.  The point is ${text}`);
  };
  const oldWay = () => (copyTextOldWay(text) ? done() : failed());   // For browsers that refuse the clipboard API.
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, oldWay);
  else oldWay();
}

/** Copy text through a hidden text box (document.execCommand); true if the browser copied it. */
function copyTextOldWay(text) {
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0';
  document.body.appendChild(box);
  box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  box.remove();
  return ok;
}

/** Center the map on (lat, lon) at the current scale and mark it with the pale yellow dot. */
function goToLatLon(lat, lon) {
  goTo = { lat, lon };
  centerLon = lon;
  centerLat = lat;
  setZoom(zoomFactor);                 // Records the view (for Prev) and redraws.
  setStatus(`Go to:  Lat ${lat.toFixed(6)}  Lon ${lon.toFixed(6)}`);
}

function addMeasurePoint(p) {
  if (mapScale <= 0) return;
  if (measurePoints.length === 0) {      // A new line (or area): it gets the next number.
    if (measureFinished) {
      measureFinished = false;
      showPrompt(measureArea ? AREA_PROMPT : MEASURE_PROMPT);
    }
    measureCount++;
    measureTotalFeet = 0;
    measureCurrentText = `${measureArea ? 'Area' : 'Line'} ${measureCount}:`;
  }
  const pt = screenToLatLon(p);
  measurePoints.push(pt);
  if (measureArea) {
    measureCurrentText = `Area ${measureCount}:  ` + (measurePoints.length >= 3 ? areaLine(measurePoints) : '(at least 3 corners)');
  } else if (measurePoints.length >= 2) {
    const a = measurePoints[measurePoints.length - 2];
    const feet = geodeticDistance(a.lat, a.lon, pt.lat, pt.lon) / 0.3048;
    measureTotalFeet += feet;
    const bearing = quadrantBearing(geodeticAzimuth(a.lat, a.lon, pt.lat, pt.lon));
    measureCurrentText += `\n  Segment ${measurePoints.length - 1}, ${bearing}, ${feetAndMiles(feet)}    Total:  ${feetAndMiles(measureTotalFeet)}`;
  }
  showMeasureText();
  invalidate();
}

function zoomWindowClick(button, p, minPx = 3 * dpr) {
  if (mapScale <= 0) return;
  if (button === 0) {
    zoomCorner = screenToLatLon(p);
    zoomCornerSet = true;
    zoomMouse = p;
    showPrompt(ZOOM_PROMPT_2);
    invalidate();
  } else if (button === 2 && zoomCornerSet) {
    const a = toScreen(zoomCorner.lon, zoomCorner.lat);
    const rectW = Math.abs(p.x - a.x), rectH = Math.abs(p.y - a.y);
    if (rectW < minPx || rectH < minPx) return;            // Too small: wait for another try.
    const b = screenToLatLon(p);
    const m = marginPx();
    const ratio = Math.min(Math.max(1, W - 2 * m) / rectW, Math.max(1, H - 2 * m) / rectH);
    centerLon = (zoomCorner.lon + b.lon) / 2;
    centerLat = (zoomCorner.lat + b.lat) / 2;
    // Window stays on for the next box (tap Window again to stop).
    zoomCornerSet = false;
    showPrompt(ZOOM_PROMPT_1);
    setZoom(zoomFactor * ratio);
  }
}

// ---- Route ----
// Fastest route between two tapped points on the roads of ROADS_SHAPEFILE, read from the road
// network file (.rgraph) that the Windows DrawMap builds.  The same search as the Windows DrawMap.
function routeToolName() { return routeMulti ? 'Multi-Stop' : 'Start-Stop'; }
function routePrompt1() { return `${routeToolName()}: tap the START point.  End stops ${routeToolName()}.`; }
function routePrompt2() { return `${routeToolName()}: now tap the STOP point.`; }
const ROUTE_PROMPT_3 = 'Multi-Stop: tap the NEXT stop to extend the route.  Done finishes this route; End stops Multi-Stop.';
function routePromptDone() { return `${routeToolName()}: tap the START point of a new route, or End to stop.  ✕ removes the route.`; }
const ROUTE_COLOR = 'rgba(0,90,255,0.82)';
const MAX_SNAP_FEET = 3281;           // 1,000 m, as in routeworker.js.

let routeWorker = null;
const routePending = new Map();
let routeNextId = 1;
function routeRequest(type, payload) {
  if (!routeWorker) {
    routeWorker = new Worker(new URL('./routeworker.js?v=67', import.meta.url), { type: 'module' });
    routeWorker.onmessage = (e) => {
      const m = e.data, p = routePending.get(m.id);
      if (!p) return;
      routePending.delete(m.id);
      if (m.type.endsWith('Error')) p.reject(new Error(m.message)); else p.resolve(m);
    };
    routeWorker.onerror = (e) => {
      for (const p of routePending.values()) p.reject(new Error(e.message || 'The routing worker failed.'));
      routePending.clear();
    };
  }
  const id = routeNextId++;
  return new Promise((resolve, reject) => {
    routePending.set(id, { resolve, reject });
    routeWorker.postMessage({ ...payload, type, id });
  });
}

/** After loading: Route is in the Tools list when the configuration has ROADS_SHAPEFILE. */
function setupRouting(c) {
  for (const b of [ui.route, ui.multiStop, ui.driveTime, ui.rings]) {
    b.disabled = !data || !c.routing;
    b.title = c.routing ? '' : 'Not set up in the config file (ROADS_SHAPEFILE)';
  }
}

/** Load the road network the first time Route is chosen.  Resolves to true when it is ready. */
function ensureRouting() {
  if (routeReady) return Promise.resolve(true);
  if (routeLoading) return routeLoading;
  const c = cfg;
  if (!c || !c.routing) return Promise.resolve(false);
  if (!c.routing.desc) {
    showMessage('DrawMap - routing', `Route is not available: the road network file ${c.routing.graphName} was not found in the folder.  ` +
      'Open the same configuration once in the Windows DrawMap to build it, then put it beside the roads Shape file.');
    return Promise.resolve(false);
  }
  const myLoad = ++routeLoadId;
  const base = loadStatus;
  setStatus(base + '   Loading the road network...');
  routeLoading = routeRequest('load', { desc: c.routing.desc, penaltyFactor: c.routing.penaltyFactor }).then((res) => {
    if (myLoad !== routeLoadId) return false;
    routeReady = true;
    loadStatus = base + `   Routing ready (${(res.ms / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s).`;
    if (ui.status.textContent.startsWith(base)) setStatus(loadStatus);
    return true;
  }, (err) => {
    if (myLoad !== routeLoadId) return false;
    routeLoading = null;                // Try again the next time Route is chosen.
    setStatus(base);
    showMessage('DrawMap - routing', 'The road network could not be loaded:\n' + err.message);
    return false;
  });
  return routeLoading;
}

/** Route > Start-Stop (multi false) or Multi-Stop (true) chosen in the Tools list: on (loading the network if needed), switch, or off. */
async function toggleRoute(multi) {
  if (!data || !cfg.routing) return;
  if (routeMode && routeMulti === multi) { setRouteMode(false); return; }
  if (routeMode) setRouteMode(false);
  routeMulti = multi;
  setRouteMode(true);
  if (routeReady) return;
  showPrompt(routeToolName() + ': downloading the road network...');
  const ok = await ensureRouting();
  if (!routeMode) return;
  if (ok) showPrompt(routeStart ? routePrompt2() : routeExtending ? ROUTE_PROMPT_3 : routePrompt1());
  else setRouteMode(false);
}

function setRouteMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on && driveMode) setDriveMode(false);
  if (on) { clearDriveArea(); clearRoute(); }   // A new Route starts with no route (Start-Stop: no list either).
  routeMode = on;
  routeStart = null;
  routeExtending = false;               // A new Route starts a new route.
  ui.route.setAttribute('aria-pressed', String(on && !routeMulti));
  ui.multiStop.setAttribute('aria-pressed', String(on && routeMulti));
  ui.measureDone.hidden = !(measureMode || routeMode);
  ui.measureEnd.hidden = !(measureMode || routeMode || driveMode);
  showPrompt(on ? routePrompt1() : '');
  setCursor();
  positionRouteBox();
  invalidate();
}

/** Done (or a right-click): finish this route; it stays drawn and listed, the tool stays on, and the next tap starts a new route. */
function finishRoute() {
  if (!routeMode || routeBusy) return;
  routeStart = null;
  routeExtending = false;
  showPrompt(routePromptDone());
  positionRouteBox();
  invalidate();
}

function clearRoute() {
  routeLegs = [];
  routeHistory = [];
  routeExtending = false;
  routeStart = null;
  ui.routeText.textContent = '';
  ui.routeBox.hidden = true;
  invalidate();
}

function positionRouteBox() {
  ui.routeBox.style.top = (ui.prompt.hidden ? 8 : ui.prompt.offsetTop + ui.prompt.offsetHeight + 8) + 'px';
}

/**
 * Export to Google (under the route's text): open Google Maps driving directions in a new tab from
 * the route's start, through its stops, to its end (as DrawMapPC2).
 */
const GOOGLE_MAX_STOPS = 9;             // Waypoints a Google Maps directions link takes.
function exportRouteToGoogle() {
  if (routeLegs.length === 0) { showMessage('Export to Google', 'You must first have a Route to export.'); return; }
  const points = [routeLegs[0].start, ...routeLegs.map((leg) => leg.finish)];
  const stops = points.length - 2;
  const ll = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  let url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving' +
    `&origin=${ll(points[0])}&destination=${ll(points[points.length - 1])}`;
  const between = points.slice(1, 1 + Math.min(GOOGLE_MAX_STOPS, Math.max(0, stops))).map(ll);
  if (between.length > 0) url += '&waypoints=' + between.join('%7C');
  window.open(url, '_blank', 'noopener');
  if (stops > GOOGLE_MAX_STOPS) {
    showMessage('Export to Google', `Google Maps takes at most ${GOOGLE_MAX_STOPS} stops between the start and the end; this route has ${stops}.  ` +
      `The first ${GOOGLE_MAX_STOPS} stops and the end were sent.`);
  }
}

async function routeClick(p) {
  // First tap = start point, second = stop (then find the route).  Multi-Stop: each later tap adds
  // a leg from the current end to the point tapped.  Start-Stop: the next tap starts a new route.
  if (!routeReady || routeBusy || mapScale <= 0) return;
  const clicked = screenToLatLon(p);
  routeBusy = true;
  try {
    if (!routeExtending && !routeStart) {
      const s = (await routeRequest('snap', clicked)).point;
      if (!routeMode) return;
      if (!s) {
        showPrompt(`${routeToolName()}: no drivable road within ${MAX_SNAP_FEET.toLocaleString()} ft of that point.  Tap the START point again.`);
        return;
      }
      routeStart = s;
      routeLegs = [];
      if (routeMulti) ui.routeBox.hidden = true;     // Start-Stop keeps the earlier routes listed.
      showPrompt(routePrompt2());
      invalidate();
      return;
    }
    const from = routeExtending ? routeLegs[routeLegs.length - 1].finish : routeStart;
    const info = (await routeRequest('route', { from, to: clicked })).info;
    if (!routeMode) return;
    if (routeExtending) {
      // A further leg: if it fails, the route so far stays and another point can be tapped.
      if (!info.found) {
        showPrompt('Multi-Stop: ' + (info.snapFailed ? info.message : 'no route to that point. ' + info.message) + '  Tap another NEXT stop, or Done.');
        return;
      }
      routeLegs.push(info);
      showPrompt(ROUTE_PROMPT_3);
      showRouteText();
      fitRoute();
      invalidate();
      return;
    }
    routeStart = null;
    if (info.snapFailed) {
      showPrompt(`${routeToolName()}: ${info.message}  Tap the START point again.`);
      invalidate();
      return;
    }
    if (!info.found) {
      showPrompt(routePrompt1());
      showRouteLines([['No route found.', info.message]], true);
      invalidate();
      return;
    }
    routeLegs = [info];
    routeExtending = routeMulti;        // Start-Stop: the route is finished; the next tap starts a new one.
    showPrompt(routeMulti ? ROUTE_PROMPT_3 : routePromptDone());
    showRouteText();
    fitRoute();
    invalidate();
  } catch (err) {
    showMessage('DrawMap - routing', err.message);
  } finally {
    routeBusy = false;
  }
}

/** "1 h 05 min", "12 min" or "45 s". */
function formatTime(seconds) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Miles, or feet under a tenth of a mile (for how far a tapped point is from the road). */
function formatDistance(meters) {
  const miles = meters / 1609.344;
  if (miles < 0.1) return `${Math.round(meters / 0.3048).toLocaleString()} ft`;
  return `${miles.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`;
}

/** Miles to two decimals: "1.25 mi". */
function miles(meters) {
  return `${(meters / 1609.344).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
}

/**
 * The box: for each leg its distance and time (from the second leg on, also the totals), then its
 * streets; after the first leg each street also shows the total distance from the start.  A line
 * follows every leg.  Start-Stop: each route found is added as "Route n" below the earlier ones.
 */
function showRouteText() {
  const blocks = [];
  let totalMeters = 0, totalSeconds = 0, n = 0;
  routeLegs.forEach((info, leg) => {
    const lines = [];
    totalMeters += info.meters;
    totalSeconds += info.seconds;
    if (leg === 0) {
      lines.push(`${routeLegs.length === 1 ? 'Fastest route' : 'Leg 1'}:  ${miles(info.meters)},  ${formatTime(info.seconds)}`);
      lines.push(`Start ${formatDistance(info.startSnapMeters)} and end ${formatDistance(info.finishSnapMeters)} from the points tapped.`);
    } else {
      lines.push(`Leg ${leg + 1}:  ${miles(info.meters)},  ${formatTime(info.seconds)}     Total:  ${miles(totalMeters)},  ${formatTime(totalSeconds)}`);
      lines.push(`End ${formatDistance(info.finishSnapMeters)} from the point tapped.`);
    }
    if (info.movedToMainNetwork) {
      lines.push('(The nearest road to a tapped point is not joined to the road network;', ' the nearest joined road was used.)');
    }
    lines.push('');
    let running = totalMeters - info.meters;
    for (const s of info.steps) {
      n++;
      running += s.meters;
      lines.push(`${String(n).padStart(3)}. ${s.name}  -  ${miles(s.meters)}` + (leg === 0 ? '' : `    Total:  ${miles(running)}`));
    }
    blocks.push(lines);
  });
  if (routeMulti) {
    showRouteLines(blocks, false);
  } else {
    routeHistory.push([`Route ${routeHistory.length + 1}:`, ...blocks[0]]);
    showRouteLines(routeHistory, false);
  }
}

/** Show blocks of lines in the route box, with a line after each block (wrap = false), or wrapped text. */
function showRouteLines(blocks, wrap) {
  const box = ui.routeText;
  box.replaceChildren();
  for (const lines of blocks) {
    box.append(lines.join('\n'));
    if (!wrap) box.append(document.createElement('hr'));
  }
  box.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
  ui.routeExport.hidden = routeLegs.length === 0;
  ui.routeBox.hidden = false;
  positionRouteBox();
  ui.routeBox.scrollTop = ui.routeBox.scrollHeight;     // Show the newest leg.
}

/** Zoom out (keeping the scale if it already fits) so the whole route is on screen. */
function fitRoute() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const leg of routeLegs) {
    for (const [lon, lat] of leg.path) {
      if (lon < minX) minX = lon;
      if (lon > maxX) maxX = lon;
      if (lat < minY) minY = lat;
      if (lat > maxY) maxY = lat;
    }
  }
  if (minX === Infinity) return;
  computeTransform(W, H);
  const a = toScreen(minX, maxY), b = toScreen(maxX, minY);
  const m = marginPx();
  if (a.x >= m && a.y >= m && b.x <= W - m && b.y <= H - m) return;
  const rectW = Math.max(1, b.x - a.x), rectH = Math.max(1, b.y - a.y);
  const ratio = Math.min(Math.max(1, W - 2 * m) / rectW, Math.max(1, H - 2 * m) / rectH) * 0.9;
  centerLon = (minX + maxX) / 2;
  centerLat = (minY + maxY) / 2;
  setZoom(zoomFactor * Math.min(1, ratio));
}

function drawRoute() {
  if (routeStart) drawRouteDot(routeStart, '#32cd32');
  if (!routeLegs.length) return;
  ctx.strokeStyle = ROUTE_COLOR;
  ctx.lineWidth = 5 * dpr;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const leg of routeLegs) {
    ctx.beginPath();
    leg.path.forEach(([lon, lat], i) => {
      const s = toScreen(lon, lat);
      if (i === 0) ctx.moveTo(s.x + dragOffset.x, s.y + dragOffset.y); else ctx.lineTo(s.x + dragOffset.x, s.y + dragOffset.y);
    });
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  drawRouteDot(routeLegs[0].start, '#32cd32');
  for (let i = 0; i < routeLegs.length - 1; i++) drawRouteDot(routeLegs[i].finish, '#ffffff');   // Points between legs.
  drawRouteDot(routeLegs[routeLegs.length - 1].finish, '#ff0000');
}
function drawRouteDot(p, color, radius = 6) {
  const s = toScreen(p.lon, p.lat), r = radius * dpr;
  ctx.beginPath();
  ctx.ellipse(s.x + dragOffset.x, s.y + dragOffset.y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#000';
  ctx.lineWidth = dpr;
  ctx.stroke();
}

// ---- Show > Area within time limit, and Area by time rings (as DrawMapPC2) ----
// Area within time limit: tap a point, then type one or more numbers of minutes (for example 5,
// 10, 15): the roads that can be reached from it in each time are shaded green, orange, red,
// purple and blue.  Area by time rings: tap a point, then tick 5 to 10 and/or 10 to 15 minutes:
// only the roads first reached in that time are shaded (orange, red); nothing past 15 minutes.
// The box lists the miles of road in each.  The Route tools' road network is used (downloaded the
// first time).  Another tap replaces the area; End stops the tool; ✕ removes the area.
const DRIVE_COLORS = ['rgba(0,170,60,0.86)', 'rgba(255,150,0,0.86)', 'rgba(220,30,30,0.86)', 'rgba(150,60,200,0.86)', 'rgba(0,110,230,0.86)'];
const DRIVE_COLOR_NAMES = ['green', 'orange', 'red', 'purple', 'blue'];
const DRIVE_MAX_MINUTES = 120;
let driveMode = false, driveInfo = null, driveBusy = false, driveMinutesText = '5, 10, 15';
let driveBeyond = false;                // True: driveMode is Area by time rings.
let ring10 = true, ring15 = true;       // The rings last ticked.
function driveToolName() { return driveBeyond ? 'Area by time rings' : 'Area within time limit'; }
function drivePrompt() {
  return driveBeyond ? 'Area by time rings: tap the starting point, then tick the rings.  End stops it; ✕ removes the area.'
    : 'Area within time limit: tap the starting point, then type the minutes.  End stops it; ✕ removes the area.';
}

/** Area within time limit (beyond false) or Area by time rings (true) chosen in the Tools list: on (loading the network if needed), switch, or off. */
async function toggleDrive(beyond) {
  if (!data || !cfg.routing) return;
  if (driveMode && driveBeyond === beyond) { setDriveMode(false); return; }
  if (driveMode) setDriveMode(false);
  driveBeyond = beyond;
  setDriveMode(true);
  if (routeReady) return;
  showPrompt(driveToolName() + ': downloading the road network...');
  const ok = await ensureRouting();
  if (!driveMode) return;
  if (ok) showPrompt(drivePrompt());
  else setDriveMode(false);
}

/** The ring color: orange for the 5 to 10 minute ring, red for 10 to 15. */
function beyondColorIndex(minutes) { return minutes <= 10 ? 1 : 2; }

function setDriveMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  if (on) { clearRoute(); clearDriveArea(); }
  driveMode = on;
  ui.driveTime.setAttribute('aria-pressed', String(on && !driveBeyond));
  ui.rings.setAttribute('aria-pressed', String(on && driveBeyond));
  ui.measureDone.hidden = !(measureMode || routeMode);
  ui.measureEnd.hidden = !(measureMode || routeMode || driveMode);
  showPrompt(on ? drivePrompt() : '');
  setCursor();
  positionRouteBox();
  invalidate();
}

function clearDriveArea() {
  if (!driveInfo) return;
  driveInfo = null;
  ui.routeText.textContent = '';
  ui.routeBox.hidden = true;
  invalidate();
}

/** The numbers in text (commas, spaces or semicolons between them), smallest first: {values} or {error}. */
function parseDriveMinutes(text) {
  const values = [];
  for (const part of text.split(/[\s,;]+/).filter((s) => s.length > 0)) {
    const v = Number(part);
    if (!Number.isFinite(v)) return { error: `"${part}" is not a number.` };
    if (v <= 0 || v > DRIVE_MAX_MINUTES) return { error: `Each number of minutes must be more than 0 and at most ${DRIVE_MAX_MINUTES}.` };
    if (!values.includes(v)) values.push(v);
  }
  if (values.length === 0) return { error: 'Type at least one number of minutes.' };
  if (values.length > DRIVE_COLORS.length) return { error: `Type at most ${DRIVE_COLORS.length} numbers.` };
  return { values: values.sort((a, b) => a - b) };
}

/** Ask for the minutes: the numbers, or null if the user cancels. */
function askDriveMinutes() {
  return new Promise((resolve) => {
    const dlg = $('dtDlg'), input = $('dtMinutes'), note = $('dtNote');
    let answer = null;
    input.value = driveMinutesText;
    note.textContent = '';
    $('dtOk').onclick = (e) => {
      e.preventDefault();
      const r = parseDriveMinutes(input.value);
      if (r.error) { note.textContent = r.error; return; }
      answer = r.values;
      driveMinutesText = r.values.join(', ');
      dlg.close('ok');
    };
    $('dtCancel').onclick = () => dlg.close('cancel');
    dlg.onclose = () => resolve(answer);
    dlg.showModal();
  });
}

/** Ask for the rings: [10] (5 to 10 minutes), [15] (10 to 15) or both, or null if the user cancels. */
function askRingMinutes() {
  return new Promise((resolve) => {
    const dlg = $('ringsDlg'), a = $('ring10'), b = $('ring15'), note = $('ringsNote');
    let answer = null;
    a.checked = ring10;
    b.checked = ring15;
    note.textContent = '';
    $('ringsOk').onclick = (e) => {
      e.preventDefault();
      if (!a.checked && !b.checked) { note.textContent = 'Tick at least one.'; return; }
      ring10 = a.checked;
      ring15 = b.checked;
      answer = [...(ring10 ? [10] : []), ...(ring15 ? [15] : [])];
      dlg.close('ok');
    };
    $('ringsCancel').onclick = () => dlg.close('cancel');
    dlg.onclose = () => resolve(answer);
    dlg.showModal();
  });
}

async function driveClick(p) {
  if (!routeReady || driveBusy || mapScale <= 0) return;
  const clicked = screenToLatLon(p);
  driveBusy = true;
  try {
    const s = await routeRequest('snap', clicked);
    if (!s.point) {
      showPrompt(`${driveToolName()}: no drivable road within ${MAX_SNAP_FEET.toLocaleString()} ft of that point.  Tap another point.`);
      return;
    }
    const minutes = driveBeyond ? await askRingMinutes() : await askDriveMinutes();
    if (!minutes || !driveMode) return;                // Cancel in the box skips this tap.
    const info = (await routeRequest(driveBeyond ? 'driveRings' : 'driveTime', { from: clicked, minutes })).info;
    if (!driveMode) return;
    if (!info.found) {
      showPrompt(`${driveToolName()}: ${info.message}  Tap another point.`);
      return;
    }
    driveInfo = info;
    showPrompt(drivePrompt());
    showDriveText();
    fitDriveArea();
    invalidate();
  } catch (err) {
    showMessage(driveToolName(), 'The area could not be worked out: ' + err.message);
  } finally {
    driveBusy = false;
  }
}

function showDriveText() {
  const lines = [`${driveToolName()} from ${driveInfo.start.lat.toFixed(6)}, ${driveInfo.start.lon.toFixed(6)}`];
  if (driveInfo.snapMeters >= 1) lines.push(`(moved ${formatDistance(driveInfo.snapMeters)} to the nearest road)`);
  const mi = (m) => (m / 1609.344).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  driveInfo.bands.forEach((b, i) => {
    if (driveBeyond) {
      lines.push(`${String(b.fromMinutes).padStart(2)} to ${String(b.minutes).padStart(2)} min  ${DRIVE_COLOR_NAMES[beyondColorIndex(b.minutes)].padEnd(7)} ${mi(b.meters)} mi of road`);
    } else {
      lines.push(`${String(b.minutes).padStart(4)} min  ${DRIVE_COLOR_NAMES[i].padEnd(7)} ${mi(b.meters)} mi of road`);
    }
  });
  if (!driveInfo.onMainNetwork) lines.push('This road is not joined to the main road network.');
  ui.routeText.textContent = lines.join('\n');
  ui.routeText.style.whiteSpace = 'pre';
  ui.routeExport.hidden = true;
  ui.routeBox.hidden = false;
  positionRouteBox();
}

/** Zoom out (keeping the scale if it already fits) so the whole area is on screen. */
function fitDriveArea() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const band of driveInfo.bands) {
    const c = band.coords;
    for (let i = 0; i < c.length; i += 2) {
      if (c[i] < minX) minX = c[i];
      if (c[i] > maxX) maxX = c[i];
      if (c[i + 1] < minY) minY = c[i + 1];
      if (c[i + 1] > maxY) maxY = c[i + 1];
    }
  }
  if (minX === Infinity) return;
  computeTransform(W, H);
  const a = toScreen(minX, maxY), b = toScreen(maxX, minY);
  const m = marginPx();
  if (a.x >= m && a.y >= m && b.x <= W - m && b.y <= H - m) return;
  const rectW = Math.max(1, b.x - a.x), rectH = Math.max(1, b.y - a.y);
  const ratio = Math.min(Math.max(1, W - 2 * m) / rectW, Math.max(1, H - 2 * m) / rectH) * 0.9;
  centerLon = (minX + maxX) / 2;
  centerLat = (minY + maxY) / 2;
  setZoom(zoomFactor * Math.min(1, ratio));
}

function drawDriveArea() {
  if (!driveInfo) return;
  ctx.lineWidth = 6 * dpr;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // The longest time first, so each shorter time is drawn over it.
  for (let i = driveInfo.bands.length - 1; i >= 0; i--) {
    const { coords, starts, minutes } = driveInfo.bands[i];
    ctx.strokeStyle = DRIVE_COLORS[driveBeyond ? beyondColorIndex(minutes) : i];
    ctx.beginPath();
    for (let k = 0; k < starts.length - 1; k++) {
      for (let j = starts[k]; j < starts[k + 1]; j++) {
        const s = toScreen(coords[2 * j], coords[2 * j + 1]);
        if (j === starts[k]) ctx.moveTo(s.x + dragOffset.x, s.y + dragOffset.y); else ctx.lineTo(s.x + dragOffset.x, s.y + dragOffset.y);
      }
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  drawRouteDot(driveInfo.start, '#ffffff', driveBeyond ? 12 : 6);   // Time rings: a dot twice the size.
}

// ---- ID ----
const ID_PREFER_POINT_FEET = 25;   // A point (intersection) this close to the street found is shown instead.

// ID: a click inside a polygon counts as this many CSS pixels from it, so a point or line closer still wins.
const ID_INSIDE_PX = 5;

async function identify(p) {
  // ID mode stays on, so the user can identify one feature after another: the record window does
  // not block the map, and each new click closes it and opens it again with the new record.
  closeRecord();
  computeTransform(W, H);
  const v = currentView(0, { x: 0, y: 0 });
  const halves = cfg.layers.map((_, k) => dotPixels(k) / 2);
  const mpp = metersPerPixel();
  const preferPx = mpp > 0 ? ID_PREFER_POINT_FEET * 0.3048 / mpp : 0;
  const sel = (await request('nearest', { view: v, x: p.x, y: p.y, halves, preferPx, insidePx: ID_INSIDE_PX * dpr, hidden: cfg.layers.map((_, k) => !isLayerDrawn(k)) })).result;
  if (!sel) {
    showMessage('ID', 'There is no map feature in the map area.');
    return;
  }
  highlight = sel;
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => { highlight = null; invalidate(); }, HIGHLIGHT_MS);
  invalidate();

  idBusy = true;
  document.body.style.cursor = 'progress';
  let rec;
  try {
    rec = await request('record', { layerIndex: sel.layerIndex, record: sel.record });
  } catch (err) {
    showMessage('ID', err.message);
    return;
  } finally {
    idBusy = false;
    document.body.style.cursor = '';
  }
  showRecord(sel, rec);
}

function showRecord(sel, rec) {
  $('recordTitle').textContent = `DBF Record ${sel.record.toLocaleString()}`;
  $('recordInfo').textContent = `${cfg.layers[sel.layerIndex].displayName}\n` +
    `Record ${sel.record.toLocaleString()}   Lat ${sel.lat.toFixed(6)}   Lon ${sel.lon.toFixed(6)}` +
    (rec.deleted ? '\n(This record is marked as deleted in the .DBF file.)' : '');
  const body = $('recordTable').tBodies[0];
  body.innerHTML = '';
  for (const f of rec.fields) {
    const tr = body.insertRow();
    tr.insertCell().textContent = f.name;
    tr.insertCell().textContent = f.value;
  }
  $('recordCopy').onclick = () => {
    navigator.clipboard.writeText(rec.fields.map((f) => `${f.name}\t${f.value}`).join('\n')).catch(() => {});
  };
  // Close keeps ID on for the next tap; Cancel (or Esc) ends ID.
  const dlg = $('recordDlg');
  dlg.oncancel = () => { dlg.returnValue = 'cancel'; };
  dlg.onclose = () => { if (dlg.returnValue === 'cancel' && idMode) setIdMode(false); };
  dlg.returnValue = '';
  dlg.classList.add('sheet');      // Non-modal, along the bottom of the screen, so the map can still be clicked.
  dlg.show();
}

/** ID: close the record window, if open, without ending ID (a new click replaces it, or ID was ended). */
function closeRecord() {
  const dlg = $('recordDlg');
  if (dlg.open) dlg.close('replaced');
}

function showMessage(title, text) {
  $('msgTitle').textContent = title;
  $('msgText').textContent = text;
  const dlg = $('msgDlg');
  if (!dlg.open) dlg.showModal();
}

function setStatus(text) {
  ui.status.textContent = text;
  ui.status.title = text;
}

// ======================================================================================
// Mouse and keyboard
// ---- Rotate ----
/** A screen vector (device pixels) turned back into the map frame. */
function unturn(x, y) {
  if (!rotation) return { x, y };
  const a = -rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** The map-frame position (north up) under a screen position. */
function toFrame(p) {
  if (!rotation) return p;
  const v = unturn(p.x - W / 2, p.y - H / 2);
  return { x: W / 2 + v.x, y: H / 2 + v.y };
}

/** Turn the drawing context about the middle of the map (the map is drawn north up after this). */
function turnContext() {
  if (!rotation) return;
  ctx.translate(W / 2, H / 2);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.translate(-W / 2, -H / 2);
}

/** Draw a text (draw()) turned back about (x, y), so it reads upright on the turned map. */
function uprightAt(x, y, draw) {
  if (!rotation) { draw(); return; }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-rotation * Math.PI / 180);
  ctx.translate(-x, -y);
  draw();
  ctx.restore();
}

function pointerAngle(p) { return Math.atan2(p.y - H / 2, p.x - W / 2); }

function onNorthArrow(p) {
  const b = northArrowBox;
  return !!b && p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;
}

/** Set the rotation (degrees clockwise, kept from 0 to 360). */
function setRotation(deg) {
  if (!Number.isFinite(deg)) return;
  let r = ((deg % 360) + 360) % 360;
  if (Math.abs(r) < 1e-9 || Math.abs(r - 360) < 1e-9) r = 0;
  if (r === rotation) return;
  rotation = r;
  showRotation();
  invalidate();
}

/** The degrees box below Rotate: shown while Rotate is on or the map is turned. */
function showRotation() {
  const box = ui.rotateDeg;
  box.hidden = rotation === 0 && !rotateMode;
  if (document.activeElement !== box) box.value = `${Math.round(rotation * 10) / 10}°`;
}

/** The Rotate button and the degrees box go just below the north arrow. */
function placeRotateBox() {
  const b = northArrowBox, el = ui.rotateBox;
  el.hidden = !data || !b;
  if (el.hidden) return;
  el.style.left = `${(b.left + b.right) / 2 / dpr - el.offsetWidth / 2}px`;
  el.style.top = `${b.bottom / dpr + 6}px`;
}

function setRotateMode(on) {
  if (on === rotateMode) return;
  rotateMode = on;
  ui.rotate.setAttribute('aria-pressed', String(on));
  setCursor();
  showRotation();
  showPrompt(on ? 'Rotate: drag one finger on the map to turn it, or type the degrees below Rotate.  Tap the North arrow for north up.' : '');
}

function endRotateDrag() {
  if (!rotating) return;
  rotating = null;
  canvas.classList.remove('move');
  invalidate();                        // The map is drawn again, with its street labels upright.
}

/** North arrow: north back up; the degrees box goes away. */
function northUp() {
  setRotateMode(false);
  setRotation(0);
  showRotation();
}

ui.rotate.onclick = () => {
  if (!data) return;
  if (!rotateMode) endOtherTools(ui.rotate);
  setRotateMode(!rotateMode);
};
ui.rotateDeg.onkeydown = (e) => {
  e.stopPropagation();                 // Typing here is not a map shortcut.
  if (e.key === 'Enter') {
    e.preventDefault();
    setRotation(parseFloat(ui.rotateDeg.value.replace(/[^\d.+-]/g, '')));
    ui.rotateDeg.blur();
    showRotation();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    ui.rotateDeg.blur();
    showRotation();
  }
};
ui.rotateDeg.onfocus = () => ui.rotateDeg.select();
ui.rotateDeg.onblur = () => showRotation();

function eventPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr };
}

// One finger (or the left mouse button) drags the map; two fingers pinch to zoom; a double-tap
// zooms in on the tapped place.  In Zoom to a box mode a drag draws the box instead.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const mmPx = (mm) => mm * 96 * dpr / 25.4;

/** Set the zoom so that ll (a Lat/Lon) is drawn at the screen point p.  No redraw is started. */
function placeAt(ll, p, z) {
  zoomFactor = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  computeTransform(W, H);
  centerLon = ll.lon - (p.x - W / 2) / (cosLat * mapScale);
  centerLat = ll.lat + (p.y - H / 2) / mapScale;
}

/** Zoom to z keeping the place under the screen point p where it is. */
function zoomAbout(p, z) {
  computeTransform(W, H);
  placeAt(screenToLatLon(p), p, z);
  followZoomed();
  setZoom(zoomFactor);
}

function startPinch() {
  if (dragging) endDrag();
  if (rotating) endRotateDrag();
  if (zoomWindowMode && zoomCornerSet) { zoomCornerSet = false; showPrompt(ZOOM_PROMPT_1); }
  const [a, b] = [...touches.values()].map(toFrame);
  computeTransform(W, H);
  pinch = { d0: Math.max(1, dist(a, b)), z0: zoomFactor, ll0: screenToLatLon(mid(a, b)) };
  lastTap = null;
}

function movePinch() {
  const [a, b] = [...touches.values()].map(toFrame);
  placeAt(pinch.ll0, mid(a, b), pinch.z0 * dist(a, b) / pinch.d0);
  computeTransform(W, H);
  ui.zoomLabel.textContent = zoomText();
  invalidate();
}

function endPinch() {
  pinch = null;
  pinchEnded = touches.size > 0;         // The finger still down must not start a drag.
  followZoomed();
  setZoom(zoomFactor);                   // Records the view and draws the map at the new scale.
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus();
  if (!data || mapScale <= 0) return;
  const sp = eventPos(e), p = toFrame(sp);
  touches.set(e.pointerId, sp);
  try { canvas.setPointerCapture(e.pointerId); } catch { /* Not capturable. */ }
  if (touches.size === 2) { legendClick = -1; tipClick = -1; foldClick = -1; legendDrag = null; hideMapTip(); startPinch(); return; }
  if (touches.size > 2 || pinch || pinchEnded || e.button !== 0) return;
  lastDragMoved = false;
  // A tap on a legend row turns its layer off or on (whatever tool is active).
  if (onLegendTitle(sp)) { legendClick = -2; return; }   // The legend's title row: fold or open the legend.
  hideMapTip();
  tipClick = legendTipAt(sp);           // The MapTip bubble in a legend row: that layer's MapTips on or off.
  if (tipClick >= 0) return;
  foldClick = legendFoldAt(sp);         // The arrow beside a layer's name: hide or show its list.
  if (foldClick >= 0) return;
  legendClick = legendRowAt(sp);
  if (legendClick >= 0) { legendPress(legendClick, sp); return; }   // On lifting: a tap turns it off or on, a drag moves it.
  if (onNorthArrow(sp)) { arrowTap = true; return; }   // A tap on the north arrow puts north back up.
  if (rotateMode) {                                   // Rotate: the drag turns the map about its middle.
    rotating = { a0: pointerAngle(sp), r0: rotation };
    canvas.classList.add('move');
    return;
  }
  if (zoomWindowMode) { zoomWindowClick(0, p); return; }
  dragging = true;
  dragMoved = false;
  dragSlop = e.pointerType === 'mouse' ? 3 * dpr : mmPx(2);
  dragStart = p;
  dragOffset = { x: 0, y: 0 };
});

canvas.addEventListener('pointermove', (e) => {
  if (!data || mapScale <= 0) return;
  const sp = eventPos(e), p = toFrame(sp);
  if (touches.has(e.pointerId)) touches.set(e.pointerId, sp);
  if (pinch) { if (touches.size >= 2) movePinch(); return; }
  if (legendDrag) { legendDragMove(sp, mmPx(2)); return; }   // Dragging a legend row.
  if (e.pointerType === 'mouse') canvas.classList.toggle('legendRow', !dragging && !rotating && (legendRowAt(sp) >= 0 || onLegendTitle(sp) || onNorthArrow(sp)));
  if (rotating) {
    setRotation(Math.round(rotating.r0 + (pointerAngle(sp) - rotating.a0) * 180 / Math.PI));
    return;
  }
  if (dragging) {
    const dx = p.x - dragStart.x, dy = p.y - dragStart.y;
    if (!dragMoved && (Math.abs(dx) > dragSlop || Math.abs(dy) > dragSlop)) {
      dragMoved = true;
      canvas.classList.add('move');
    }
    if (dragMoved) {
      dragOffset = { x: Math.round(dx), y: Math.round(dy) };
      invalidate();
    }
  }
  if (zoomWindowMode && zoomCornerSet) {
    zoomMouse = p;
    invalidate();
  }
  if (measureMode && measurePoints.length > 0 && e.pointerType === 'mouse') {   // With a mouse, the rubber band follows it.
    measureMouse = p;
    invalidate();
  }
  if (!idMode) {
    const ll = screenToLatLon({ x: p.x - dragOffset.x, y: p.y - dragOffset.y });
    ui.coords.textContent = `Lat ${ll.lat.toFixed(6)}  Lon ${ll.lon.toFixed(6)}`;
  }
});

function pointerEnd(e, cancelled) {
  touches.delete(e.pointerId);
  if (pinch) { if (touches.size < 2) endPinch(); return true; }
  if (pinchEnded) { if (touches.size === 0) pinchEnded = false; endDrag(); return true; }
  if (cancelled) { endDrag(); return true; }
  return false;
}

canvas.addEventListener('pointerup', (e) => {
  if (pointerEnd(e, false) || !data) { legendClick = -1; tipClick = -1; foldClick = -1; legendDrag = null; arrowTap = false; return; }
  if (rotating) { endRotateDrag(); return; }
  const sp = eventPos(e), p = toFrame(sp);
  if (arrowTap) {                        // Lifted on the north arrow: north back up.
    arrowTap = false;
    if (e.button === 0 && onNorthArrow(sp)) northUp();
    return;
  }
  if (legendClick === -2) {             // Lifted on the legend's title row: fold or open it.
    legendClick = -1;
    if (e.button === 0 && onLegendTitle(sp)) setLegendFolded(!legendFolded);
    return;
  }
  if (tipClick >= 0) {                  // Lifted on the same MapTip bubble: its layer's MapTips on or off.
    const row = tipClick;
    tipClick = -1;
    if (e.button === 0 && legendTipAt(sp) === row) setMapTip(row, !isMapTipOn(row));
    return;
  }
  if (foldClick >= 0) {                 // Lifted on the same fold arrow: hide or show that layer's list.
    const row = foldClick;
    foldClick = -1;
    if (e.button === 0 && legendFoldAt(sp) === row) foldLegendLayer(row, !isLegendLayerFolded(row));
    return;
  }
  if (legendClick >= 0) {                // Lifted on the same legend row: a tap on it.
    const row = legendClick;
    legendClick = -1;
    if (legendDragEnd()) return;          // Dragged: the layer moved.
    if (e.button === 0 && legendRowAt(sp) === row) toggleLayer(row);
    return;
  }
  if (zoomWindowMode) {
    // Right-click, or letting go after dragging a box (a tap only sets the first corner).
    if (e.button === 2) zoomWindowClick(2, p, 3 * dpr);
    else if (e.button === 0 && zoomCornerSet) zoomWindowClick(2, p, mmPx(3));
  } else if (e.button === 0) {
    endDrag();
    if (lastDragMoved) {
      if (following) setStatus('Following is paused.  Tap the round location button to follow again.');
      return;
    }
    if (measureMode) addMeasurePoint(p);
    else if (routeMode) routeClick(p);
    else if (driveMode) driveClick(p);
    else if (copyMode) copyLatLonAt(p);
    else if (elevMode) elevationTap(p);
    else if (streetViewMode) streetViewTap(p);
    else if (markupMode) markupClick(p);
    else if (idMode) { if (!idBusy) identify(p); }
    else if (lastTap && e.timeStamp - lastTap.t < DOUBLE_TAP_MS && dist(lastTap, p) < mmPx(DOUBLE_TAP_MM)) {
      lastTap = null;
      zoomAbout(p, zoomFactor * 2);         // Double-tap: zoom in on that place.
    } else {
      lastTap = { t: e.timeStamp, x: p.x, y: p.y };
      if (!dragMode) updateMapTip(p);       // MapTips: the feature tapped (not in Drag, where a finger only moves the map).
    }
  } else if (e.button === 2 && measureMode) {
    finishMeasurement();                // Right-click finishes the measurement, as Done.
  } else if (e.button === 2 && routeMode) {
    finishRoute();                      // Right-click finishes the route, as Done.
  }
});
canvas.addEventListener('pointercancel', (e) => { legendClick = -1; tipClick = -1; foldClick = -1; if (legendDrag) { legendDrag = null; canvas.classList.remove('move'); invalidate(); } arrowTap = false; endRotateDrag(); pointerEnd(e, true); });
canvas.addEventListener('lostpointercapture', () => { endDrag(); endRotateDrag(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Distance, Area: the rubber-band line goes when the mouse leaves the map.
canvas.addEventListener('pointerleave', () => {
  if (measureMouse) { measureMouse = null; invalidate(); }
});

function endDrag() {
  if (!dragging) return;
  dragging = false;
  lastDragMoved = dragMoved;
  dragMoved = false;
  canvas.classList.remove('move');
  const d = dragOffset;
  dragOffset = { x: 0, y: 0 };
  if (d.x !== 0 || d.y !== 0) {
    centerLon -= d.x / (cosLat * mapScale);
    centerLat += d.y / mapScale;
    recordView();
  }
  invalidate();
}

// Each wheel notch forward zooms in (x2), back zooms out; the point under the mouse becomes the
// center of the zoomed map.  Touchpads send less than a notch at a time, so movement adds up.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!data || mapScale <= 0) return;
  const unit = e.deltaMode === 1 ? 100 / 3 : e.deltaMode === 2 ? 300 : 1;
  wheelDelta -= e.deltaY * unit;
  const n = wheelDelta / 100;                       // A notch can arrive as 99.9999997 on scaled displays.
  const notches = Math.trunc(n + Math.sign(n) * 0.001);
  if (notches === 0) return;
  wheelDelta -= notches * 100;
  const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomFactor * 2 ** notches));
  if (newZoom === zoomFactor) return;
  const ll = screenToLatLon(toFrame(eventPos(e)));
  centerLon = ll.lon;
  centerLat = ll.lat;
  followZoomed();
  setZoom(newZoom);
}, { passive: false });

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]:modal')) return;   // A modal box handles its own Esc.
  if (!ui.toolsMenu.hidden) closeToolsMenu();
  else if (!ui.bmMenu.hidden) closeBookmarkMenu();
  else if (rotateMode) setRotateMode(false);
  else if (idMode) setIdMode(false);
  else if (copyMode) setCopyMode(false);
  else if (elevMode) setElevMode(false);
  else if (streetViewMode) setStreetViewMode(false);
  else if (markupMode) setMarkupMode(false);
  else if (measureMode) setMeasureMode(false);
  else if (zoomWindowMode) setZoomWindowMode(false);
  else if (dragMode) setDragMode(false);
  else if (driveMode || driveInfo) { if (driveMode) setDriveMode(false); clearDriveArea(); }
  else if (routeMode || routeLegs.length || routeStart || !ui.routeBox.hidden) { setRouteMode(false); clearRoute(); }
  else if (found) clearFound();
  else if (goTo) { goTo = null; invalidate(); }          // Lat, Lon dot.
  else if (following) stopFollow();
  else if (myLocation) { myLocation = null; invalidate(); }   // Show my location dot.
  else return;
  e.preventDefault();
});

// ---- Buttons ----
ui.full.onclick = showFullExtent;
ui.zoomIn.onclick = () => setZoom(zoomFactor * 2);
ui.zoomOut.onclick = () => setZoom(zoomFactor / 2);
ui.zoomWindow.onclick = () => { if (data) setZoomWindowMode(!zoomWindowMode); };
ui.drag.onclick = () => { if (data) setDragMode(!dragMode); };
ui.prev.onclick = () => stepView(-1);
ui.next.onclick = () => stepView(1);
for (const b of ui.pans) {
  const [dx, dy] = b.dataset.pan.split(',').map(Number);
  b.onclick = () => pan(dx, dy);
}
ui.id.onclick = () => { closeToolsMenu(); if (data && !idBusy) setIdMode(!idMode); };
ui.measure.onclick = () => toggleMeasure(false);
ui.area.onclick = () => toggleMeasure(true);
ui.latLon.onclick = askLatLon;
ui.copyLatLon.onclick = () => { closeToolsMenu(); if (data) setCopyMode(!copyMode); };
ui.route.onclick = () => { closeToolsMenu(); toggleRoute(false); };
ui.multiStop.onclick = () => { closeToolsMenu(); toggleRoute(true); };
ui.driveTime.onclick = () => { closeToolsMenu(); toggleDrive(false); };
ui.rings.onclick = () => { closeToolsMenu(); toggleDrive(true); };
ui.routeExport.onclick = exportRouteToGoogle;
// Done (on the map) finishes the measurement or route and keeps the tool on (the next tap starts a
// new one); End turns Distance, Area or Route off.  A route stays on the map until its ✕ is tapped.
ui.measureDone.onclick = () => { if (markupMode) { markupFinishLine(); return; } if (measureMode) finishMeasurement(); if (routeMode) finishRoute(); };
ui.measureEnd.onclick = () => { if (measureMode) setMeasureMode(false); if (routeMode) setRouteMode(false); if (driveMode) setDriveMode(false); };
ui.routeClear.onclick = () => { clearRoute(); clearDriveArea(); };
$('btnHelp').onclick = () => { closeToolsMenu(); showMessage('How to use DrawMap Phone', HELP_TEXT + `\n\nDrawMap Phone version ${PUBLISHED}`); };

// Choosing a tool (Window, Drag, or a tool in the Tools list) ends the other tools; its own tap
// (handled first) turned it on or off.  Zoom, pan, Prev, Next, Show my location, Follow my location, Launch Google Map,
// Manage Bookmarks (it only moves the map) and the help do not.
$('toolbar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b === ui.tools) return;
  const notTools = [ui.google, ui.bookmarks, $('btnLocateMenu'), $('btnFollow'), $('btnHelp')];
  if (b === ui.zoomWindow || b === ui.drag || (b.closest('#toolsMenu') && !notTools.includes(b) && !b.classList.contains('subHead') && !b.closest('#mapTipItems'))) endOtherTools(b);
});

/** End every tool except keep's (the toolbar button or Tools item just chosen). */
function endOtherTools(keep) {
  if (idMode && keep !== ui.id) setIdMode(false);
  if (dragMode && keep !== ui.drag) setDragMode(false);
  if (zoomWindowMode && keep !== ui.zoomWindow) setZoomWindowMode(false);
  if (measureMode && keep !== (measureArea ? ui.area : ui.measure)) setMeasureMode(false);
  if (routeMode && keep !== (routeMulti ? ui.multiStop : ui.route)) setRouteMode(false);
  if (driveMode && keep !== (driveBeyond ? ui.rings : ui.driveTime)) setDriveMode(false);
  if (copyMode && keep !== ui.copyLatLon) setCopyMode(false);
  if (streetViewMode && keep !== ui.streetView) setStreetViewMode(false);
  if (elevMode && keep !== ui.elevation) setElevMode(false);
  if (markupMode && keep !== ui.markups) setMarkupMode(false);
  if (rotateMode && keep !== ui.rotate) setRotateMode(false);
}

// ---- Last view (restored at the next visit) ----
/** The map area on the screen as [minLon, minLat, maxLon, maxLat], or null. */
function visibleArea() {
  if (!data || mapScale <= 0 || W < 2 || H < 2) return null;
  const a = screenToLatLon({ x: 0, y: 0 }), c = screenToLatLon({ x: W, y: H });
  return [Math.min(a.lon, c.lon), Math.min(a.lat, c.lat), Math.max(a.lon, c.lon), Math.max(a.lat, c.lat)];
}

function saveLastView() {
  clearTimeout(lastViewTimer);
  const v = visibleArea();
  if (!v || !lastViewKey) return;
  const text = JSON.stringify(v);
  if (text === lastViewSaved) return;
  try {
    localStorage.setItem(lastViewKey, text);
    lastViewSaved = text;
  } catch {
    // The next visit shows the whole map instead.
  }
}

/** Save the view a moment after it stops changing (called by each paint). */
function scheduleSaveLastView() {
  clearTimeout(lastViewTimer);
  lastViewTimer = setTimeout(saveLastView, 1000);
}
addEventListener('pagehide', saveLastView);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveLastView(); });

/** Show the area saved at the last visit, as large as it fits (like a bookmark), if it overlaps the frame. */
function restoreLastView() {
  let v;
  try {
    v = JSON.parse(localStorage.getItem(lastViewKey) || 'null');
  } catch {
    return;
  }
  lastViewSaved = '';
  if (!Array.isArray(v) || v.length !== 4 || !v.every(Number.isFinite)) return;
  const [minLon, minLat, maxLon, maxLat] = v, f = data.searchBox;
  if (maxLon <= minLon || maxLat <= minLat || minLon > f.maxX || maxLon < f.minX || minLat > f.maxY || maxLat < f.minY) return;
  fitCanvas();
  computeTransform(W, H);
  const w = (maxLon - minLon) * cosLat * mapScale, h = (maxLat - minLat) * mapScale;
  if (!(w > 0 && h > 0)) return;
  centerLon = (minLon + maxLon) / 2;
  centerLat = (minLat + maxLat) / 2;
  setZoom(zoomFactor * Math.min(W / w, H / h));
}

// ---- Layers on and off (legend check boxes) ----
const layerKey = (lc) => lc.shapePath.split(/[\\/]/).pop().toLowerCase();

/** The saved settings of this data folder: {shape file name: true (on) / false (off)}. */
function readLayerSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(layersKey) || '{}');
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};                          // Every layer on rather than no map.
  }
}

/** Every layer on, except those saved as off. */
function loadLayerVisibility() {
  const saved = readLayerSettings();
  layerVisible = cfg.layers.map((lc) => saved[layerKey(lc)] !== false);
}

/** Save this configuration's layers; settings of Shape files not in it are kept. */
function saveLayerVisibility() {
  const saved = readLayerSettings();
  cfg.layers.forEach((lc, k) => { saved[layerKey(lc)] = layerVisible[k]; });
  try {
    localStorage.setItem(layersKey, JSON.stringify(saved));
  } catch (err) {
    showMessage('Legend', 'The layer settings could not be saved in this browser: ' + err.message);
  }
}

function isLayerVisible(k) {
  return k >= layerVisible.length || layerVisible[k];
}

/** Ground feet shown by one inch of screen at the current scale (as feetPerInch in worker.js). */
function currentFeetPerInch() {
  return mapScale > 0 ? (111320 / mapScale / 0.3048) * 96 * dpr : Infinity;
}

/** Whether layer k is within its LAYERn_MIN_SCALE and _MAX_SCALE at the current scale. */
function isLayerInScale(k) {
  return !cfg || k >= cfg.layers.length || inScaleRange(cfg.layers[k], currentFeetPerInch());
}

/** Whether layer k is drawn now: checked in the legend and within its scales (also for ID and MapTips). */
function isLayerDrawn(k) {
  return isLayerVisible(k) && isLayerInScale(k);
}

/** The layer whose legend row is at canvas position p, or -1. */
function legendRowAt(p) {
  return legendRows.findIndex((r) => r && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
}

/** Turn layer k off or on, save the choice, and redraw the map. */
function toggleLayer(k) {
  if (k < 0 || k >= layerVisible.length) return;
  layerVisible[k] = !layerVisible[k];
  if (!layerVisible[k] && highlight && highlight.layerIndex === k) highlight = null;
  saveLayerVisibility();
  hideMapTip();
  const lc = cfg.layers[k];
  setStatus(`${lc.name} (${lc.shapePath.split(/[\\/]/).pop().replace(/\.shp$/i, '')}) ${layerVisible[k] ? 'shown' : 'hidden'}.`);
  invalidate();
}

const LAYER_ORDER_UNDO = "Drag it back to undo.";

// ---- Reorder the layers by dragging in the legend ----
// Hold a layer's legend row and move it up or down: a black line shows where it will go, and on
// release the layer moves there (the top row is drawn on top).  A click or tap without moving still
// turns the layer off or on.  The order is kept in this browser for this data folder, with the
// configuration file's order of that time: when the file's LAYER_ORDER_BOTTOM_TO_TOP (or its layers)
// change, the file's order is used again.  The O key (Web) puts the layers back in the file's order.

/** The drawing order in use, bottom first. */
function currentDrawOrder() {
  if (!layerOrder || layerOrder.length !== cfg.layers.length) layerOrder = loadLayerOrder();
  return layerOrder;
}

function loadLayerOrder() {
  const fromCfg = [...cfg.drawOrder];
  try {
    const s = JSON.parse(localStorage.getItem(layerOrderKey) || 'null');
    const o = s && s.cfg === fromCfg.join(',') && Array.isArray(s.order) ? s.order : null;
    if (o && o.length === fromCfg.length && new Set(o).size === o.length && o.every((k) => Number.isInteger(k) && k >= 0 && k < fromCfg.length)) return o;
  } catch { /* None saved, or not readable: the file's order. */ }
  return fromCfg;
}

function saveLayerOrder() {
  try {
    if (layerOrder.join(',') === cfg.drawOrder.join(',')) localStorage.removeItem(layerOrderKey);
    else localStorage.setItem(layerOrderKey, JSON.stringify({ cfg: cfg.drawOrder.join(','), order: layerOrder }));
  } catch { /* Not saved: the order still holds until the page is closed. */ }
}

/** The legend slot (0 = above the top row) nearest canvas height y. */
function legendSlotAt(y) {
  const order = legendOrder();
  for (let j = 0; j < order.length; j++) {
    const r = legendRows[order[j]];
    if (r && y < r.y + r.h / 2) return j;
  }
  return order.length;
}

/** The pointer went down on layer k's legend row: a click or the start of a drag. */
function legendPress(k, sp) {
  legendDrag = { k, y0: sp.y, active: false, slot: 0 };
}

/** The pointer moved while a legend row is held (slop: how far before it counts as a drag). */
function legendDragMove(sp, slop) {
  if (!legendDrag.active && Math.abs(sp.y - legendDrag.y0) > slop) {
    legendDrag.active = true;
    hideMapTip();
  }
  if (!legendDrag.active) return;
  const slot = legendSlotAt(sp.y);
  if (slot !== legendDrag.slot) { legendDrag.slot = slot; invalidate(); }
  canvas.classList.add('move');
  setStatus(`Let go to move ${layerTitle(legendDrag.k)} here in the legend (the top row is drawn on top).`);
}

/** The pointer came up after legendPress: true if the row was dragged (and the layer moved). */
function legendDragEnd() {
  const d = legendDrag;
  legendDrag = null;
  if (!d || !d.active) return false;
  canvas.classList.remove('move');
  moveLayer(d.k, d.slot);
  return true;
}

/** Move layer k to legend slot (before that row; the row count = the bottom). */
function moveLayer(k, slot) {
  const order = legendOrder();                 // Top first.
  const from = order.indexOf(k);
  if (from < 0) return;
  if (slot > from) slot--;
  slot = Math.max(0, Math.min(order.length - 1, slot));
  if (slot === from) { setStatus(`${layerTitle(k)} was not moved.`); invalidate(); return; }
  order.splice(from, 1);
  order.splice(slot, 0, k);
  layerOrder = order.reverse();                // Bottom first.
  saveLayerOrder();
  setStatus(`${layerTitle(k)} moved${slot === 0 ? ' to the top' : slot === order.length - 1 ? ' to the bottom' : ''}.  ${LAYER_ORDER_UNDO}`);
  invalidate();
}

/** The layers back in the configuration file's order. */
function resetLayerOrder() {
  if (currentDrawOrder().join(',') === cfg.drawOrder.join(',')) { setStatus("The layers are already in the configuration file's order."); return; }
  layerOrder = [...cfg.drawOrder];
  saveLayerOrder();
  setStatus("The layers are back in the configuration file's order.");
  invalidate();
}

/** While a legend row is dragged: the row shaded and a black line where it will go. */
function drawLegendDropLine(x0, boxW) {
  if (!legendDrag || !legendDrag.active || !legendRows[legendDrag.k]) return;
  const order = legendOrder();
  const last = legendRows[order[order.length - 1]];
  const y = legendDrag.slot < order.length ? legendRows[order[legendDrag.slot]].y : last.y + last.h;
  const r = legendRows[legendDrag.k];
  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = '#000';
  const w = Math.max(2, Math.round(2 * dpr));
  ctx.fillRect(x0 + 2, Math.round(y - w / 2), boxW - 4, w);
}

/** A check box at (x, y): white square, dark border, and a check mark if checked. */
function drawCheckBox(x, y, size, checked) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = 'rgb(80,80,80)';
  ctx.lineWidth = Math.max(1, Math.round(dpr));
  ctx.strokeRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth);
  if (!checked) return;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(1.5 * dpr, size / 7);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.22, y + size * 0.52);
  ctx.lineTo(x + size * 0.42, y + size * 0.72);
  ctx.lineTo(x + size * 0.78, y + size * 0.28);
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

// ---- MapTips (LAYERn_MAPTIP) ----
// The phone has no mouse to rest on a feature, so a tap shows the MapTip: when no tool that uses
// taps is on (ID, Distance, Route, ...; Drag neither), a tap within MAPTIP_FEET of a feature of a
// layer with MAPTIP (shown, and its MapTips switched on) shows a small box above the feature with
// its MAPTIP fields side by side on one line, in the layer's MAPTIP_COLOR at MAPTIP_OPACITY
// (default the LEGEND box's white at 78%), with the LEGEND box's thin border.  It goes at the next
// touch, when the map moves or zooms; a tap near another feature shows that one, a double-tap
// still zooms in.  Only the record tapped is read from the .DBF (see mapTip in worker.js).  As
// DrawMapWeb2, where the mouse resting on a feature shows it.
// Each MAPTIP layer's MapTips are switched on or off with the speech bubble in its legend row or
// with Tools > MapTips (one entry per layer, All On, All Off); the switches are kept in this
// browser for each data folder, like the layers' own on/off.  Every MAPTIP layer starts on.
const MAPTIP_FONT_SCALE = 0.72;   // The MapTip text is smaller than the rest, with little room above and below: a box about 2/3 as high (as in Windows).
const MAPTIP_FEET = 10;
const MAPTIP_FINGER_MM = 4;     // A finger is not as exact as a mouse: a tap reaches at least 4 mm on the screen.
let mapTip = null;              // {text, x, y (screen, upright), back, lift, key}
let mapTipBusy = false;         // A request is out ...
let mapTipNext = null;          // ... and the latest mouse position waits for it.
let mapTipGen = 0;              // Raised when the box is hidden, so an answer still on its way is dropped.
let mapTipError = false;        // A MapTip problem was shown (once per folder).
let mapTipOn = [];
let mapTipsKey = '';            // localStorage key of the open data folder's MapTip switches.
let legendTipRects = [];        // Per layer: its legend bubble {x, y, w, h}, or null.
let legendTipHover = -1;

function hasMapTip(k) { return !!cfg && k >= 0 && k < cfg.layers.length && cfg.layers[k].mapTipFields.length > 0; }
function isMapTipOn(k) { return hasMapTip(k) && (k >= mapTipOn.length || mapTipOn[k]); }
function layerTitle(k) {
  const lc = cfg.layers[k];
  return `${lc.name} (${lc.shapePath.split(/[\\/]/).pop().replace(/\.shp$/i, '')})`;
}

function readMapTipSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(mapTipsKey) || '{}');
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};                          // All on rather than none.
  }
}

function saveMapTipSwitches() {
  const saved = readMapTipSettings();
  cfg.layers.forEach((lc, k) => { if (hasMapTip(k)) saved[layerKey(lc)] = mapTipOn[k]; });
  try {
    localStorage.setItem(mapTipsKey, JSON.stringify(saved));
  } catch (err) {
    showMessage('MapTips', 'The MapTip settings could not be saved in this browser: ' + err.message);
  }
}

/** After loading: the switches, and Tools > MapTips (left out when no layer has MAPTIP). */
function setupMapTips() {
  hideMapTip();
  mapTipError = false;
  const saved = readMapTipSettings();
  mapTipOn = cfg.layers.map((lc) => saved[layerKey(lc)] !== false);
  const items = $('mapTipItems');
  items.replaceChildren();
  const tipLayers = cfg.layers.map((_, k) => k).filter(hasMapTip);
  $('mapTipWrap').hidden = tipLayers.length === 0;
  const item = (text, title, onclick) => {
    const b = Object.assign(document.createElement('button'), { className: 'menuItem', type: 'button', textContent: text, title });
    b.onclick = () => { closeToolsMenu(); onclick(); };
    items.append(b);
    return b;
  };
  for (const k of tipLayers) {
    const b = item(layerTitle(k), `MapTips of ${layerTitle(k)} on or off`, () => setMapTip(k, !isMapTipOn(k)));
    b.classList.add('toggle');
    b.setAttribute('role', 'menuitemcheckbox');
    b.dataset.layer = String(k);
  }
  items.append(Object.assign(document.createElement('hr'), { className: 'menuSep' }));
  item('All On', 'MapTips on for every layer that has them', () => setAllMapTips(true));
  item('All Off', 'MapTips off for every layer that has them', () => setAllMapTips(false));
  updateMapTipItems();
}

function updateMapTipItems() {
  for (const b of $('mapTipItems').querySelectorAll('button[data-layer]')) b.setAttribute('aria-pressed', String(isMapTipOn(+b.dataset.layer)));
}

/** Switch the MapTips of layer k (a MAPTIP layer) on or off, save it, and redraw the legend. */
function setMapTip(k, on) {
  if (!hasMapTip(k)) return;
  mapTipOn[k] = on;
  saveMapTipSwitches();
  hideMapTip();
  updateMapTipItems();
  setStatus(`MapTips ${on ? 'on' : 'off'} for ${layerTitle(k)}.`);
  invalidate();
}

function setAllMapTips(on) {
  if (!data) return;
  cfg.layers.forEach((_, k) => { if (hasMapTip(k)) mapTipOn[k] = on; });
  saveMapTipSwitches();
  hideMapTip();
  updateMapTipItems();
  setStatus(`MapTips ${on ? 'on' : 'off'} for every layer that has them.`);
  invalidate();
}

function hideMapTip() {
  mapTipGen++;
  mapTipNext = null;
  if (mapTip) { mapTip = null; invalidate(); }
}

/** The view a MapTip box belongs to: it goes when the map moves, zooms, turns or is resized. */
function mapTipViewKey() { return `${offsetX},${offsetY},${mapScale},${rotation},${W},${H}`; }

/** The mouse is at map-frame position p: ask the worker for the MapTip there (one request at a time). */
function updateMapTip(p) {
  if (!data || !cfg || mapScale <= 0) return;
  const tips = cfg.layers.map((lc, k) => isMapTipOn(k) && isLayerDrawn(k)
    ? { fields: lc.mapTipFields, fieldNames: lc.mapTipFieldNames, comma: lc.mapTipComma, format: lc.mapTipFormat } : null);
  if (!tips.some((t) => t)) { hideMapTip(); return; }
  if (mapTipBusy) { mapTipNext = p; return; }
  mapTipBusy = true;
  computeTransform(W, H);
  const v = currentView(0, { x: 0, y: 0 });
  const key = mapTipViewKey(), gen = mapTipGen, loaded = data;
  const mpp = metersPerPixel();
  const tolPx = Math.max(mpp > 0 ? MAPTIP_FEET * 0.3048 / mpp : 0, mmPx(MAPTIP_FINGER_MM));
  const halves = cfg.layers.map((_, k) => dotPixels(k) / 2);
  request('mapTip', { view: v, x: p.x, y: p.y, halves, tolPx, tips }).then((m) => {
    if (data !== loaded || gen !== mapTipGen) return;
    const r = m.result;
    if (!r || key !== mapTipViewKey() || dragging || rotating) {
      if (mapTip) { mapTip = null; invalidate(); }
      return;
    }
    const lc = cfg.layers[r.layerIndex];
    const s = fromFrame({ x: r.x, y: r.y });
    if (mapTip && mapTip.text === r.text && mapTip.x === s.x && mapTip.y === s.y) return;
    mapTip = { text: r.text, x: s.x, y: s.y, key, lift: dotPixels(r.layerIndex) / 2,
      back: `rgba(${lc.mapTipColor[0]},${lc.mapTipColor[1]},${lc.mapTipColor[2]},${(lc.mapTipAlpha / 255).toFixed(3)})` };
    invalidate();
  }).catch((err) => {
    if (!mapTipError && data === loaded) { mapTipError = true; showMessage('MapTips', err.message); }
  }).finally(() => {
    mapTipBusy = false;
    if (mapTipNext) { const q = mapTipNext; mapTipNext = null; updateMapTip(q); }
  });
}

/** The screen position (upright) of a map-frame position: the inverse of toFrame. */
function fromFrame(p) {
  if (!rotation) return { x: p.x, y: p.y };
  const a = rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const x = p.x - W / 2, y = p.y - H / 2;
  return { x: W / 2 + x * c - y * s, y: H / 2 + x * s + y * c };
}

/** The MapTip box: centered above the feature, below it if there is no room, kept inside the map. */
function drawMapTip() {
  if (!mapTip) return;
  if (mapTip.key !== mapTipViewKey() || dragging || rotating) { mapTip = null; return; }
  ctx.font = uiFont(MAPTIP_FONT_SCALE);
  ctx.textBaseline = 'middle';
  const pad = 4 * dpr, padY = 2 * dpr, textH = 15 * dpr * MAPTIP_FONT_SCALE;
  const w = Math.ceil(ctx.measureText(mapTip.text).width + 2 * pad), h = Math.ceil(textH + 2 * padY);
  const lift = mapTip.lift + 4 * dpr;
  let x = Math.round(mapTip.x - w / 2), y = Math.round(mapTip.y - lift - h);
  if (y < 0) y = Math.round(mapTip.y + lift);
  x = Math.max(0, Math.min(W - w, x));
  y = Math.max(0, Math.min(H - h, y));
  ctx.fillStyle = mapTip.back;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = '#000';
  ctx.fillText(mapTip.text, x + pad, y + h / 2);
}

/** The layer whose legend MapTip bubble is at canvas position p, or -1. */
function legendTipAt(p) {
  return legendTipRects.findIndex((r) => r && p.x >= r.hit.x && p.x < r.hit.x + r.hit.w && p.y >= r.hit.y && p.y < r.hit.y + r.hit.h);
}

/** The legend bubble: yellow with three dots when on, white with a red slash when off; faded while the layer is hidden. */
function drawMapTipToggle(x, y, size, on, shown) {
  const h = size * 0.72, tail = size * 0.28, rad = size * 0.18;
  ctx.save();
  ctx.globalAlpha = shown ? 1 : 110 / 255;
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + size, y, x + size, y + h, rad);
  ctx.arcTo(x + size, y + h, x, y + h, rad);
  ctx.lineTo(x + size * 0.45, y + h);
  ctx.lineTo(x + size * 0.22, y + h + tail);            // The tail, lower left.
  ctx.lineTo(x + size * 0.25, y + h);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + size, y, rad);
  ctx.closePath();
  ctx.fillStyle = on ? 'gold' : '#fff';
  ctx.fill();
  ctx.strokeStyle = on ? 'rgb(60,60,60)' : 'gray';
  ctx.lineWidth = Math.max(1, dpr);
  ctx.stroke();
  if (on) {
    ctx.fillStyle = 'rgb(60,60,60)';
    const d = Math.max(1.5 * dpr, size * 0.12);
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(x + size * i / 4, y + h / 2, d / 2, 0, 2 * Math.PI);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'firebrick';
    ctx.lineWidth = Math.max(1.5 * dpr, size / 8);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.1, y + h + tail * 0.5);
    ctx.lineTo(x + size * 0.9, y);
    ctx.stroke();
  }
  ctx.restore();
}

// ---- Bookmarks ----
// Map views the user chose to save under a name.  Each is the visible map area in Lat/Lon, kept in
// this browser's local storage (one list per data folder) so they last from one visit to the next.

function loadBookmarks() {
  try {
    const list = JSON.parse(localStorage.getItem(bookmarkKey) || '[]');
    return Array.isArray(list) ? list.filter((b) => b && typeof b.name === 'string' &&
      [b.minLon, b.minLat, b.maxLon, b.maxLat].every(Number.isFinite) && b.maxLon > b.minLon && b.maxLat > b.minLat) : [];
  } catch {
    return [];
  }
}

function saveBookmarks(list) {
  try {
    localStorage.setItem(bookmarkKey, JSON.stringify(list));
    return true;
  } catch (err) {
    showMessage('Bookmarks', 'The bookmarks could not be saved in this browser: ' + err.message);
    return false;
  }
}

function closeBookmarkMenu() {
  ui.bmMenu.hidden = true;
  ui.bookmarks.setAttribute('aria-expanded', 'false');
}

/** The Bookmarks list: New..., then the saved names A-Z (click to zoom; x deletes, after a second click). */
function openBookmarkMenu() {
  const menu = ui.bmMenu;
  menu.textContent = '';
  const add = (tag, props) => menu.appendChild(Object.assign(document.createElement(tag), props));
  add('button', { className: 'bmNew', type: 'button', textContent: 'New…', title: 'Save the map view now on the screen under a name',
    onclick: () => { closeBookmarkMenu(); newBookmark(); } });
  add('button', { className: 'bmNew', type: 'button', textContent: 'Mark Here', title: 'Save this view under the next number and mark the center of the map with that number',
    onclick: () => { closeBookmarkMenu(); markHere(); } });
  add('hr', {});
  // Named bookmarks A-Z, then the numbered marks in number order.
  const list = loadBookmarks().sort((a, b) => (markNumber(a.name) - markNumber(b.name)) ||
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  if (list.length === 0) add('div', { className: 'bmEmpty', textContent: '(no bookmarks saved yet)' });
  for (const bm of list) {
    const row = add('div', { className: 'bmRow' });
    row.append(
      Object.assign(document.createElement('button'), { className: 'bmName', type: 'button', textContent: bm.name, title: 'Zoom to this view',
        onclick: () => { closeBookmarkMenu(); zoomToBookmark(bm); } }),
      Object.assign(document.createElement('button'), { className: 'bmDel', type: 'button', textContent: '✕', title: 'Delete this bookmark',
        onclick: (e) => {
          const del = e.currentTarget;
          if (!del.classList.contains('confirm')) {           // First click: ask.
            del.classList.add('confirm');
            del.textContent = 'Delete?';
            return;
          }
          if (saveBookmarks(loadBookmarks().filter((b) => b.name !== bm.name))) setStatus(`Bookmark "${bm.name}" deleted.`);
          removeMark(bm.name);
          openBookmarkMenu();
        } }));
  }
  menu.hidden = false;
  ui.bookmarks.setAttribute('aria-expanded', 'true');
}

function newBookmark() {
  if (!data || mapScale <= 0) return;
  const dlg = $('bmDlg'), input = $('bmName'), note = $('bmNote'), save = $('bmSave');
  input.value = '';
  note.textContent = '';
  save.textContent = 'Save';
  let replaceName = null;               // Set once the user has been told the name is taken.
  input.oninput = () => { replaceName = null; note.textContent = ''; save.textContent = 'Save'; };
  save.onclick = (e) => {
    const name = input.value.trim();
    if (!name) { e.preventDefault(); note.textContent = 'Type a name.'; return; }
    const taken = loadBookmarks().find((b) => b.name.toUpperCase() === name.toUpperCase());
    if (taken && replaceName !== taken.name) {
      e.preventDefault();
      replaceName = taken.name;
      note.textContent = `There is already a bookmark "${taken.name}". Click Replace to save this view in its place.`;
      save.textContent = 'Replace';
    }
  };
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    const name = input.value.trim();
    if (!name) return;
    computeTransform(W, H);
    const a = screenToLatLon({ x: 0, y: 0 }), c = screenToLatLon({ x: W, y: H });
    const list = loadBookmarks().filter((b) => b.name.toUpperCase() !== name.toUpperCase());
    removeMark(name);
    list.push({ name, minLon: Math.min(a.lon, c.lon), minLat: Math.min(a.lat, c.lat), maxLon: Math.max(a.lon, c.lon), maxLat: Math.max(a.lat, c.lat) });
    if (saveBookmarks(list)) setStatus(`Bookmark "${name}" saved.`);
  };
  $('bmCancel').onclick = () => dlg.close('cancel');   // Not a submit button, so Enter saves.
  dlg.returnValue = '';
  dlg.showModal();
  input.focus();
}


// ---- Mark Here (as DrawMapPC2): the Bookmarks panel's Mark Here saves the view under the next
// number and marks the center of the map with that number in a red circle.  The numbers go up
// from one visit to the next: the next number is kept with the marks in this browser.
let marks = { next: 1, points: {} };    // points: {name: [lon, lat]}.
function marksKey() { return bookmarkKey.replace(/^drawmap\.bookmarks:/, 'drawmap.marks:'); }
function markNumber(name) { return /^\d+$/.test(name) ? Number(name) : 0; }
function loadMarks() {
  let m = {};
  try { m = JSON.parse(localStorage.getItem(marksKey()) || '{}') || {}; } catch { m = {}; }
  const points = {};
  if (m.points && typeof m.points === 'object') {
    for (const [name, p] of Object.entries(m.points)) if (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) points[name] = p;
  }
  let next = Number.isInteger(m.next) && m.next > 0 ? m.next : 1;
  for (const name of Object.keys(points)) next = Math.max(next, markNumber(name) + 1);   // Never below a number used.
  marks = { next, points };
}
function saveMarks() {
  try { localStorage.setItem(marksKey(), JSON.stringify(marks)); } catch { /* The bookmark is saved; only its dot is lost. */ }
}
/** A bookmark deleted or replaced: its mark goes too. */
function removeMark(name) {
  const key = Object.keys(marks.points).find((k) => k.toUpperCase() === name.toUpperCase());
  if (key === undefined) return;
  delete marks.points[key];
  saveMarks();
  invalidate();
}
function markHere() {
  if (!data || mapScale <= 0) return;
  const list = loadBookmarks();
  let n = marks.next;
  while (list.some((b) => b.name === String(n))) n++;
  const name = String(n);
  computeTransform(W, H);
  const a = screenToLatLon({ x: 0, y: 0 }), c = screenToLatLon({ x: W, y: H }), mid = screenToLatLon({ x: W / 2, y: H / 2 });
  list.push({ name, minLon: Math.min(a.lon, c.lon), minLat: Math.min(a.lat, c.lat), maxLon: Math.max(a.lon, c.lon), maxLat: Math.max(a.lat, c.lat) });
  if (!saveBookmarks(list)) return;
  marks.points[name] = [mid.lon, mid.lat];
  marks.next = n + 1;
  saveMarks();

  setStatus(`Mark ${name} saved at the center of the map.`);
  invalidate();
}
/** Each mark: its number in white on a red circle with a white edge. */
function drawMarks() {
  const names = Object.keys(marks.points);
  if (names.length === 0 || mapScale <= 0) return;
  ctx.save();
  ctx.font = uiFont(1.1, true);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textH = 16 * dpr;
  for (const name of names) {
    const [lon, lat] = marks.points[name];
    const s = toScreen(lon, lat), x = s.x + dragOffset.x, y = s.y + dragOffset.y;
    const r = Math.max(ctx.measureText(name).width, textH) / 2 + 3 * dpr;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r, 0, 0, 2 * Math.PI);
    ctx.fillStyle = '#ff0000';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    uprightAt(x, y, () => ctx.fillText(name, x, y + dpr));
  }
  ctx.restore();
}

/** Show the bookmark's area, as large as it fits in the map. */
function zoomToBookmark(bm) {
  if (!data) return;
  computeTransform(W, H);
  const w = (bm.maxLon - bm.minLon) * cosLat * mapScale, h = (bm.maxLat - bm.minLat) * mapScale;   // Its size now, in pixels.
  if (!(w > 0 && h > 0)) return;
  centerLon = (bm.minLon + bm.maxLon) / 2;
  centerLat = (bm.minLat + bm.maxLat) / 2;
  setZoom(zoomFactor * Math.min(W / w, H / h));
  setStatus(`Bookmark "${bm.name}"`);
}

// ======================================================================================
// Manage Markups: points and lines the user draws on the map, each with a text.  Tools >
// Manage Markups opens a small panel with the list and New and Delete buttons.  New asks
// Point or Line and the text; then a point is one click on the map, a line is clicks for its
// points and a right-click to finish (Esc cancels).  A click on an entry recenters the map on
// that markup at the map scale it was made at.  Every markup is drawn in magenta with its text.
// They are kept in this browser's local storage, one list per data folder, as
// {text, line, pts: [[lon, lat], ...], mpp} (mpp: meters per CSS pixel when it was made).
const MARKUP_COLOR = 'rgb(200,0,200)';
let markupMode = false, markupDraft = null, markupSelected = null, markupPanelWasOpen = false;
const MARKUP_POINT_PROMPT = 'New markup point: tap the spot on the map.';
const MARKUP_LINE_PROMPT = 'New markup line: tap its points, then tap Done.';

function loadMarkups() {
  try {
    const list = JSON.parse(localStorage.getItem(markupKey) || '[]');
    return Array.isArray(list) ? list.filter((m) => m && typeof m.text === 'string' && Array.isArray(m.pts) &&
      m.pts.length >= (m.line ? 2 : 1) && m.pts.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) : [];
  } catch {
    return [];
  }
}

function saveMarkups(list) {
  try {
    localStorage.setItem(markupKey, JSON.stringify(list));
    return true;
  } catch (err) {
    showMessage('Markups', 'The markups could not be saved in this browser: ' + err.message);
    return false;
  }
}

let markupCache = null;                 // The saved list, for drawing (re-read after each change).
function markupList() {
  if (!markupCache) markupCache = loadMarkups();
  return markupCache;
}

function markupLabel(m) {
  return `${m.text}   (${m.line ? `line, ${m.pts.length} points` : 'point'})`;
}

function sameMarkup(a, b) {
  return a && b && a.text === b.text && a.line === b.line && JSON.stringify(a.pts) === JSON.stringify(b.pts);
}

/** The panel: the markups A-Z (click to go there), New and Delete. */
function openMarkupsPanel() {
  if (!data) return;
  closeToolsMenu();
  $('mkPanel').hidden = false;
  fillMarkupsPanel();
  placeMarkupsPanel();
}

// The panel opens in the center of the screen the first time; the user can move it by its title
// bar (mouse or finger), and it opens again where it was left.
let mkPanelPos = null;
function placeMarkupsPanel() {
  const panel = $('mkPanel'), r = panel.getBoundingClientRect();
  const x = mkPanelPos ? mkPanelPos.x : (innerWidth - r.width) / 2, y = mkPanelPos ? mkPanelPos.y : (innerHeight - r.height) / 2;
  panel.style.left = Math.round(Math.max(0, Math.min(x, innerWidth - r.width))) + 'px';
  panel.style.top = Math.round(Math.max(0, Math.min(y, innerHeight - r.height))) + 'px';
}
(() => {
  const head = document.querySelector('#mkPanel .mkHead');
  let grab = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = $('mkPanel').getBoundingClientRect();
    grab = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    head.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  head.addEventListener('pointermove', (e) => {
    if (!grab) return;
    mkPanelPos = { x: e.clientX - grab.dx, y: e.clientY - grab.dy };
    placeMarkupsPanel();
  });
  const end = () => { grab = null; };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
})();
function fillMarkupsPanel() {
  const box = $('mkList');
  box.textContent = '';
  const list = markupList().slice().sort((a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: 'base' }));
  if (list.length === 0) box.appendChild(Object.assign(document.createElement('div'), { className: 'mkEmpty', textContent: '(no markups yet: New… makes one)' }));
  if (!list.some((m) => sameMarkup(m, markupSelected))) markupSelected = null;
  for (const m of list) {
    box.appendChild(Object.assign(document.createElement('button'), {
      type: 'button', className: 'mkRow' + (sameMarkup(m, markupSelected) ? ' selected' : ''), textContent: markupLabel(m),
      title: 'Go to this markup', onclick: () => { markupSelected = m; fillMarkupsPanel(); goToMarkup(m); } }));
  }
  $('mkDelete').disabled = !markupSelected;
}

function newMarkup() {
  if (!data || mapScale <= 0) return;
  const dlg = $('mkDlg'), input = $('mkText'), note = $('mkNote');
  input.value = '';
  note.textContent = '';
  $('mkPoint').checked = true;
  input.onkeydown = (e) => e.stopPropagation();          // Typing here is not a map shortcut.
  // OK starts the tool itself (not through the dialog's close event).
  $('mkOk').onclick = (e) => {
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { note.textContent = 'Type a text for the markup.'; return; }
    const line = $('mkLine').checked;
    dlg.close('ok');
    markupDraft = { text, line, pts: [], mpp: 0 };
    setMarkupMode(true);
  };
  $('mkCancel').onclick = () => dlg.close('cancel');
  dlg.showModal();
  input.focus();
}

function setMarkupMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && driveMode) setDriveMode(false);
  markupMode = on;
  if (!on) markupDraft = null;
  // The panel would cover the map on a phone: hidden while drawing, back afterwards.
  if (on) { markupPanelWasOpen = !$('mkPanel').hidden; $('mkPanel').hidden = true; }
  else if (markupPanelWasOpen) { markupPanelWasOpen = false; $('mkPanel').hidden = false; fillMarkupsPanel(); }
  ui.measureDone.hidden = !(measureMode || routeMode || (on && markupDraft.line));
  showPrompt(on ? (markupDraft.line ? MARKUP_LINE_PROMPT : MARKUP_POINT_PROMPT) : '');
  setCursor();
  invalidate();
}

/** A click on the map while making a markup. */
function markupClick(p) {
  if (!markupDraft || mapScale <= 0) return;
  const ll = screenToLatLon(p);
  markupDraft.pts.push([ll.lon, ll.lat]);
  if (markupDraft.line) invalidate();
  else finishMarkup();
}

/** Done: finish a line (it needs two points). */
function markupFinishLine() {
  if (!markupDraft || !markupDraft.line) return;
  if (markupDraft.pts.length < 2) { setStatus('A markup line needs at least two points; tap more points.'); return; }
  finishMarkup();
}

function finishMarkup() {
  const m = markupDraft;
  m.mpp = metersPerPixel() * dpr;                         // Per CSS pixel.
  const list = loadMarkups();
  list.push(m);
  const saved = saveMarkups(list);
  markupCache = null;
  markupSelected = m;
  setMarkupMode(false);
  if (saved) setStatus(`Markup "${m.text}" saved.`);
  if (!$('mkPanel').hidden) fillMarkupsPanel();
  invalidate();
}

/** Center the map on the markup (a line: the middle of its extent) at the scale it was made at. */
function goToMarkup(m) {
  if (!data || mapScale <= 0) return;
  if (markupMode) setMarkupMode(false);
  const lons = m.pts.map((p) => p[0]), lats = m.pts.map((p) => p[1]);
  centerLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  computeTransform(W, H);
  const now = metersPerPixel() * dpr;
  setZoom(now > 0 && m.mpp > 0 ? zoomFactor * now / m.mpp : zoomFactor);
  setStatus(`Markup "${m.text}"`);
}

function deleteMarkup() {
  const m = markupSelected;
  if (!m || !confirm(`Delete the markup "${m.text}"?`)) return;
  if (saveMarkups(loadMarkups().filter((x) => !sameMarkup(x, m)))) setStatus(`Markup "${m.text}" deleted.`);
  markupCache = null;
  markupSelected = null;
  fillMarkupsPanel();
  invalidate();
}

function drawMarkups() {
  const list = markupList();
  if (list.length === 0 && !markupDraft) return;
  ctx.save();
  ctx.font = `bold ${12 * dpr}px "Segoe UI", system-ui, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const m of list) drawOneMarkup(m);
  if (markupDraft && markupDraft.pts.length > 0) drawOneMarkup(markupDraft);
  ctx.restore();
}

function drawOneMarkup(m) {
  const pts = m.pts.map((p) => { const s = toScreen(p[0], p[1]); return { x: s.x + dragOffset.x, y: s.y + dragOffset.y }; });
  const r = 5 * dpr;
  let at = pts[0];
  if (m.line && pts.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = MARKUP_COLOR;
    ctx.lineWidth = 3 * dpr;
    ctx.stroke();
    at = midwayAlong(pts);
  } else {
    for (const p of pts) {                                // A point, or the first point of a line being drawn.
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r, 0, 0, 2 * Math.PI);
      ctx.fillStyle = MARKUP_COLOR;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
    }
  }
  // The text to the right of the point (or of the middle of the line), with a white halo.
  const x = at.x + r + 4 * dpr, y = at.y + 4 * dpr;
  uprightAt(at.x, at.y, () => {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4 * dpr;
    ctx.strokeText(m.text, x, y);
    ctx.fillStyle = MARKUP_COLOR;
    ctx.fillText(m.text, x, y);
  });
}

/** The point halfway along a polyline (by length on the screen). */
function midwayAlong(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (seg > 0 && run + seg >= total / 2) {
      const t = (total / 2 - run) / seg;
      return { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y) };
    }
    run += seg;
  }
  return pts[0];
}


// ---- Show my location: the round button at the lower right ----
// Asks the phone for its position (the browser asks the user's permission the first time), then
// centers the map there with a blue dot and a pale circle for the accuracy.  If the map is zoomed
// far out it zooms in to street level.  Another tap updates the position.
const LOCATE_METERS_PER_PX = 1.5;      // Street level, per CSS pixel.
let locating = false;

function showMyLocation() {
  if (!data || locating) return;
  if (following) { resumeFollow(); return; }
  if (!navigator.geolocation || !window.isSecureContext) {
    showMessage('Show my location', 'This browser cannot give your location to this page.');
    return;
  }
  locating = true;
  $('btnLocate').classList.add('busy');
  setStatus('Finding your location…');
  navigator.geolocation.getCurrentPosition((pos) => {
    locating = false;
    showFollowState();
    if (following) return;                                 // Follow my location was turned on meanwhile.
    const lat = pos.coords.latitude, lon = pos.coords.longitude, accuracy = pos.coords.accuracy || 0;
    const box = data.searchBox;
    if (!(lon >= box.minX && lon <= box.maxX && lat >= box.minY && lat <= box.maxY)) {
      myLocation = null;
      invalidate();
      setStatus(`Your location (Lat ${lat.toFixed(6)}  Lon ${lon.toFixed(6)}) is outside this map.`);
      showMessage('Show my location', 'You are outside the area of this map, so the map was not moved.');
      return;
    }
    myLocation = { lat, lon, accuracy };
    centerLon = lon;
    centerLat = lat;
    computeTransform(W, H);
    const now = metersPerPixel() * dpr;
    setZoom(now > LOCATE_METERS_PER_PX * 2 ? zoomFactor * now / LOCATE_METERS_PER_PX : zoomFactor);
    setStatus(`Your location:  Lat ${lat.toFixed(6)}  Lon ${lon.toFixed(6)}  (within about ${Math.round(accuracy / 0.3048).toLocaleString()} ft)`);
  }, (err) => {
    locating = false;
    showFollowState();
    if (following) return;
    setStatus('Your location was not found.');
    showMessage('Show my location', locationErrorText(err));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
}

function locationErrorText(err) {
  return err.code === 1
    ? 'This page may not use your location.  To allow it, turn on Location for this site in the browser settings (and Location Services for the browser in the phone settings).'
    : err.code === 3 ? 'The phone did not find your location in time.  Try again, outdoors if you can.'
      : 'The phone could not find your location: ' + err.message;
}

function drawMyLocation() {
  if (!myLocation) return;
  const s = toScreen(myLocation.lon, myLocation.lat), x = s.x + dragOffset.x, y = s.y + dragOffset.y;
  const mpp = metersPerPixel(), r = 7 * dpr;
  const ra = mpp > 0 ? myLocation.accuracy / mpp : 0;      // The accuracy circle, in device pixels.
  if (ra > r) {
    ctx.beginPath();
    ctx.ellipse(x, y, ra, ra, 0, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(30,120,255,0.15)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,120,255,0.5)';
    ctx.lineWidth = dpr;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(x, y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = 'rgb(30,120,255)';
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.5 * dpr;
  ctx.stroke();
}
$('btnLocate').onclick = showMyLocation;
$('btnLocateMenu').onclick = () => { closeToolsMenu(); showMyLocation(); };

// ---- Follow my location: keeps the map centered on the phone as it moves ----
// The browser reports each new position (watchPosition): the blue dot moves at once, and every
// FOLLOW_MS the map is centered on it at the scale on the screen.  Anything that moves the map
// elsewhere (a drag, Find, a bookmark...) pauses it, so the map does not jump back; the round button
// resumes.  Zooming does not pause it.  The position is used only in this page; it is not sent.
const FOLLOW_MS = 3000;
const FOLLOW_MIN_METERS = 4;          // GPS wanders by a few feet when standing still: do not move the map for that.
let following = false, followPaused = false;
let followWatch = null, followTimer = 0;
let followFix = null;                 // The last position inside the map {lat, lon}, or null.
let followCenter = null;              // The map center Follow has set; another center means the map was moved.
let wakeLock = null;                  // Keeps the screen on while following (if the browser can).

function toggleFollow() {
  if (!data) return;
  if (following) { stopFollow(); setStatus('Follow my location is off.'); return; }
  if (!navigator.geolocation || !window.isSecureContext) {
    showMessage('Follow my location', 'This browser cannot give your location to this page.');
    return;
  }
  following = true;
  followPaused = false;
  followFix = null;
  followCenter = null;
  setStatus('Finding your location…');
  watchLocation();
  followTimer = setInterval(followStep, FOLLOW_MS);
  keepScreenOn();
  showFollowState();
}

function stopFollow() {
  if (!following) return;
  following = false;
  followPaused = false;
  navigator.geolocation.clearWatch(followWatch);
  clearInterval(followTimer);
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
  showFollowState();
}

function showFollowState() {
  const b = $('btnLocate');
  $('btnFollow').setAttribute('aria-pressed', String(following));
  b.classList.toggle('follow', following && !followPaused);
  b.classList.toggle('followPaused', following && followPaused);
  b.classList.toggle('busy', locating || (following && !followFix));
  b.title = following && followPaused ? 'Follow my location again' : 'Show my location';
  b.setAttribute('aria-label', b.title);
}

function watchLocation() {
  if (followWatch !== null) navigator.geolocation.clearWatch(followWatch);
  followWatch = navigator.geolocation.watchPosition(followPosition, (err) => {
    if (!following) return;
    if (err.code !== 1) {                                  // No position for now: the phone keeps trying.
      setStatus('Follow my location: waiting for the phone to find your location…');
      return;
    }
    stopFollow();
    setStatus('Your location was not found.');
    showMessage('Follow my location', locationErrorText(err));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 });
}

function followPosition(pos) {
  if (!following || !data) return;
  const lat = pos.coords.latitude, lon = pos.coords.longitude, box = data.searchBox;
  const first = !followFix;
  if (!(lon >= box.minX && lon <= box.maxX && lat >= box.minY && lat <= box.maxY)) {
    myLocation = null;
    invalidate();
    if (first) {
      stopFollow();
      showMessage('Follow my location', 'You are outside the area of this map, so the map was not moved.');
    }
    setStatus('Your location is outside this map.');
    return;
  }
  followFix = { lat, lon };
  myLocation = { lat, lon, accuracy: pos.coords.accuracy || 0 };
  invalidate();
  if (first) {
    showFollowState();
    if (!followPaused) setStatus('Following your location.  Drag the map to pause.');
    followStep();
  }
}

/** Center the map on the last position, unless it is paused, hardly moved, or a finger is on the map. */
function followStep() {
  if (!following || !data || !followFix || mapScale <= 0) return;
  checkFollowMoved();
  if (followPaused || dragging || pinch || touches.size > 0 || zoomCornerSet) return;
  const meters = Math.hypot(followFix.lat - centerLat, (followFix.lon - centerLon) * cosLat) * 111320;
  if (followCenter && meters < FOLLOW_MIN_METERS) return;
  // One entry in the Prev list for the whole trip: the entry moves along with the map.
  const v = viewHistory[viewIndex];
  const same = v && followCenter && v.lon === followCenter.lon && v.lat === followCenter.lat;
  centerLon = followFix.lon;
  centerLat = followFix.lat;
  followCenter = { lon: centerLon, lat: centerLat };
  if (same) { v.lon = centerLon; v.lat = centerLat; } else recordView();
  invalidate();
}

/** Pause if the map was moved away from the center set by followStep (called by each paint). */
function checkFollowMoved() {
  if (!following || followPaused || !followCenter || dragging || pinch) return;
  if (centerLon === followCenter.lon && centerLat === followCenter.lat) return;
  followPaused = true;
  showFollowState();
}

/** After a pinch, double-tap or wheel zoom, which also shift the center: that is not a move. */
function followZoomed() {
  if (following && !followPaused && followCenter) followCenter = { lon: centerLon, lat: centerLat };
}

/** The round button (or Show my location) while following: center now, and go on following. */
function resumeFollow() {
  followPaused = false;
  followCenter = null;
  showFollowState();
  setStatus(followFix ? 'Following your location.  Drag the map to pause.' : 'Finding your location…');
  followStep();
}

/** Ask the phone not to turn its screen off: a page gets no positions while the phone is locked. */
async function keepScreenOn() {
  if (!navigator.wakeLock || wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!following || wakeLock) { lock.release().catch(() => {}); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { /* Not allowed now (e.g. battery saver): following works while the screen is on. */ }
}

// Back from another app or the lock screen: the browser has dropped the screen lock and may have
// stopped reporting positions.
document.addEventListener('visibilitychange', () => {
  if (!following || document.visibilityState !== 'visible') return;
  watchLocation();
  keepScreenOn();
});
$('btnFollow').onclick = () => { closeToolsMenu(); toggleFollow(); };

// ---- Tools: the drop-down list of Find, Route, Measure, Bookmarks, Markups and the help ----
function openToolsMenu() {
  closeBookmarkMenu();
  ui.toolsMenu.hidden = false;
  ui.tools.setAttribute('aria-expanded', 'true');
}
function closeToolsMenu() {
  ui.toolsMenu.hidden = true;
  for (const w of ui.toolsMenu.querySelectorAll('.subWrap.open')) w.classList.remove('open');
  ui.tools.setAttribute('aria-expanded', 'false');
}
ui.tools.onclick = () => {
  if (ui.toolsMenu.hidden && ui.bmMenu.hidden) openToolsMenu();
  else { closeToolsMenu(); closeBookmarkMenu(); }
};
// Measure, Find, Show, Route and MapTips: a tap opens (or closes) its entries below it;
// only one is open at a time, besides the list it is inside.
for (const w of ui.toolsMenu.querySelectorAll('.subWrap')) {
  const head = w.querySelector('.subHead');
  head.onclick = () => {
    const open = !w.classList.contains('open');
    for (const o of ui.toolsMenu.querySelectorAll('.subWrap.open')) {
      if (o.contains(w) && o !== w) continue;                    // A list it is inside stays open.
      o.classList.remove('open'); o.querySelector('.subHead').setAttribute('aria-expanded', 'false');
    }
    w.classList.toggle('open', open);
    head.setAttribute('aria-expanded', String(open));
  };
}
// Bookmarks (in the Tools list) replaces the list with the bookmark list.
ui.bookmarks.onclick = () => { if (!data) return; closeToolsMenu(); openBookmarkMenu(); };
ui.markups.onclick = openMarkupsPanel;
$('mkNew').onclick = newMarkup;
$('mkDelete').onclick = deleteMarkup;
$('mkClose').onclick = () => { $('mkPanel').hidden = true; };

/**
 * Launch Google Map: the Google Maps address for the center of this view at about the same scale
 * (the same as DrawMap Web).  Google's zoom level z shows 156543.03392 * cos(lat) / 2^z meters per
 * CSS pixel; Google takes whole levels only, so the nearest one is used (within about 1.4 times).
 */
function googleMapUrl() {
  const mpp = metersPerPixel() * dpr;
  const lat = Math.max(-85, Math.min(85, centerLat));
  let z = mpp > 0 ? Math.log2(156543.03392 * Math.cos(lat * Math.PI / 180) / mpp) : 15;
  z = Math.max(1, Math.min(21, Math.round(z)));
  return `https://www.google.com/maps/@${lat.toFixed(6)},${centerLon.toFixed(6)},${z}z`;
}
ui.google.onclick = () => {
  if (!data) return;
  closeToolsMenu();
  window.open(googleMapUrl(), '_blank', 'noopener');
};

/**
 * Show > Street View (as DrawMap Web): a tap tool.  Tap a street: Google Street View opens (in a
 * new tab, or the Google Maps app) at the point on the street nearest the tap.  A "street" is a line
 * of a street layer (a line layer that Find Street or Find Address searches; if there is none, any
 * line layer) drawn within STREET_VIEW_MM of the tap, a finger being less exact than a mouse.  The
 * tool stays on for the next tap; choosing it again, another tool, or Esc ends it.
 *
 * Finding the street takes a moment (the worker), and some browsers (Safari on the iPhone) then
 * block the new tab as a pop-up, because it no longer follows the tap at once.  window.open returns
 * null when it is blocked; the Open Street View button (under the prompt) then holds the place, and its own
 * tap opens it.
 */
const STREET_VIEW_MM = 4;
const STREET_VIEW_PROMPT = 'Street View: tap a street on the map to open Google Street View there.  Choose Show > Street View again to stop.';
function streetViewUrl(lat, lon) {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}`;
}
let streetViewPending = null;          // Blocked: {url, text} for the Open Street View button, or null.
function setStreetViewMode(on) {
  if (on) endOtherTools(ui.streetView);  // First: ending a tool clears the prompt.
  streetViewMode = on;
  setStreetViewPending(null);
  ui.streetView.setAttribute('aria-pressed', String(on));
  if (on) showPrompt(STREET_VIEW_PROMPT);
  else if (ui.prompt.textContent.startsWith('Street View:')) showPrompt('');   // Not the next tool's prompt.
  setCursor();
}
/** Open Street View in a new tab (or the Google Maps app); false when the browser blocked it. */
function openStreetView(url) {
  const w = window.open(url, '_blank');
  if (!w) return false;
  try { w.opener = null; } catch { /* Another site's window. */ }
  return true;
}
function setStreetViewPending(p) {
  streetViewPending = p;
  ui.streetViewOpen.hidden = !p;
  if (p) ui.streetViewOpen.style.top = (ui.prompt.offsetTop + ui.prompt.offsetHeight + 8) + 'px';   // Under the prompt.
}/** The layers searched for a street: line layers with Find Street or Find Address, else every line layer. */
function streetLayers() {
  const lines = cfg.layers.map((lc, k) => k).filter((k) => data.layers[k] && data.layers[k].isLine);
  const withFind = lines.filter((k) => cfg.layers[k].lookupSuffix || cfg.layers[k].address);
  return withFind.length ? withFind : lines;
}
async function streetViewTap(p) {
  if (streetViewBusy || mapScale <= 0) return;
  computeTransform(W, H);
  const v = currentView(0, { x: 0, y: 0 });
  const streets = new Set(streetLayers());
  const halves = cfg.layers.map((_, k) => dotPixels(k) / 2);
  const hidden = cfg.layers.map((_, k) => !streets.has(k) || !isLayerDrawn(k));
  streetViewBusy = true;
  let sel;
  try {
    sel = (await request('nearest', { view: v, x: p.x, y: p.y, halves, preferPx: 0, hidden })).result;
  } catch (err) {
    showMessage('Street View', err.message);
    return;
  } finally {
    streetViewBusy = false;
  }
  if (!sel || sel.featureIndex === undefined || sel.distance > mmPx(STREET_VIEW_MM)) {
    setStatus('There is no street there.  Tap on a street to open Street View.');
    return;
  }
  const ll = screenToLatLon({ x: sel.spotX, y: sel.spotY });
  const url = streetViewUrl(ll.lat, ll.lon), text = latLonText(ll.lat, ll.lon);
  if (openStreetView(url)) {
    setStreetViewPending(null);
    setStatus(`Street View opened at  ${text}`);
  } else {
    setStreetViewPending({ url, text });
    setStatus(`The browser held Street View back:  tap Open Street View (under the prompt) to open it at  ${text}`);
  }
}
ui.streetViewOpen.onclick = () => {
  const p = streetViewPending;
  if (!p) return;
  setStreetViewPending(null);
  if (openStreetView(p.url)) setStatus(`Street View opened at  ${p.text}`);
  else showMessage('Street View', `This browser does not allow DrawMap to open a new tab.  Allow pop-ups for this site in the browser's settings, or open Google Maps at  ${p.text}`);
};
ui.streetView.onclick = () => { closeToolsMenu(); if (data) setStreetViewMode(!streetViewMode); };

// ---- Show > Elevation (as DrawMap Web): each tap shows the height there, in the prompt ----
// The height is read from the contour layer (profileLayer), whether or not it is drawn: worker.js, pointHeight.
const ELEV_PROMPT = 'Elevation: tap a spot on the map to see its height, read from the contours around it.  Cancel ends Elevation.';
let elevBusy = false;
const fmt1 = (x) => x.toLocaleString(undefined, { maximumFractionDigits: 1 });
/** A pointHeight reply as text: "about 41.3 ft  (between the 40 and 42 ft contours)". */
function heightText(r) {
  if (r.found === 'on') return `${fmt1(r.elev)} ft  (on the ${fmt1(r.elev)} ft contour)`;
  if (r.found === 'between') return `about ${r.elev.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ft  (between the ${fmt1(r.lo)} and ${fmt1(r.hi)} ft contours)`;
  if (r.found === 'one') return `near ${fmt1(r.elev)} ft  (only the ${fmt1(r.elev)} ft contour is around it: a hilltop, a hollow or level ground)`;
  return 'not known  (the contours do not surround this spot)';
}
function setElevMode(on) {
  if (on) endOtherTools(ui.elevation);   // First: ending a tool clears the prompt.
  elevMode = on;
  ui.elevation.setAttribute('aria-pressed', String(on));
  if (on) showPrompt(ELEV_PROMPT, () => setElevMode(false));
  else if (ui.prompt.textContent.startsWith('Elevation:')) showPrompt('');   // Not the next tool's prompt.
  setCursor();
}
async function elevationTap(p) {
  const k = profileLayer();
  if (elevBusy || k < 0 || mapScale <= 0) return;
  const ll = screenToLatLon(p);
  elevBusy = true;
  let r;
  try {
    r = await request('pointHeight', { k, lat: ll.lat, lon: ll.lon });
  } catch (err) {
    showMessage('Elevation', err.message);
    return;
  } finally {
    elevBusy = false;
  }
  if (!elevMode) return;                // Ended meanwhile.
  goTo = { lat: ll.lat, lon: ll.lon };
  invalidate();
  const text = heightText(r);
  showPrompt(`Elevation:  ${text}.  Tap another spot, or Cancel.`, () => setElevMode(false));
  setStatus(`Elevation  ${text}`);
}
ui.elevation.onclick = () => { closeToolsMenu(); if (data) setElevMode(!elevMode); };

document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#toolsWrap')) return;
  if (!ui.toolsMenu.hidden) closeToolsMenu();
  if (!ui.bmMenu.hidden) closeBookmarkMenu();
});

async function chooseFolder() {
  if (canPickFolder) {
    let folder;
    try {
      folder = await pickFolder();
    } catch (err) {
      if (err.name !== 'AbortError') showMessage('DrawMap', 'The folder cannot be opened: ' + err.message);
      return;
    }
    await openFolder(folder);
  } else {
    $('folderInput').click();
  }
}
$('btnStartOpen').onclick = chooseFolder;
$('folderInput').onchange = (e) => {
  if (e.target.files.length > 0) openFolder(folderFromFileList(e.target.files));
  e.target.value = '';
};

/** Open a sample data set published with the page (data/<name>/). */
async function openSample(name) {
  let folder;
  try {
    folder = sampleFolder(name);
    await folder.list();
  } catch (err) {
    showMessage('DrawMap', `The sample data "${name}" cannot be opened: ${err.message}`);
    return;
  }
  await openFolder(folder);
}
$('btnSample').onclick = () => openSample('maine');

// ---- Elevation profile (Distance, the Profile button under End; as DrawMap Web and DrawMapPC2) ----
// Tap a line with Distance, then tap Profile: the heights along the line are read from the
// contour layer (the first line layer with LAYERn_INDEX_FIELD, whose field holds each line's
// elevation).  Every place where the line crosses a contour is a point of the profile: its
// distance along the line (geodetic feet, as in the Distance window) and the contour's value;
// between two crossings the height is drawn as a straight slope.  Where the line crosses the same
// contour twice in a row the hilltop (or hollow) between is not known: that stretch is dashed.
// Before the first crossing and after the last the height is not known, so the profile starts
// and ends there.  A finger (or the mouse) on the chart shows the distance and height there and
// a red dot on the map line; both stay when it is lifted.  The panel is along the bottom of the
// map.  Save CSV downloads the points.  Slopes take the elevations to be in feet, the unit of the distances.
const PROFILE_STEEP_MIN_FT = 20;        // Steepest is the average slope over at least this.
const PROFILE_COLOR = 'rgb(139,69,19)'; // SaddleBrown, as the Windows DrawMap.

/** The contour layer: the first line layer with INDEX_FIELD values, or -1. */
function profileLayer() {
  if (!data) return -1;
  return data.layers.findIndex((l) => l.hasValues);
}

/** Profile: the line being clicked (2 points or more), else the last finished one. */
async function showProfile() {
  const path = measurePoints.length >= 2 ? measurePoints.slice()
    : measureDone.length > 0 ? measureDone[measureDone.length - 1].points.slice() : null;
  if (!path) {
    showMessage('Elevation profile', 'Tap two or more points of a line on the map first, then Profile.');
    return;
  }
  const k = profileLayer();
  if (k < 0) return;
  const segFeet = [];
  for (let i = 1; i < path.length; i++) segFeet.push(geodeticDistance(path[i - 1].lat, path[i - 1].lon, path[i].lat, path[i].lon) / 0.3048);
  const flat = [];
  for (const p of path) flat.push(p.lon, p.lat);
  let res;
  try {
    res = await request('profile', { k, path: flat, segFeet });
  } catch (err) {
    showMessage('Elevation profile', err.message);
    return;
  }
  const lc = cfg.layers[k];
  prof = {
    k, name: `${lc.shapePath.split(/[\\/]/).pop().replace(/\.shp$/i, '')} (${lc.colorField})`,
    path, segFeet, total: segFeet.reduce((a, b) => a + b, 0), points: res.points, hoverX: -1, marker: null,
  };
  openProfile();
  invalidate();
}

const fmt0 = (x) => x.toLocaleString(undefined, { maximumFractionDigits: 0 });

/** The text above the chart: crossings, lowest, highest, climb, descent, steepest. */
function profileSummary() {
  const pts = prof.points;
  let s = `${prof.name}:  ${fmt0(pts.length)} contour crossings along ${feetAndMiles(prof.total)}.`;
  if (pts.length < 2) return s + '  The line must cross at least two contours for a profile.';
  let lo = Infinity, hi = -Infinity, climb = 0, descent = 0, flat = false;
  for (const p of pts) { lo = Math.min(lo, p.elev); hi = Math.max(hi, p.elev); }
  for (let i = 1; i < pts.length; i++) {
    const de = pts[i].elev - pts[i - 1].elev;
    if (de > 0) climb += de; else descent -= de;
    if (de === 0) flat = true;
  }
  // Steepest: the average slope over a stretch of at least PROFILE_STEEP_MIN_FT, so two close
  // contours a few feet apart do not give a misleading figure (a shorter line: its whole length).
  let steep = 0, steepAt = 0;
  const steepMin = Math.min(PROFILE_STEEP_MIN_FT, pts[pts.length - 1].dist - pts[0].dist);
  if (steepMin > 0) {
    let j = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      if (j <= i) j = i + 1;
      while (j < pts.length - 1 && pts[j].dist - pts[i].dist < steepMin) j++;
      const dd = pts[j].dist - pts[i].dist;
      if (dd < steepMin) break;
      const sl = Math.abs(pts[j].elev - pts[i].elev) / dd;
      if (sl > steep) { steep = sl; steepAt = (pts[i].dist + pts[j].dist) / 2; }
    }
  }
  const change = pts[pts.length - 1].elev - pts[0].elev;
  s += `\nLowest ${fmt0(lo)} ft, highest ${fmt0(hi)} ft.  Climb ${fmt0(climb)} ft, descent ${fmt0(descent)} ft ` +
    `(start to end: ${change > 0 ? '+' : ''}${fmt0(change)} ft).  Steepest ${fmt0(steep * 100)}% (over ${fmt0(PROFILE_STEEP_MIN_FT)} ft or more) at ${fmt0(steepAt)} ft along.`;
  s += `\nFirst contour at ${fmt0(pts[0].dist)} ft along, last at ${fmt0(pts[pts.length - 1].dist)} ft: the height before and after them is not known.`;
  if (flat) s += '  Dashed: the same contour crossed twice; the hilltop or hollow between is not known (within one contour interval).';
  return s;
}

/** Open the profile panel along the bottom of the map (or show the new profile in it). */
function openProfile() {
  $('profileInfo').textContent = profileSummary();
  $('profilePanel').hidden = false;
  drawProfileChart();
}
/** Close the profile panel (Cancel, ✕, or Distance ends). */
function closeProfile() {
  const panel = $('profilePanel');
  if (!panel || (panel.hidden && !prof)) return;
  panel.hidden = true;
  prof = null;
  invalidate();
}

/** A round step (1, 2 or 5 times a power of 10) of about range / count. */
function niceStep(range, count) {
  if (range <= 0) return 1;
  const raw = range / count, p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}

/** The chart's plot area (device pixels) and its ranges. */
function profileFrame(c, g, textH) {
  const pts = prof.points;
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.elev); hi = Math.max(hi, p.elev); }
  const yStep = niceStep(Math.max(hi - lo, 1), 5);
  const y0 = Math.floor(lo / yStep) * yStep;
  let y1 = Math.ceil(hi / yStep) * yStep;
  if (y1 <= y0) y1 = y0 + yStep;
  const x1 = Math.max(prof.total, 1);
  const left = g.measureText(fmt0(-y1) + ' ft').width + 10 * dpr, right = 16 * dpr;
  const top = 10 * dpr, bottom = textH * 2.7 + 6 * dpr;
  const plot = { left, top, width: Math.max(10, c.width - left - right), height: Math.max(10, c.height - top - bottom) };
  plot.right = plot.left + plot.width; plot.bottom = plot.top + plot.height;
  return {
    plot, x0: 0, x1, y0, y1, yStep,
    px: (d) => plot.left + d / x1 * plot.width,
    py: (e) => plot.bottom - (e - y0) / (y1 - y0) * plot.height,
  };
}

/** The height at feet along the line, between the crossings around it (null outside them). */
function profileHeightAt(feet) {
  const pts = prof.points;
  if (pts.length < 2 || feet < pts[0].dist || feet > pts[pts.length - 1].dist) return null;
  for (let i = 1; i < pts.length; i++) {
    if (feet <= pts[i].dist) {
      const dd = pts[i].dist - pts[i - 1].dist, t = dd > 0 ? (feet - pts[i - 1].dist) / dd : 0;
      return pts[i - 1].elev + t * (pts[i].elev - pts[i - 1].elev);
    }
  }
  return pts[pts.length - 1].elev;
}

/** The point at feet along the line ({lat, lon}), as the Distance window measures it. */
function profilePlace(feet) {
  let start = 0;
  const path = prof.path;
  for (let s = 0; s < path.length - 1; s++) {
    const seg = prof.segFeet[s];
    if (feet <= start + seg || s === path.length - 2) {
      const t = seg > 0 ? Math.max(0, Math.min(1, (feet - start) / seg)) : 0;
      return { lat: path[s].lat + t * (path[s + 1].lat - path[s].lat), lon: path[s].lon + t * (path[s + 1].lon - path[s].lon) };
    }
    start += seg;
  }
  return path[0];
}

function drawProfileChart() {
  const c = $('profileCanvas');
  if (!prof || $('profilePanel').hidden) return;
  const d = window.devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(c.clientWidth * d));
  c.height = Math.max(1, Math.round(c.clientHeight * d));
  const g = c.getContext('2d');
  const fontPx = parseFloat(getComputedStyle(c).fontSize) || 13;
  g.font = `${fontPx * dpr}px ${getComputedStyle(c).fontFamily}`;
  g.textBaseline = 'top';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  const textH = fontPx * 1.25 * dpr;
  if (prof.points.length < 2) {
    g.fillStyle = 'gray';
    g.fillText('Fewer than two contours are crossed: no profile.', 10 * dpr, 10 * dpr);
    return;
  }
  const fr = profileFrame(c, g, textH), P = fr.plot;
  const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  g.lineWidth = 1;
  g.strokeStyle = 'rgb(225,225,225)';
  g.fillStyle = '#000';
  for (let y = fr.y0; y <= fr.y1 + fr.yStep / 1000; y += fr.yStep) {      // Elevation lines and labels.
    const py = Math.round(fr.py(y)) + 0.5;
    line(P.left, py, P.right, py);
    const t = fmt0(y) + ' ft';
    g.fillText(t, P.left - g.measureText(t).width - 4 * dpr, py - textH / 2);
  }
  const miles = fr.x1 >= 2 * 5280, unit = miles ? 5280 : 1;               // Distance: feet, or miles for a long line.
  const xStep = niceStep(fr.x1 / unit, 6) * unit;
  for (let x = 0; x <= fr.x1 + xStep / 1000; x += xStep) {
    const px = Math.round(fr.px(x)) + 0.5;
    line(px, P.top, px, P.bottom);
    const t = miles ? (x / 5280).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' mi' : fmt0(x) + ' ft';
    const w = g.measureText(t).width;
    g.fillText(t, Math.min(px - w / 2, P.right - w + 14 * dpr), P.bottom + textH / 2 + 2 * dpr);   // Below the lowest elevation label.
  }
  g.strokeStyle = 'gray';
  g.strokeRect(Math.round(P.left) + 0.5, Math.round(P.top) + 0.5, Math.round(P.width), Math.round(P.height));
  const caption = 'Distance along the line';
  g.fillStyle = 'dimgray';
  g.fillText(caption, P.left + (P.width - g.measureText(caption).width) / 2, P.bottom + textH * 1.5 + 5 * dpr);
  // The profile: straight between crossings, dashed where the same contour is crossed twice.
  const pts = prof.points;
  g.strokeStyle = PROFILE_COLOR;
  g.lineWidth = 2 * dpr;
  g.lineJoin = 'round';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    g.setLineDash(a.elev === b.elev ? [6 * dpr, 4 * dpr] : []);
    line(fr.px(a.dist), fr.py(a.elev), fr.px(b.dist), fr.py(b.elev));
  }
  g.setLineDash([]);
  g.fillStyle = PROFILE_COLOR;
  for (const p of pts) {
    const r = (p.isIndex ? 3 : 2) * dpr;
    g.beginPath(); g.arc(fr.px(p.dist), fr.py(p.elev), r, 0, 2 * Math.PI); g.fill();
  }
  // The mouse: a line across the chart and the distance and height there.
  if (prof.hoverX >= 0) {
    const hx = prof.hoverX, dist = (hx - P.left) / P.width * fr.x1, h = profileHeightAt(dist);
    g.strokeStyle = 'red';
    g.lineWidth = 1;
    line(Math.round(hx) + 0.5, P.top, Math.round(hx) + 0.5, P.bottom);
    const t = `${fmt0(dist)} ft along,  ` + (h === null ? 'height not known' : h.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ft');
    const w = g.measureText(t).width, tx = Math.min(hx + 6 * dpr, P.right - w);
    g.fillStyle = 'rgba(255,255,255,0.86)';
    g.fillRect(tx, P.top + 2, w, textH);
    g.fillStyle = 'red';
    g.fillText(t, tx, P.top + 2);
    if (h !== null) { g.beginPath(); g.arc(hx, fr.py(h), 3 * dpr, 0, 2 * Math.PI); g.fill(); }
  }
}

/** A finger (or the mouse) on the chart: the place along the line, on the chart and on the map. */
function profilePointer(e) {
  if (!prof || prof.points.length < 2) return;
  const c = $('profileCanvas'), r = c.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const g = c.getContext('2d');
  const fontPx = parseFloat(getComputedStyle(c).fontSize) || 13;
  g.font = `${fontPx * dpr}px ${getComputedStyle(c).fontFamily}`;
  const fr = profileFrame(c, g, fontPx * 1.25 * dpr), x = (e.clientX - r.left) * d;
  if (x < fr.plot.left || x > fr.plot.right) { prof.hoverX = -1; prof.marker = null; }
  else { prof.hoverX = x; prof.marker = profilePlace((x - fr.plot.left) / fr.plot.width * fr.x1); }
  drawProfileChart();
  invalidate();
}

/** The red dot on the map line for the finger on the chart (drawn with the Distance lines). */
function drawProfileMarker() {
  if (!prof || !prof.marker) return;
  const s = toScreen(prof.marker.lon, prof.marker.lat), r = 5 * dpr;
  ctx.beginPath();
  ctx.ellipse(s.x + dragOffset.x, s.y + dragOffset.y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = 'red';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

/** Save CSV: the profile's points (distance, elevation, index contour, Lat, Lon) as a download. */
function saveProfileCsv() {
  if (!prof || prof.points.length === 0) return;
  let s = 'Distance_ft,Elevation,Index,Lat,Lon\r\n';
  for (const p of prof.points) s += `${p.dist.toFixed(1)},${p.elev},${p.isIndex ? 1 : 0},${p.lat.toFixed(7)},${p.lon.toFixed(7)}\r\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([s], { type: 'text/csv' }));
  a.download = 'DrawMap_Profile.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

$('profileCanvas').addEventListener('pointermove', profilePointer);
$('profileCanvas').addEventListener('pointerdown', profilePointer);
$('profileSave').onclick = saveProfileCsv;
$('profileCancel').onclick = closeProfile;
$('profileClose').onclick = closeProfile;
ui.measureProfile.onclick = showProfile;
new ResizeObserver(() => drawProfileChart()).observe($('profileCanvas'));

new ResizeObserver(invalidate).observe($('mapArea'));
window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener?.('change', invalidate);

// ---- Start: reopen the folder of the last visit if the browser allows it. ----
async function start() {
  setZoom(1);
  $('browserNote').hidden = canPickFolder;
  const params = new URLSearchParams(location.search);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (local && params.has('testdata')) {
    const m = await import('./testhooks.js?v=67');
    m.install({ openFolder, request, routeRequest, getState, setView, invalidate });
    return;
  }
  // ?data=<name> opens a sample data set published with the page (e.g. ?data=maine).
  if (params.get('data')) {
    await openSample(params.get('data'));
    return;
  }
  const stored = await storedFolder();
  if (!stored) return;
  if (await stored.granted()) {
    try { await openFolder(await stored.open()); return; } catch { /* Ask with the button below. */ }
  }
  const btn = $('btnReopen');
  btn.textContent = `Open "${stored.name}" again`;
  $('reopenRow').hidden = false;
  btn.onclick = async () => {
    try {
      await openFolder(await stored.open());
    } catch (err) {
      showMessage('DrawMap', err.message);
    }
  };
}

// ---- For the test page (testhooks.js) ----
function getState() {
  return { cfg, data, zoomFactor, centerLon, centerLat, W, H, dpr, mapImageView, renderBusy, symbols: cfg ? symbolsForWorker() : null,
    routeReady, routeMode, routeStart, routeLegs, toScreen: (lon, lat) => toScreen(lon, lat) };
}
function setView(z, lon, lat) {
  if (lon !== undefined) { centerLon = lon; centerLat = lat; }
  setZoom(z);
}

start();

// ---- New version notice ----
// The page asks the site for index.html now and then (on load, every 30 minutes and when the
// page is shown again).  If it loads a newer app.js?v=N than this one, a bar at the top says so,
// with a Reload button.  Nothing is shown when this copy's version is unknown (no ?v=).
const VERSION_CHECK_MS = 30 * 60 * 1000;
let versionNoticeShown = false;

async function checkForNewVersion() {
  const mine = Number(APP_VERSION);
  if (versionNoticeShown || !Number.isFinite(mine) || !navigator.onLine) return;
  try {
    const r = await fetch(new URL('index.html', location.href), { cache: 'no-store' });
    if (!r.ok) return;
    const page = await r.text();
    const m = /js\/app\.js\?v=(\d+)/.exec(page);
    const date = /name="published" content="([^"]+)"/.exec(page);   // Its publish date, for the bar.
    if (m && Number(m[1]) > mine) showVersionNotice(date ? date[1] : '');
  } catch { /* Offline or blocked: try again later. */ }
}

function showVersionNotice(date) {
  versionNoticeShown = true;
  const bar = document.createElement('div');
  bar.id = 'versionNotice';
  bar.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = `A new version of DrawMap${date ? ` (${date})` : ''} is ready.`;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload';
  reload.title = 'Load the new version now (the map view is kept)';
  reload.onclick = () => { saveLastView(); location.reload(); };
  const later = document.createElement('button');
  later.type = 'button';
  later.textContent = 'Later';
  later.title = 'Hide this; the new version loads the next time DrawMap is opened';
  later.onclick = () => bar.remove();
  bar.append(text, reload, later);
  document.body.append(bar);
}

setTimeout(checkForNewVersion, 5000);
setInterval(checkForNewVersion, VERSION_CHECK_MS);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForNewVersion(); });
