/**
 * Minimal Change Pixels
 *
 * Finds Landsat pixels with no CCDC break between 1984 and 2025.
 * CCDC can miss slow or small changes, so check the results before using them.
 *
 * To run it somewhere else, change `aoi` and CONFIG.export.assetId.
 */

var CONFIG = {
  startDate: '1984-01-01',
  endDate: '2025-12-31',
  landsat7EndDate: '2017-01-01',  // Its orbit has drifted since 2017.
  ccdcBands: [
    'GREEN', 'RED', 'NIR', 'SWIR1', 'SWIR2',
    'EVI', 'MNDWI', 'NDBI'
  ],
  tmaskBands: ['GREEN', 'SWIR1'],
  ccdc: {
    minObservations: 6,
    chiSquareProbability: 0.99,
    minNumOfYearsScaler: 1.33,
    dateFormat: 1,
    // Earth Engine's default is 20, for reflectance stored as 0-10000.
    // Reflectance here is 0-1, so it is 20 / 10000.
    lambda: 0.002,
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

// Demo area: part of Mississauga, Ontario.
var aoi = ee.Geometry.Rectangle([-79.69, 43.56, -79.67, 43.58]);
Map.centerObject(aoi, 11);
Map.addLayer(aoi, {color: 'f03b20'}, 'Area of interest', false);

function maskInvalidPixels(image) {
  var qa = image.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(parseInt('111111', 2)).eq(0);
  var unsaturated = image.select('QA_RADSAT').eq(0);
  return image.updateMask(clear).updateMask(unsaturated);
}

// Scenes from the same satellite, orbit path and day share a key.
function overpassKey(image) {
  return ee.String(image.get('SPACECRAFT_ID'))
    .cat('_').cat(ee.Number(image.get('WRS_PATH')).toInt().format('%d'))
    .cat('_').cat(ee.String(image.get('DATE_ACQUIRED')));
}

function preprocessImage(image, rawBands, commonNames) {
  var scaled = image.select(rawBands)
    .multiply(0.0000275)
    .add(-0.2)
    .rename(commonNames);

  return ee.Image(scaled.copyProperties(image, ['system:time_start']))
    .set('overpass_key', overpassKey(image));
}

// Neighbouring Landsat scenes overlap, so one overpass can cover a pixel twice.
// Join them so CCDC doesn't count the same observation two times.
function mosaicOverpasses(scenes) {
  var grouped = ee.Join.saveAll({matchesKey: 'same_overpass'}).apply({
    primary: scenes.distinct('overpass_key'),
    secondary: scenes,
    condition: ee.Filter.equals({leftField: 'overpass_key', rightField: 'overpass_key'})
  });
  return ee.ImageCollection(grouped).map(function(image) {
    return ee.ImageCollection.fromImages(image.get('same_overpass')).mosaic()
      .copyProperties(image, ['system:time_start']);
  });
}

// Reflectance over dark water can be slightly negative, and normalizedDifference
// masks negative inputs. Raising them to a small positive number keeps the pixel.
function addIndices(image) {
  var floored = image.select(commonBands).max(0.0001);
  var evi = floored.expression(
    '2.5 * ((NIR - RED) / (NIR + 6 * RED - 7.5 * BLUE + 1))',
    {NIR: floored.select('NIR'), RED: floored.select('RED'), BLUE: floored.select('BLUE')}
  ).rename('EVI');
  var mndwi = floored.normalizedDifference(['GREEN', 'SWIR1']).rename('MNDWI');
  var ndbi = floored.normalizedDifference(['SWIR1', 'NIR']).rename('NDBI');
  return image.addBands([evi, mndwi, ndbi]);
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
var landsat7 = preprocessCollection('LANDSAT/LE07/C02/T1_L2', bandsL57, commonBands)
  .filterDate('1999-01-01', CONFIG.landsat7EndDate);
var landsat8 = preprocessCollection('LANDSAT/LC08/C02/T1_L2', bandsL89, commonBands);
var landsat9 = preprocessCollection('LANDSAT/LC09/C02/T1_L2', bandsL89, commonBands);

var allScenes = landsat5.merge(landsat7).merge(landsat8).merge(landsat9);
var allLandsat = mosaicOverpasses(allScenes)
  .map(addIndices)
  .sort('system:time_start');

print('Landsat scene counts', ee.Dictionary({
  Landsat_5: landsat5.size(),
  Landsat_7: landsat7.size(),
  Landsat_8: landsat8.size(),
  Landsat_9: landsat9.size(),
  combined: allScenes.size(),
  unique_overpasses: allLandsat.size()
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

// changeProb is the pseudo-probability that a segment's break is real.
// Stable pixels need 0 in every segment, so flag any value above 0.
var maxChangeFlag = ccdResults.select('changeProb')
  .arrayReduce(ee.Reducer.max(), [0])
  .arrayGet([0])
  .gt(0)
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

// Set CONFIG.export.assetId first, then start this from the Tasks panel.
Export.image.toAsset({
  image: diagnostics,
  description: CONFIG.export.description,
  assetId: CONFIG.export.assetId,
  region: aoi,
  scale: CONFIG.export.scale,
  maxPixels: CONFIG.export.maxPixels
});
