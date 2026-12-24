<p align="center"><img src="app/src/brand/mark.png" width="84" alt=""></p>
<h1 align="center">SnowMapPy</h1>
<p align="center">Daily snow cover maps from MODIS, with the cloud gaps filled.<br>A free desktop app for Windows. Nothing to code.</p>
<p align="center">
  <a href="https://github.com/Hbechri/snowmappy-desktop/releases/latest"><b>Download for Windows</b></a>
  &nbsp;·&nbsp; <a href="https://hbechri.github.io/snowmappy-desktop/guide/">User guide</a>
  &nbsp;·&nbsp; <a href="https://hbechri.github.io/snowmappy-desktop/">Website</a>
</p>
<p align="center"><img src="website/src/app/home.webp" width="840" alt="The home screen of SnowMapPy: the latest run with all its days saved, the results ready, and the list of runs"></p>

MODIS has mapped the world's snow every day since 2000, but it cannot see through cloud, and the days
that matter most to a hydrologist are often the cloudy ones. SnowMapPy takes a region and two dates,
downloads the daily snow cover from Google Earth Engine, fills what the clouds hid with a published
method, and gives you a gap-filled map for every day.

- **A map for every day.** Step through the season, play it, or map the share of days each place was under snow.
- **The region in numbers.** Snow-covered area day by day, year against year, and any pixel as a series.
- **Files for your tools.** GeoTIFF for a GIS, NetCDF for a model, CSV for a spreadsheet, and a Zarr store
  that opens in Python as it is.
- **How much was filled.** For every day, how many pixels neither satellite saw clearly, and how many each
  step filled.
- **Kept up to date.** Turn it on in a new run, and new days are added as Earth Engine gets them. The Terra
  satellite stopped on 1 December 2026: later days come from Aqua alone, with more gaps to fill.
- **Values you can cite.** The same numbers, bit for bit, as the published package
  ([SoftwareX, 2026](https://doi.org/10.1016/j.softx.2026.103006)).
- **Made for mountains.** Below 1,000 m every pixel is written as 0, snow-free, whatever the satellites saw: a 0
  there does not mean that no snow was seen. The elevation it needs covers the land from 56° S to 60° N.

## Install

You need Windows 10 or 11 (64-bit). No administrator rights.

1. Download `SnowMapPy-setup.exe` from the [latest version](https://github.com/Hbechri/snowmappy-desktop/releases/latest).
2. Your browser may hold back a file few people have downloaded yet. In Edge: Downloads, the menu
   beside the file, Keep, Show more, Keep anyway. Other browsers have the same choice beside the file.
3. Windows may say it protected your PC, because the file has no paid signature: More info, then Run anyway.

To check that the file is the one built here, compare its SHA-256 with the one the release page shows
(`Get-FileHash SnowMapPy-setup.exe`), or ask GitHub:
`gh attestation verify SnowMapPy-setup.exe --repo Hbechri/snowmappy-desktop`.

## First run

SnowMapPy downloads with your own Google account and Cloud project, free for research, teaching and
other non-commercial use. The app's Earth Engine account page leads you through it once, and the
[user guide](https://hbechri.github.io/snowmappy-desktop/guide/) shows every step.

**Google has not reviewed the app yet.** Until then an account the authors have not invited signs in with a
sign-in file of its own, which takes a few minutes, is free and is explained in the app and in the guide.

## With an AI assistant

SnowMapPy includes a server for the Model Context Protocol. Connect Claude, ChatGPT, Gemini or another
assistant from the app, then ask in plain words: it starts the runs, follows them and reads the results,
inside the folders you allow and nowhere else.

## In Python

From version 1.0, the engine is also the Python package [SnowMapPy](https://github.com/haytamelyo/SnowMapPy):
same method, same values, a command line and a server of its own. `pip install "SnowMapPy>=1.0"`

## Take part

Questions, ideas and problems are welcome in the [issues](https://github.com/Hbechri/snowmappy-desktop/issues).
[CONTRIBUTING.md](CONTRIBUTING.md) says how to build the app and how a version is made;
[SECURITY.md](SECURITY.md) how to report a security problem privately.

## Cite

If you use SnowMapPy in your work, please cite:

> Elyoussfi, H., Bechri, H., Bousbaa, M., Belaqziz, S., Sproles, E. A., Acharki, S., Chehbouni, A., &
> Boudhar, A. (2026). SnowMapPy: An automated GEE Python tool for snow cover mapping and monitoring in the
> Moroccan Atlas Mountains. *SoftwareX*, 35, 103006. https://doi.org/10.1016/j.softx.2026.103006

and the datasets, listed on the [Data sources](https://hbechri.github.io/snowmappy-desktop/data-sources/) page.

## Licence

[MIT](LICENSE). The font is Reddit Sans, under the [SIL Open Font License](app/src/brand/RedditSans-OFL.txt).
The two "Sign in with Google" images are Google's own, used under its branding guidelines, and are not
covered by this licence. Everything else inside the app is listed in the `THIRD-PARTY-NOTICES.txt` installed
beside it. SnowMapPy is not affiliated with Google or NASA.
