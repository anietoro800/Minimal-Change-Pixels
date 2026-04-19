# Minimal Change Pixels

A Google Earth Engine script for finding pixels that have stayed spectrally stable across a 40-year Landsat time series. The idea is simple: if you have training data for one year, you can reuse it for other years — but only for pixels where the land cover actually hasn't changed. This script finds those pixels.

## Background

Collecting labelled training data for every year in a long time series isn't realistic. A common workaround is to take contemporary reference data and project it across years, which only holds up for pixels that were never disturbed.

CCDC fits a harmonic regression model to each pixel's reflectance over time and flags breakpoints where the spectral signal deviates from the expected seasonal pattern. Pixels that never trigger a breakpoint — or where the cumulative change probability stays below 1% — are treated as temporally stable and safe to reuse as training data across time.

## What the script does

1. Loads and harmonises Landsat 5, 7, 8, and 9 surface reflectance (1984–2025), masking clouds, shadows, and snow.
2. Derives four spectral indices per image: EVI, MNDWI, NDBI, MSI.
3. Runs CCDC across nine spectral dimensions per pixel.
4. Produces a binary mask where stable pixels (change prob ≤ 1%, ≥ 20 clear observations) have value 1.

### CCDC parameters

| Parameter | Value | What it controls |
|---|---|---|
| `minObservations` | 4 | Observations needed to start a segment |
| `chiSquareProbability` | 0.99 | How strict the breakpoint threshold is |
| `minNumOfYearsScaler` | 1.33 | Minimum segment length in years |
| `dateFormat` | 1 | Fractional year encoding |
| `lambda` | 0.002 | Regularisation — keeps the model from overfitting |
| `maxIterations` | 25 000 | Fitting iteration cap |

## Usage

1. Open the [GEE Code Editor](https://code.earthengine.google.com).
2. Copy [`scripts/main.js`](scripts/main.js) into a new script.
3. Update the `aoi` variable and `CONFIG.export.assetId` for your study area.
4. Run — stable pixels show up green on the map and an export task gets queued.

## Output

A 30 m binary raster exported to your GEE Assets. Use it as a mask to filter any reference dataset down to stable locations before training a classifier.

## Dependencies

- Google Earth Engine account
- Landsat Collection 2 Level-2:
  - `LANDSAT/LT05/C02/T1_L2` — Landsat 5
  - `LANDSAT/LE07/C02/T1_L2` — Landsat 7
  - `LANDSAT/LC08/C02/T1_L2` — Landsat 8
  - `LANDSAT/LC09/C02/T1_L2` — Landsat 9

## Citation

> Zhu, Z., & Woodcock, C. E. (2014). Continuous change detection and classification of land cover using all available Landsat data. *Remote Sensing of Environment*, 144, 152–171. https://doi.org/10.1016/j.rse.2014.01.011
