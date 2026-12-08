import { TOKEN } from './config/common-config.js';
import { PRODUCT_ID, PRODUCT_TYPE } from './config/raster-config.js';
import { TERRAINRGB_URL, TERRAINRGB_MAX_LEVEL, TERRAINRGB_EXTENT } from './config/dem-config.js';
import { fetchWmtsTileTemplate } from './utils/wmts-utils.js';

const maplibregl = await import(`${location.origin}/libs/maplibre-gl/6.21.0/maplibre-gl.mjs`);

// MapLibre needs one square tile at zoom 0, but WorldCRS84Quad has two (360° x 180°).
// So tile 0/0/0 spans 360° with its south half empty, and map zoom z is WMTS level z - 1.
// Degrees are scaled to meters at the equator because MapLibre reads CRS units as meters,
// heights included.
const METERS_PER_DEGREE = (6378137 * Math.PI) / 180;
maplibregl.addProjection({
	name: 'OGC:CRS84',
	projection: {
		forward: ([lng, lat]) => [lng * METERS_PER_DEGREE, lat * METERS_PER_DEGREE],
		inverse: ([x, y]) => [x / METERS_PER_DEGREE, y / METERS_PER_DEGREE]
	},
	tileMatrixSet: {
		origin: [-180 * METERS_PER_DEGREE, 90 * METERS_PER_DEGREE],
		extentAtZoom0: 360 * METERS_PER_DEGREE
	}
});
const WORLD = [-180, -90, 180, 90];

// An empty extent ('', [] or null) means the whole world.
const extent = TERRAINRGB_EXTENT?.length ? TERRAINRGB_EXTENT : undefined;

const EXAGGERATION = 2;
const dem = {
	type: 'raster-dem',
	tiles: [`${TERRAINRGB_URL}?token=${TOKEN}`],
	tileSize: 256,
	encoding: 'mapbox',
	bounds: extent ?? WORLD,
	minzoom: 1,
	maxzoom: Number(TERRAINRGB_MAX_LEVEL) + 1
};

const map = new maplibregl.Map({
	container: 'map',
	style: {
		version: 8,
		projection: { type: 'OGC:CRS84' },
		sources: { dem, terrain: dem },
		layers: [
			{
				id: 'relief',
				type: 'color-relief',
				source: 'dem',
				paint: {
					'color-relief-opacity': 0.4,
					'color-relief-color': [
						'interpolate',
						['linear'],
						['elevation'],
						0,
						'#41ab5d',
						200,
						'#addd8e',
						400,
						'#fee08b',
						700,
						'#d7783c'
					]
				}
			},
			{ id: 'hillshade', type: 'hillshade', source: 'dem' }
		],
		terrain: { source: 'terrain', exaggeration: EXAGGERATION }
	},
	bounds: extent ?? WORLD,
	// MapLibre still clamps maxBounds to Mercator's ±85.05° latitude, even in this projection.
	maxBounds: WORLD,
	pitch: 60,
	maxPitch: 85,
	// Tile URLs end in /{z}/{x}/{y}; the WMTS level is one less than the map zoom.
	transformRequest: (url, type) =>
		type === 'Tile'
			? {
					url: url.replace(
						/\/(\d+)(\/\d+\/\d+(?:\.\w+)?(?:\?.*)?)$/,
						(_, z, rest) => `/${z - 1}${rest}`
					)
			  }
			: undefined
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
map.addControl(new maplibregl.TerrainControl({ source: 'terrain', exaggeration: EXAGGERATION }));

Promise.all([fetchWmtsTileTemplate(PRODUCT_ID, PRODUCT_TYPE), map.once('load')]).then(
	([{ template }]) => {
		const url = template
			.replace('{TileMatrixSet}', 'WorldCRS84')
			.replace('{TileMatrix}', '{z}')
			.replace('{TileRow}', '{y}')
			.replace('{TileCol}', '{x}');
		map.addSource('base', {
			type: 'raster',
			tiles: [`${url}?token=${TOKEN}`],
			tileSize: 256,
			minzoom: 1,
			bounds: WORLD
		});
		map.addLayer({ id: 'base', type: 'raster', source: 'base' }, 'relief');
	}
);

const label = document.getElementById('info');
map.on('mousemove', (e) => {
	const h = map.queryTerrainElevation(e.lngLat);
	const terrain = map.getTerrain();
	// queryTerrainElevation includes the terrain exaggeration.
	label.textContent = h == null || !terrain ? '' : `${(h / terrain.exaggeration).toFixed(1)} m`;
});
