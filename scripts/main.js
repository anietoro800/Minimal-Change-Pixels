/**
 * Minimal Change Pixels — Temporally Stable Pixel Identification
 *
 * Runs CCDC on a 40-year Landsat time series to produce a binary mask of
 * pixels whose spectral trajectories show no statistically significant change.
 * These pixels are reliable anchors for transferring land-cover training data
 * across time: if a pixel is stable, labels assigned at time X remain valid
 * at time Y.
 *
 * Usage: define your study area as an ee.Geometry or ee.FeatureCollection
 * and assign it to `aoi` in section 1 before running.
 */

// ── 0. Configuration ──────────────────────────────────────────────────────────

var CONFIG = {
  startDate: '1984-01-01',
  endDate:   '2025-12-31',

  // Bands passed to CCDC as both fitting targets and breakpoint detectors.
  ccdcBands: ['GREEN', 'RED', 'NIR', 'SWIR1', 'SWIR2', 'EVI', 'MNDWI', 'NDBI', 'MSI'],

  ccdc: {
    minObservations:      4,
    chiSquareProbability: 0.99,
    minNumOfYearsScaler:  1.33,
    dateFormat:           1,       // fractional years
    lambda:               0.002,   // LASSO regularisation
    maxIterations:        25000
  },

  // A pixel is stable when its max change probability across all CCDC segments
  // is at or below this threshold AND it has enough observations for a reliable
  // harmonic fit.
  maxChangeProbability: 0.01,
  minTotalObservations: 20,

  export: {
    description: 'MinimalChangePixels',
    assetId:     'projects/your-project/assets/MinimalChangePixels', // ← update this
    scale:       30,
    maxPixels:   1e13
  }
};

// ── 1. Study Area ─────────────────────────────────────────────────────────────

// Define your area of interest here, e.g.:
//   var aoi = ee.Geometry.Rectangle([-80.5, 43.0, -79.0, 44.0]);
//   var aoi = ee.FeatureCollection('projects/your-project/assets/your-aoi');
var aoi = ee.Geometry.Rectangle([-80.5, 43.0, -79.0, 44.0]); // ← replace with your AOI

Map.centerObject(aoi, 7);
Map.addLayer(aoi, { color: 'red' }, 'Area of Interest');

// ── 2. Landsat Collections ────────────────────────────────────────────────────

var ls5 = ee.ImageCollection('LANDSAT/LT05/C02/T1_L2');
var ls7 = ee.ImageCollection('LANDSAT/LE07/C02/T1_L2');
var ls8 = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2');
var ls9 = ee.ImageCollection('LANDSAT/LC09/C02/T1_L2');

// ── 3. Cloud / shadow masking ─────────────────────────────────────────────────

/**
 * Masks fill, dilated cloud, cirrus, cloud, cloud shadow, and snow/ice
 * using the Landsat Collection 2 QA_PIXEL band.
 *
 * Bit layout:
 *   0 – Fill          3 – Cloud
 *   1 – Dilated cloud 4 – Cloud shadow
 *   2 – Cirrus        5 – Snow / ice
 *
 * Remove bit 5 from the mask if seasonal snow is part of the expected spectral
 * signal for your region (e.g. high-latitude tundra).
 */
function maskCloudsAndShadows(image) {
  var qa = image.select('QA_PIXEL');
  var mask = qa.bitwiseAnd(1 << 0).eq(0)   // fill
    .and(qa.bitwiseAnd(1 << 1).eq(0))      // dilated cloud
    .and(qa.bitwiseAnd(1 << 2).eq(0))      // cirrus
    .and(qa.bitwiseAnd(1 << 3).eq(0))      // cloud
    .and(qa.bitwiseAnd(1 << 4).eq(0))      // cloud shadow
    .and(qa.bitwiseAnd(1 << 5).eq(0));     // snow / ice
  return image.updateMask(mask);
}

// ── 4. Preprocessing ──────────────────────────────────────────────────────────

/**
 * Full preprocessing pipeline for a single Landsat image.
 *
 * Applies Collection 2 scale / offset (× 0.0000275 − 0.2), renames bands to
 * common names, then derives EVI, MNDWI, NDBI, and MSI.
 *
 * @param {ee.Image}   image       Raw Landsat image (already cloud-masked).
 * @param {string[]}   rawBands    Sensor-native band names to select.
 * @param {string[]}   commonNames Corresponding output names (BLUE … SWIR2).
 * @return {ee.Image}  Scaled, renamed image with spectral index bands appended.
 */
