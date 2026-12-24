# User guide

From the download to your first map, in the order you will do it. Allow about fifteen minutes the first time, most of them on Google's pages.

## Install

1. [Download SnowMapPy]({download}). It needs Windows 10 or 11, and no administrator rights.
2. Open the file, accept the terms, choose Install, then Open SnowMapPy.

![The setup window of SnowMapPy: the terms to accept, the folder, and the Install button](setup)

SnowMapPy is new, and its setup file has no paid signature. Your computer may therefore stop to ask:

- **Your browser** may hold the file back. In Edge, open Downloads, then the menu beside the file: Keep, Show more, Keep anyway. Other browsers ask in their own words, in the same place.
- **Windows** may show "Windows protected your PC". Choose More info, then Run anyway.
- **If Windows refuses and offers no way on**, this computer only runs programs that Microsoft or your organisation already knows. Leave that protection on: ask your IT support, or use the [Python package]({package}), which gives the same values.

## Connect Earth Engine

SnowMapPy downloads the satellite days from Google Earth Engine, with your own Google account and your own Cloud project. Both are free for research, teaching and other non-commercial use. The Earth Engine account page, at the bottom left of the app, holds the three steps and ticks them off.

![The Earth Engine account page of SnowMapPy, with its three steps: sign in, register a Cloud project, enter its id](account)

### Sign in

**If you were invited**, choose Sign in with Google, then Continue when Google says that it has not checked the app. You sign in again every 7 days.

**Otherwise**, sign in with a file of your own until Google has reviewed SnowMapPy. You make it once, and it needs no invitation and no weekly sign-in:

1. On the account page, choose Use a sign-in file of your own, then Open Google's page. Use the Google account you have for Earth Engine.
2. Let Google create a new project, choose Desktop app, agree to the terms and continue.
3. Choose Download JSON and keep the file: Google offers it once only.
4. In SnowMapPy, choose Choose the file, then Sign in with Google.

Only the account that made the file can sign in with it. At a university, your IT support may have to allow SnowMapPy first: [this page](../administrators/) is written for them.

### Register your project

A Cloud project is the place in your Google account where Earth Engine counts your use.

1. Choose Open the registration page, pick your project, or create one there (any name will do), and answer Google's questions about what it is for. If Google first asks to enable the Earth Engine API, choose Enable. It also asks for 2-Step Verification on your account.
2. Type the project's id in SnowMapPy and choose Save project. It looks like `my-snow-project` and stands beside the project's name on Google's page.

