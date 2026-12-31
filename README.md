# Minimal Change Pixels

A Google Earth Engine script that finds Landsat pixels with no detected change between 1984 and 2025. If you only have training data for one year, these are the pixels where it makes sense to reuse the labels for other years.

## Background

Collecting labelled training data for every year of a long time series isn't realistic, especially once you go back into the 80s and 90s. One workaround is to take recent reference data and apply it to the whole study period, but that only works where the land cover has stayed the same.

To find those places, the script runs CCDC (Zhu and Woodcock, 2014) on every pixel. CCDC fits a seasonal curve to the pixel's reflectance and records a break when new observations stop following it. Pixels with no breaks are kept. The idea comes from Amani et al. (2022), who mapped 40 years of wetland change in the Great Lakes.

![Two simulated pixel time series. The first follows the same seasonal curve from 1984 to 2025 and is kept. The second shifts in 2003, which CCDC records as a break, so it is dropped.](docs/ccdc_example.svg)

*Simulated data, to show what CCDC looks for.*

## What the script does

1. Loads Landsat 5, 7, 8 and 9 surface reflectance (Collection 2 Level-2, Tier 1).
2. Masks clouds, cloud shadow, snow, fill and saturated pixels, then applies the scale factors.
3. Calculates EVI, MNDWI, NDBI and MSI for each image.
4. Runs CCDC on nine bands: green, red, NIR, SWIR1, SWIR2 and the four indices.
5. Keeps pixels with no break and at least 40 clear observations.

## Usage

1. Copy [`scripts/main.js`](scripts/main.js) into a new script in the [Code Editor](https://code.earthengine.google.com).
2. Change `aoi` to your study area, or leave it as is to run the demo.
3. Set `CONFIG.export.assetId` to a path in your own project.
4. Run it, then start the export from the Tasks panel.

Stable pixels show up in green. The break and observation count layers are turned off by default. If the map runs out of memory, use the export instead.

## Output

A 30 m image with three bands:

| Band | Description |
|---|---|
| `stable` | 1 if the pixel has no break and at least 40 observations, otherwise 0 |
| `max_change_flag` | Highest `changeProb` value across the pixel's segments, saved as an integer. 1 means CCDC found a break |
| `total_observations` | Number of observations used in the CCDC fits |

`changeProb` is CCDC's pseudo-probability that a break is real. A pixel only counts as stable if it is 0 in every segment.

## Demo

The demo area is about 3.6 km² of suburban Mississauga, Ontario. I ran it on August 26, 2026 with 1,663 Landsat scenes. 3.59 km² had enough observations, and 1.94 km² of that (54%) had no break. The full numbers are in [`results/demo_summary.json`](results/demo_summary.json).

I haven't checked these pixels against reference data, so 54% is not an accuracy figure.

## Parameters

| Parameter | Value | What it controls |
|---|---:|---|
| `minObservations` | 6 | Observations needed to flag a change |
| `chiSquareProbability` | 0.99 | Threshold for detecting a change. Higher values flag fewer changes |
| `minNumOfYearsScaler` | 1.33 | Minimum number of years before a new fit |
| `lambda` | 20 | LASSO regularization, to limit overfitting |
| `maxIterations` | 25000 | Maximum LASSO iterations |
| `minTotalObservations` | 40 | Observations a pixel needs to be considered at all |

The first five are Earth Engine's defaults. `minTotalObservations` is my own cutoff, so check the observation count layer before using it somewhere else.

## Limitations

- CCDC can miss slow trends, short events and small changes, so a pixel with no break may still have changed.
- The Landsat sensors aren't harmonized. Bands are only renamed to match, so differences between sensors are still in the data.
- Check the labels on stable pixels against imagery or field data before training with them.

## References

Amani, M., Kakooei, M., Ghorbanian, A., Warren, R., Mahdavi, S., Brisco, B., Moghimi, A., Bourgeau-Chavez, L., Toure, S., Paudel, A., Sulaiman, A., & Post, R. (2022). Forty years of wetland status and trends analyses in the Great Lakes using Landsat archive imagery and Google Earth Engine. *Remote Sensing*, 14(15), 3778. https://doi.org/10.3390/rs14153778

Zhu, Z., & Woodcock, C. E. (2014). Continuous change detection and classification of land cover using all available Landsat data. *Remote Sensing of Environment*, 144, 152–171. https://doi.org/10.1016/j.rse.2014.01.011

Earth Engine docs: [CCDC function](https://developers.google.com/earth-engine/apidocs/ee-algorithms-temporalsegmentation-ccdc), [CCDC output bands](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_GLOBAL_CCDC_V1)

## License

[MIT](LICENSE). Landsat data courtesy of the U.S. Geological Survey.
