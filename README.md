# Minimal Change Pixels

A Google Earth Engine script that finds places where the land cover hasn't visibly changed since 1984, using Landsat satellite images.

It's meant for people mapping land cover over several decades. To train a classifier you need labelled points ("this is forest", "this is cropland"), and usually those only exist for recent years. If a spot hasn't changed since 1984, a label from today also works for 1984 and every year in between. This script tells you which spots those are.

![Landsat images of Mississauga, Ontario in September 1985 and September 2024. Most of the fields and building sites in 1985 are housing by 2024. A box marks the demo area.](docs/demo_area.jpg)

*Mississauga, Ontario, from Landsat 5 and Landsat 8. A label collected in one of the new neighbourhoods today would be wrong for 1985. One collected in the woods along the river would probably still be right.*

## How it works

1. Loads every Landsat 5, 7, 8 and 9 image of your area from 1984 to 2025 and removes clouds, shadows and snow. Landsat 7 stops at the end of 2016 because its orbit drifted after that. Neighbouring images from the same pass are joined, so no observation counts twice.
2. Calculates three indices that help separate vegetation (EVI), water (MNDWI) and built-up land (NDBI).
3. Runs CCDC (Continuous Change Detection and Classification) on each 30 m pixel, using those indices plus the green, red and infrared bands. CCDC learns the pixel's normal seasonal pattern and records a break when several images in a row stop matching it.
4. Keeps the pixels that never had a break. Pixels with fewer than 40 clear images are left out, because there isn't enough data to tell.

I got the idea from Amani et al. (2022), who mapped wetlands across the Great Lakes over 40 years of Landsat images. CCDC is from Zhu and Woodcock (2014) and is built into Earth Engine.

## Usage

You need an [Earth Engine](https://earthengine.google.com) account.

1. Paste [`scripts/main.js`](scripts/main.js) into the [Code Editor](https://code.earthengine.google.com).
2. Set `aoi` to the area you want, or leave it to run the demo.
3. In `CONFIG.export.assetId`, replace `your-project` with the name of your Earth Engine project. The result gets saved there.
4. Run it, then start the export from the Tasks panel.

Stable pixels show up in green on the map. If the map gives a memory error, skip it and use the export.

Once the export is done, you can use it to filter your labelled points. Here `labels` is your own point collection:

```js
var stable = ee.Image('projects/your-project/assets/MinimalChangePixelsDiagnostics')
  .select('stable');

var stableLabels = stable
  .sampleRegions({collection: labels, scale: 30, geometries: true})
  .filter(ee.Filter.eq('stable', 1));
```

## Output

| Band | Description |
|---|---|
| `stable` | 1 if the pixel had no break and has at least 40 clear images, otherwise 0 |
| `max_change_flag` | 1 if CCDC found a break, otherwise 0 |
| `total_observations` | How many clear images CCDC used for the pixel |

## Demo

The script is set up to run on the box in the images above, about 3.6 km² of Mississauga. It covers new housing as well as woods that were already there in 1985, so it's a good place to try the script before switching to your own area.

## Settings

These are at the top of the script, along with the start and end dates. They're Earth Engine's defaults, except two. `minTotalObservations` is 40, which is about one clear image per year. `lambda` is Earth Engine's default of 20 divided by 10,000, because the default is meant for reflectance stored as 0 to 10,000 and this script uses 0 to 1.

| Setting | Value | What it does |
|---|---:|---|
| `minObservations` | 6 | How many images in a row have to look different before it counts as a break |
| `chiSquareProbability` | 0.99 | How different they have to look. Raise it to get fewer breaks |
| `minNumOfYearsScaler` | 1.33 | How many years of images CCDC needs before it fits a new pattern. Raise it to make it wait longer |
| `lambda` | 0.002 | Keeps the seasonal pattern from following noise. Higher values smooth it more |
| `maxIterations` | 25000 | Limit on how long the fitting can run |
| `minTotalObservations` | 40 | Fewest clear images a pixel can have. Raise it if you want to be stricter |

## Limitations

- CCDC can miss slow changes, like a forest gradually thinning out, and changes smaller than a pixel. Look at a sample of your points in older imagery before training on them.
- The older Landsat sensors measure colour slightly differently from the newer ones, and the script doesn't correct for that. It could cause some false breaks.
- Early versions of this script used a `lambda` of 20, which flattened the seasonal pattern. If you made a map with one, run it again.

## References

Amani, M., Kakooei, M., Ghorbanian, A., Warren, R., Mahdavi, S., Brisco, B., Moghimi, A., Bourgeau-Chavez, L., Toure, S., Paudel, A., Sulaiman, A., & Post, R. (2022). Forty years of wetland status and trends analyses in the Great Lakes using Landsat archive imagery and Google Earth Engine. *Remote Sensing*, 14(15), 3778. https://doi.org/10.3390/rs14153778

Zhu, Z., & Woodcock, C. E. (2014). Continuous change detection and classification of land cover using all available Landsat data. *Remote Sensing of Environment*, 144, 152–171. https://doi.org/10.1016/j.rse.2014.01.011

## License

[MIT](LICENSE). Landsat images courtesy of the U.S. Geological Survey.
