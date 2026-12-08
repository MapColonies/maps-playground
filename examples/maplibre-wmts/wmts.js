import { TOKEN } from './config/common-config.js';
import { PRODUCT_ID, PRODUCT_TYPE } from './config/raster-config.js';
import { fetchWmtsTileTemplate } from './utils/wmts-utils.js';

// Flems runs scripts from blob URLs, where a root-relative import cannot resolve.
const maplibregl = await import(`${location.origin}/libs/maplibre-gl/6.21.0/maplibre-gl.mjs`);

// MapLibre needs one square tile at zoom 0, but WorldCRS84Quad has two (360° x 180°).
// So tile 0/0/0 spans 360° with its south half empty, and map zoom z is WMTS level z - 1.
// Degrees are scaled to meters at the equator because MapLibre reads CRS units as meters.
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

const parser = (urlTemplate) => {
	return urlTemplate
		.replace('{TileMatrixSet}', 'WorldCRS84')
		.replace('{TileMatrix}', '{z}')
		.replace('{TileRow}', '{y}')
		.replace('{TileCol}', '{x}');
};

const map = new maplibregl.Map({
	container: 'map',
	style: { version: 8, projection: { type: 'OGC:CRS84' }, sources: {}, layers: [] },
	center: [0, 0],
	zoom: 1,
	// MapLibre still clamps maxBounds to Mercator's ±85.05° latitude, even in this projection.
	maxBounds: WORLD,
	// The tile URL ends in /{z}/{x}/{y}; the WMTS level is one less than the map zoom.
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

Promise.all([fetchWmtsTileTemplate(PRODUCT_ID, PRODUCT_TYPE), map.once('load')]).then(
	([{ template, name }]) => {
		map.addSource(name, {
			type: 'raster',
			tiles: [parser(template) + `?token=${TOKEN}`],
			tileSize: 256,
			minzoom: 1,
			bounds: WORLD
		});
		map.addLayer({ id: name, type: 'raster', source: name });
	}
);
