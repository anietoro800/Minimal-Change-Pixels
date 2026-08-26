# Minimal Change Pixels

Google Earth Engine workflow for screening Landsat pixels that record no CCDC breakpoint over a four-decade time series. The output can narrow a candidate training set to relatively stable locations, but it is not proof that land cover never changed.

## Why this exists

Reference labels are often available for only one date. Reusing them across a long time series is defensible only where the mapped class is stable. This script uses Continuous Change Detection and Classification (CCDC) as an initial stability screen, following the general motivation of Amani et al. (2022).

![Workflow: Landsat preprocessing, CCDC, diagnostics, and a screened stable-pixel mask](docs/workflow.svg)

## What the script does

1. Loads Landsat 5, 7, 8, and 9 Collection 2 Level-2 imagery from 1984 through 2025.
2. Applies the published optical scale and offset, then masks cloud, shadow, snow, fill, and radiometrically saturated pixels.
3. Renames sensor-specific bands to a common schema and derives EVI, MNDWI, NDBI, and MSI. It does not apply an empirical cross-sensor harmonization model.
4. Runs CCDC on nine spectral dimensions, with iterative TMask using green and SWIR1.
5. Marks a pixel as screened-stable only when CCDC records no break and at least 40 valid observations are represented in fitted segments.
6. Displays and exports the stable mask, maximum break flag, and total observation count so the classification can be audited.

## Important correction

CCDC's `changeProb` array is a per-segment break indicator, not a continuous posterior probability. The script therefore tests whether the maximum flag equals zero. The earlier “change probability ≤ 1%” description was misleading.

## Run it

1. Open [scripts/main.js](scripts/main.js) in the Earth Engine Code Editor.
2. Run the default public demonstration AOI near Toronto, or replace `aoi` with your own geometry.
3. Inspect the stable, detected-break, and observation-count layers together.
4. Read the three area statistics printed in the Console.
5. To export, replace `CONFIG.export.assetId`, rerun, and start the task in the Tasks panel.

The default AOI is intentionally small enough for a portfolio demonstration. A larger region may require tiling and longer batch processing.

## Reproduced demonstration result

The default AOI was run through Earth Engine on 2026-08-26. The workflow evaluated 1,663 Landsat scenes. Of 3.592 km² meeting the observation threshold, 1.945 km² (54.14%) recorded no CCDC break. The machine-readable output is in [results/demo_summary.json](results/demo_summary.json).

This is a genuine workflow result, not an accuracy estimate. A direct map-thumbnail request exceeded Earth Engine's interactive memory limit; the statistic completed with `tileScale: 16`. Operational maps should use the batch export already defined in the script.

## Parameters

| Parameter | Value | Interpretation |
|---|---:|---|
| `minObservations` | 6 | Consecutive observations required to flag a change; Earth Engine's documented default |
| `chiSquareProbability` | 0.99 | Change-detection threshold used by CCDC |
| `minNumOfYearsScaler` | 1.33 | Minimum segment-duration scaling |
| `lambda` | 20 | Earth Engine's documented LASSO default |
| `minTotalObservations` | 40 | Repository-level screen for thin time series; inspect the observation raster rather than assuming this is universally sufficient |

These are reproducible starting values, not universally optimal settings. Sensitivity analysis and independent temporal reference data are needed before operational use.

## Output bands

| Band | Meaning |
|---|---|
| `stable` | 1 when no CCDC break is recorded and the observation threshold is met; otherwise 0 |
| `max_change_flag` | 1 when at least one segment records a break |
| `total_observations` | Sum of valid observations across fitted CCDC segments |

## Limitations

- “No detected break” does not mean “no change.” Gradual trends, short events, mixed pixels, and changes smaller than the detection threshold can be missed.
- Landsat 5/7 and Landsat 8/9 bands are renamed into a shared schema but are not empirically harmonized.
- Stable candidate labels still need class checks against appropriate reference imagery or field data.
- The default AOI and thresholds demonstrate the workflow; they do not validate it for another landscape.

## References

- Amani, M., et al. (2022). Forty years of wetland status and trends analyses in the Great Lakes using Landsat archive imagery and Google Earth Engine. *Remote Sensing, 14*(15), 3778. https://doi.org/10.3390/rs14153778
- Zhu, Z., & Woodcock, C. E. (2014). Continuous change detection and classification of land cover using all available Landsat data. *Remote Sensing of Environment, 144*, 152–171. https://doi.org/10.1016/j.rse.2014.01.011
- [Earth Engine CCDC API documentation](https://developers.google.com/earth-engine/apidocs/ee-algorithms-temporalsegmentation-ccdc)

## License

Code is available under the [MIT License](LICENSE). Landsat data are courtesy of the U.S. Geological Survey.
