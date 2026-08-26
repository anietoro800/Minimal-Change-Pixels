/**
 * Minimal Change Pixels — CCDC stability-screening demonstration
 *
 * Identifies Landsat pixels for which CCDC records no temporal break over a
 * four-decade observation period. The output is a screening mask, not proof
 * that land cover never changed: gradual change, short-lived disturbance, or
 * change below the model's detection threshold may remain.
 *
 * The default AOI is deliberately small so the script can be run as a public
 * demonstration. Replace `aoi` and the export asset ID for project use.
 */

var CONFIG = {
  startDate: '1984-01-01',
  endDate: '2025-12-31',
  ccdcBands: [
    'GREEN', 'RED', 'NIR', 'SWIR1', 'SWIR2',
    'EVI', 'MNDWI', 'NDBI', 'MSI'
  ],
  tmaskBands: ['GREEN', 'SWIR1'],
  ccdc: {
    minObservations: 6,
    chiSquareProbability: 0.99,
    minNumOfYearsScaler: 1.33,
    dateFormat: 1,
    lambda: 20,
    maxIterations: 25000
  },
  minTotalObservations: 40,
  export: {
    description: 'MinimalChangePixelsDiagnostics',
    assetId: 'projects/your-project/assets/MinimalChangePixelsDiagnostics',
    scale: 30,
    maxPixels: 1e13
  }
};

// Mixed urban, agricultural, and lake-shore land cover near Toronto, Canada.
var aoi = ee.Geometry.Rectangle([-79.69, 43.56, -79.67, 43.58]);
Map.centerObject(aoi, 11);
Map.addLayer(aoi, {color: 'f03b20'}, 'Area of interest', false);

function maskInvalidPixels(image) {
  var qa = image.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(parseInt('111111', 2)).eq(0);
  var unsaturated = image.select('QA_RADSAT').eq(0);
  return image.updateMask(clear).updateMask(unsaturated);
}

function preprocessImage(image, rawBands, commonNames) {
  var scaled = image.select(rawBands)
    .multiply(0.0000275)
    .add(-0.2)
    .rename(commonNames);

  var evi = scaled.expression(
    '2.5 * ((NIR - RED) / (NIR + 6 * RED - 7.5 * BLUE + 1))',
    {NIR: scaled.select('NIR'), RED: scaled.select('RED'), BLUE: scaled.select('BLUE')}
  ).rename('EVI');
  var mndwi = scaled.normalizedDifference(['GREEN', 'SWIR1']).rename('MNDWI');
  var ndbi = scaled.normalizedDifference(['SWIR1', 'NIR']).rename('NDBI');
  var msi = scaled.select('SWIR1').divide(scaled.select('NIR')).rename('MSI');

  return scaled.addBands([evi, mndwi, ndbi, msi])
    .copyProperties(image, ['system:time_start']);
}

function preprocessCollection(collectionId, rawBands, commonNames) {
  return ee.ImageCollection(collectionId)
    .filterBounds(aoi)
    .filterDate(CONFIG.startDate, CONFIG.endDate)
    .map(maskInvalidPixels)
    .map(function(image) {
      return preprocessImage(image, rawBands, commonNames);
    });
}

var bandsL57 = ['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7'];
var bandsL89 = ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7'];
var commonBands = ['BLUE', 'GREEN', 'RED', 'NIR', 'SWIR1', 'SWIR2'];

var landsat5 = preprocessCollection('LANDSAT/LT05/C02/T1_L2', bandsL57, commonBands);
var landsat7 = preprocessCollection('LANDSAT/LE07/C02/T1_L2', bandsL57, commonBands);
var landsat8 = preprocessCollection('LANDSAT/LC08/C02/T1_L2', bandsL89, commonBands);
var landsat9 = preprocessCollection('LANDSAT/LC09/C02/T1_L2', bandsL89, commonBands);

var allLandsat = landsat5.merge(landsat7).merge(landsat8).merge(landsat9)
  .sort('system:time_start');

print('Landsat scene counts', ee.Dictionary({
  Landsat_5: landsat5.size(),
  Landsat_7: landsat7.size(),
  Landsat_8: landsat8.size(),
  Landsat_9: landsat9.size(),
  combined: allLandsat.size()
}));

var ccdResults = ee.Algorithms.TemporalSegmentation.Ccdc({
  collection: allLandsat,
  breakpointBands: CONFIG.ccdcBands,
  tmaskBands: CONFIG.tmaskBands,
  minObservations: CONFIG.ccdc.minObservations,
  chiSquareProbability: CONFIG.ccdc.chiSquareProbability,
  minNumOfYearsScaler: CONFIG.ccdc.minNumOfYearsScaler,
  dateFormat: CONFIG.ccdc.dateFormat,
  lambda: CONFIG.ccdc.lambda,
  maxIterations: CONFIG.ccdc.maxIterations
});

// changeProb is a per-segment break indicator: 1 when a break is detected and
// 0 when it is not. It is not a continuous probability raster.
var maxChangeFlag = ccdResults.select('changeProb')
  .arrayReduce(ee.Reducer.max(), [0])
  .arrayGet([0])
  .rename('max_change_flag');

var totalObservations = ccdResults.select('numObs')
  .arrayReduce(ee.Reducer.sum(), [0])
  .arrayGet([0])
  .rename('total_observations');

var stable = maxChangeFlag.eq(0)
  .and(totalObservations.gte(CONFIG.minTotalObservations))
  .rename('stable');

var diagnostics = stable.toByte()
  .addBands(maxChangeFlag.toByte())
  .addBands(totalObservations.toInt16());

Map.addLayer(stable.selfMask(), {palette: ['2ca25f']},
  'CCDC no-break pixels (observation threshold met)');
Map.addLayer(maxChangeFlag.selfMask(), {palette: ['de2d26']},
  'At least one CCDC break', false);
Map.addLayer(totalObservations,
  {min: 40, max: 400, palette: ['fff7bc', 'fec44f', 'd95f0e']},
  'Total clear observations', false);

var pixelArea = ee.Image.pixelArea();
var stableArea = pixelArea.updateMask(stable).reduceRegion({
  reducer: ee.Reducer.sum(), geometry: aoi, scale: CONFIG.export.scale,
  maxPixels: CONFIG.export.maxPixels, tileScale: 16
}).getNumber('area');

var evaluatedArea = pixelArea.updateMask(maxChangeFlag.mask())
  .updateMask(totalObservations.gte(CONFIG.minTotalObservations))
  .reduceRegion({
    reducer: ee.Reducer.sum(), geometry: aoi, scale: CONFIG.export.scale,
    maxPixels: CONFIG.export.maxPixels, tileScale: 16
  }).getNumber('area');

print('Stable area (km²)', stableArea.divide(1e6));
print('Evaluated area meeting observation threshold (km²)', evaluatedArea.divide(1e6));
print('Stable share of evaluated area (%)', stableArea.divide(evaluatedArea).multiply(100));

// Update CONFIG.export.assetId before starting the task in the Tasks panel.
Export.image.toAsset({
  image: diagnostics,
  description: CONFIG.export.description,
  assetId: CONFIG.export.assetId,
  region: aoi,
  scale: CONFIG.export.scale,
  maxPixels: CONFIG.export.maxPixels
});
