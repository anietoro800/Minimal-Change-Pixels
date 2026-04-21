# Minimal Change Pixels

A Google Earth Engine script for finding pixels that have stayed spectrally stable across a 40-year Landsat time series. The idea is simple: if you have training data for one year, you can reuse it for other years, but only for pixels where the land cover actually hasn't changed over the entire time series. This script helps you find those pixels, inspired by the methodology of Amani et al. (2022). 

## Background

Collecting labelled training data for every year in a long time series is not realistic (and also extremely complex if you decide to extend your analysis period back into the 80s and 90s). A proposed workaround is to take contemporary reference data and project it across your entire study period. This strategy, however, only holds up for pixels that have never experienced actual change.

To find those pixels we can use the CCD algorithm (Zhu and Woodcock, 2014), which fits a harmonic regression model to each pixel's reflectance over time and flags breakpoints where the spectral signal deviates from the expected seasonal pattern. Pixels that never trigger a breakpoint, or where the cumulative change probability is low enough, are treated as temporally stable and safe to reuse as training data across time.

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

## Output

A 30 m binary raster exported to your GEE Assets. Use it as a mask to filter any reference dataset down to stable locations before training a classifier.

## Dependencies

- Google Earth Engine account
- Landsat Collection 2 Level-2 Tier 1:
  - `LANDSAT/LT05/C02/T1_L2` — Landsat 5
  - `LANDSAT/LE07/C02/T1_L2` — Landsat 7
  - `LANDSAT/LC08/C02/T1_L2` — Landsat 8
  - `LANDSAT/LC09/C02/T1_L2` — Landsat 9

## Citation

> Amani, M., Kakooei, M., Ghorbanian, A., Warren, R., Mahdavi, S., Brisco, B., Moghimi, A., Bourgeau-Chavez, L., Toure, S., Paudel, A., Sulaiman, A., & Post, R. (2022). Forty years of wetland status and trends analyses in the Great Lakes using Landsat archive imagery and Google Earth Engine. *Remote Sensing*, 14(15), Article 3778. https://doi.org/10.3390/rs14153778

> Zhu, Z., & Woodcock, C. E. (2014). Continuous change detection and classification of land cover using all available Landsat data. *Remote Sensing of Environment*, 144, 152–171. https://doi.org/10.1016/j.rse.2014.01.011