Earth Engine is free for research, teaching and non-profit work. Paid services, and most operational use by public agencies, need a licence from Google: see [who may use it free of charge](https://earthengine.google.com/noncommercial/). Google asks you to confirm your use once a year.

## Make a run

Choose New run. The defaults are the published method, so a first run needs a region, two dates and a folder.

![The New run screen of SnowMapPy: region, dates, result folder and the method, with a summary of the run beside them](new-run)

- **Region**: a shapefile (.shp) with the outline of your region, in any coordinate system. The app shows it on a map before it uses it. When the file holds several shapes, only the first one is used: to have them all, merge them into one first (in QGIS: Vector, Geoprocessing Tools, Dissolve). The region lies between 56° S and 60° N, where there is elevation data, and spans at most about 23° by 23°.
- **Dates**: any period since 24 February 2000. Each day needs the 3 days before it and the 2 after, so the result is 5 days shorter than the dates you give. The end date itself is not included. The Terra satellite stopped on 1 December 2026: later days come from Aqua alone, with more gaps to fill.
- **Result**: a folder, and a name. A result is itself one folder, whose name ends in .zarr. Beside it, a small table (`NAME_pixel_counters.csv`) counts, for each day, the pixels without a clear view and those each step filled.
- **Method**: how the gaps are filled. The small "i" buttons say what each choice does.

No shapefile at hand? Try with [this example region](../example-region.zip). Extract the file first.

Choose Start run. You can close the window: the run goes on. Finished days are saved in blocks of 32, so after a cancel or a power cut, Resume run goes on from the days already saved. As a measure, a full year over a region of about 200 by 200 km took 15 seconds on a connection of 4 MB/s.

![A finished run in SnowMapPy, with the days saved, the time taken and the memory used](card-run)

## Read the result

- **The map** shows one day; a finished result opens on its snowiest one. Move through the days with the slider, or play them. Where a pixel has no value, the background map shows through.
- **Snow days** maps the share of the days each place was under snow.
- **Show FSC** reads the same days as fractional snow cover, from a published equation or your own.
- **One pixel**: click the map, or type a longitude and a latitude, and read its whole series.
- **The region**: the area under snow day by day, as a typical year, or year by year.
- **Gaps filled each day**: how much was hidden, and which step filled it.

![The region's statistics in SnowMapPy: area under snow, largest extent, and the share of the region under snow day by day](card-region)

The stored values are the MODIS snow index (NDSI snow cover), from 0 to 100. It is an index, not the share of the ground under snow. For that share, use FSC.

Below 1,000 m every pixel is written as 0, snow-free, whatever the satellites saw: the published method was made for mountains. A 0 there does not mean that no snow was seen.

## Take it to other programs

Save in other formats, at the top of a result, leads to the card that writes the days you choose:

- **GeoTIFF** for QGIS and ArcGIS, with one band for each day.
- **NetCDF** for models, R, Panoply and CDO.
- **CSV of the region** for a spreadsheet: a line for each day, with the columns you tick. Decimal comma writes it for a spreadsheet set to French, German or Spanish. If everything lands in one column, import the file instead: in Excel, choose Data, From Text/CSV, and the comma as delimiter.
- The result folder opens in Python as it is, with `xarray.open_zarr("my_result.zarr")`.

## Keep a run up to date

For a season still under way, turn on Keep up to date in New run: you give only the first day. To end on a given day, fill in Stop after, under Options. SnowMapPy then starts with Windows, looks for new days every 6 hours from its icon by the clock, and tells you when they are in. Earth Engine gets a new MODIS day after 4 to 6 days most often.

To stop it, open each run kept up to date and switch Keep up to date off. Once none is left, SnowMapPy no longer starts with Windows.

## Work with an AI assistant

Connect an AI assistant, on the left, asks which folders the assistant may use, then gives what it needs: for Claude Desktop and others that speak MCP, a text for their settings file; for Claude Code, ChatGPT and Gemini, a command to run once in a terminal (the Terminal program of Windows). The page says where each one goes. Then ask in your own words: "Use SnowMapPy to fill the gaps over my region for last winter, then tell me which day had the most snow." Its runs appear in the same list as yours.

![The Connect an AI assistant screen of SnowMapPy, with the folders it may use and the entry to give to the assistant](assistant)

## New versions

When it starts, and once a day while it is open, SnowMapPy looks for a newer version and shows what changed. It installs one only when you say so, and never while a run is working. Your runs, results and sign-in stay as they are.

## When something goes wrong

- **Google says that access is blocked**: this account is not invited. Cancel in SnowMapPy, and use a sign-in file of your own.
- **Google says that your administrator must allow the app**: give your IT support [this page](../administrators/), or use a personal Google account.
- **The project is not registered for Earth Engine**: open the registration page from the account page, and pick the project whose id you typed. Google also asks you to confirm the project's use once a year.
- **Earth Engine is busy, or the project's quota is used up**: wait a few minutes, then choose Resume run. If the message comes back, the project has used its free computing of the month: 150 hours, or 1,000 with a billing account, which Google does not charge for non-commercial use. Downloads are fast again on the 1st of the next month.
- **The connection dropped, the computer restarted, the disk was full**: the days already saved are kept. Open the run and choose Resume run.
- **The region is refused**: SnowMapPy needs the outline of an area, a polygon shapefile, with its .prj file in the same folder.
- **An antivirus program stops SnowMapPy**: new programs without a paid signature are sometimes mistaken for a danger. Leave the protection on, and [tell us]({issues}) its name and what it said, so that we can report the mistake to its maker.
- **Anything else**: [tell us]({issues}). Leave out your email address and your project's id, because that page is public.

## Cite SnowMapPy

If SnowMapPy helped your work, please cite [the paper](https://doi.org/10.1016/j.softx.2026.103006) and the datasets listed under [Data sources](../data-sources/).