function preprocessImage(image, rawBands, commonNames) {
  // Scale reflectance and rename. copyProperties returns ee.Element, so it is
  // deferred to the final return to avoid breaking the ee.Image method chain.
  var scaled = image
    .select(rawBands)
    .multiply(0.0000275)
    .subtract(0.2)
    .rename(commonNames);

  // Spectral indices — computed on the scaled, renamed image.
  var evi = scaled.expression(
    '2.5 * ((NIR - RED) / (NIR + 6 * RED - 7.5 * BLUE + 1))',
    {
      NIR:  scaled.select('NIR'),
      RED:  scaled.select('RED'),
      BLUE: scaled.select('BLUE')
    }
  ).rename('EVI');

  var mndwi = scaled.normalizedDifference(['GREEN', 'SWIR1']).rename('MNDWI');
  var ndbi  = scaled.normalizedDifference(['SWIR1',  'NIR' ]).rename('NDBI');
  var msi   = scaled.select('SWIR1').divide(scaled.select('NIR')).rename('MSI');

  // copyProperties is called last so it wraps an ee.Image, not ee.Element.
  return scaled.addBands([evi, mndwi, ndbi, msi])
    .copyProperties(image, image.propertyNames());
}

/**
 * Filters, cloud-masks, and preprocesses a Landsat collection.
 *
 * @param {ee.ImageCollection} collection  Raw Landsat collection.
 * @param {string[]}           rawBands    Sensor-native reflectance band names.
 * @param {string[]}           commonNames Common output band names.
 * @return {ee.ImageCollection}
 */
function preprocessCollection(collection, rawBands, commonNames) {
  return collection
    .filterBounds(aoi)
    .filterDate(CONFIG.startDate, CONFIG.endDate)
    .map(function(image) {
      var masked = maskCloudsAndShadows(image);
      return preprocessImage(masked, rawBands, commonNames);
    });
}

// ── 5. Build Landsat time series ──────────────────────────────────────────────

var bandsL57    = ['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'];
var bandsL89    = ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7'];
var commonBands = ['BLUE', 'GREEN', 'RED', 'NIR', 'SWIR1', 'SWIR2'];

var landsat5 = preprocessCollection(ls5, bandsL57, commonBands);
var landsat7 = preprocessCollection(ls7, bandsL57, commonBands);
var landsat8 = preprocessCollection(ls8, bandsL89, commonBands);
var landsat9 = preprocessCollection(ls9, bandsL89, commonBands);

var allLandsat = landsat5.merge(landsat7).merge(landsat8).merge(landsat9);

print('Landsat 5 scene count:', landsat5.size());
print('Landsat 7 scene count:', landsat7.size());
print('Landsat 8 scene count:', landsat8.size());
print('Landsat 9 scene count:', landsat9.size());
print('Combined scene count:',  allLandsat.size());

// ── 6. CCDC ───────────────────────────────────────────────────────────────────

var ccdResults = ee.Algorithms.TemporalSegmentation.Ccdc({
  collection:           allLandsat,
  breakpointBands:      CONFIG.ccdcBands,
  minObservations:      CONFIG.ccdc.minObservations,
  chiSquareProbability: CONFIG.ccdc.chiSquareProbability,
  minNumOfYearsScaler:  CONFIG.ccdc.minNumOfYearsScaler,
  dateFormat:           CONFIG.ccdc.dateFormat,
  lambda:               CONFIG.ccdc.lambda,
  maxIterations:        CONFIG.ccdc.maxIterations
});

print('CCDC output:', ccdResults);

// ── 7. Stable pixel mask ──────────────────────────────────────────────────────

// Per-pixel maximum change probability across all CCDC segments.
var maxChangeProb = ccdResults
  .select('changeProb')
  .arrayReduce(ee.Reducer.max(), [0])
  .arrayGet([0]);

// Total cloud-free observations summed across all segments.
var totalObs = ccdResults
  .select('numObs')
  .arrayReduce(ee.Reducer.sum(), [0])
  .arrayGet([0]);

var stableMask = maxChangeProb.lte(CONFIG.maxChangeProbability)
  .and(totalObs.gte(CONFIG.minTotalObservations));

// Apply the mask so only stable pixels are written to the export asset.
var stablePixels = stableMask.updateMask(stableMask);

// ── 8. Visualise ──────────────────────────────────────────────────────────────

Map.addLayer(
  stablePixels,
  { palette: ['00FF00'] },
  'Stable pixels (change prob ≤ 1 %)'
);

// ── 9. Export ─────────────────────────────────────────────────────────────────

Export.image.toAsset({
  image:       stablePixels,
  description: CONFIG.export.description,
  assetId:     CONFIG.export.assetId,
  region:      aoi,
  scale:       CONFIG.export.scale,
  maxPixels:   CONFIG.export.maxPixels
});
