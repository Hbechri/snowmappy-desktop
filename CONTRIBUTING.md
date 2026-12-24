# Building and changing SnowMapPy

Problems and ideas go to the [issues](https://github.com/Hbechri/snowmappy-desktop/issues); say there what
you would like to change before a large pull request.

## What is where

- `app/src/`: the screens (React and TypeScript).
- `app/src-tauri/`: the program around them (Rust, [Tauri 2](https://v2.tauri.app)): the window, the icon by
  the clock, notifications, updates, and the worker process of each run.
- `app/mcp/`: the server for AI assistants, installed beside the app.
- `app/setup/`: the setup window, which carries the Windows installer.
- `app/legal/`: the privacy policy, the terms and the data sources, written once for the app, the setup
  window and the website.
- `website/`: the website and the user guide (`node website/build.mjs`).
- `checks/`: programs that drive the real app, the real setup window and the real setup file.

What computes the snow maps is not here. The app uses the engine of the Python package
[SnowMapPy](https://github.com/haytamelyo/SnowMapPy) at the version named in `Cargo.toml`, whose tests hold
every value to the published reference, bit for bit. A change to a value belongs there.

## What you need

Windows 10 or 11 (x64), [Rust](https://rustup.rs) with the Visual Studio C++ build tools,
[Node](https://nodejs.org) 22 or newer, and [Python](https://www.python.org) 3.11 or newer as `python`.

```powershell
cd app
npm ci
```

## Look at the screens

```powershell
npm run dev
```

Then open <http://localhost:1420>: every screen, on made-up runs, in a browser. `/?first` shows the app before its
first run, `/setup.html` the setup window. `npm run tauri dev` opens the real program instead.

## The look

The people who use SnowMapPy know their region and their GIS, not Python. The screens follow a few rules:

- White panels on a pale ground, and one indigo panel per screen for what is moving or what comes next.
- Indigo is action, teal is saved and done, cream is paused, rose is an error. No colour is decoration.
- Plain words. What happened comes first, then what to do; definitions stay behind the small "i" buttons.
- Colours, corners and springs are the custom properties at the top of `app/src/styles.css`, for the light and
  the dark theme. Text keeps a contrast of 4.5:1 or more in both.
- Every control works from the keyboard, every chart has its table, and motion follows the system's setting.
- Nothing is loaded from the network but the background map.

## Build the setup program

Downloads need a Google sign-in client. The published app has the project's own, which is not in this
repository; for your build, make one:

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), in a project of yours where the
   Earth Engine API is enabled, create a client of type Desktop app.
2. Give its two values to the build:

```powershell
$env:SNOWMAPPY_OAUTH_CLIENT_ID = "..."
$env:SNOWMAPPY_OAUTH_CLIENT_SECRET = "..."
npm run installer
```

The setup program is `target/app/bundle/SnowMapPy_<version>_setup.exe`. With `none` for both values the app
is built all the same, and works with a sign-in file chosen on its account page.

Never commit these values. Before you push, this must print nothing:
`git grep -nE "GOCSP[X]|[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com"`

## Check a change

```powershell
npx tsc --noEmit                                  # in app/: the types
python checks/installer_check.py                  # what is inside the setup file
node checks/setup_check.mjs                       # the setup window, installing nothing
node checks/app_check.mjs --app target/app/snowmappy-app.exe --long synth256_480
```

The last one drives the app's own window through a run, its result, its files and its updates, apart from
the SnowMapPy you may have installed. It reads made-up inputs from `checks/fixtures/`, which the engine's
`bench/make_fixtures.py` writes; `.github/workflows/ci.yml` shows how. GitHub runs all of this on every
pull request.

## Make a version

For the owner of the repository.

**Once.** Installed copies accept only updates signed with the key whose public half is in
`app/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).

1. Make the key, with a password, and keep the file and the password in a safe place, twice. If they are lost, the
   copies people have can never update themselves again.

   ```powershell
   cd app; npx tauri signer generate -w "$HOME\.tauri\snowmappy.key"
   ```

2. Put the content of `snowmappy.key.pub` in `tauri.conf.json`.
3. On GitHub, in Settings, Environments, make the environment `release` and give it four secrets:
   `SNOWMAPPY_OAUTH_CLIENT_ID` and `SNOWMAPPY_OAUTH_CLIENT_SECRET` (the app's Google client),
   `TAURI_SIGNING_PRIVATE_KEY` (the content of `snowmappy.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

**Each time.**

1. Set the version in `app/package.json` (`npm version 0.9.1 --no-git-tag-version`) and in the root `Cargo.toml`.
2. Write what changed in [CHANGELOG.md](CHANGELOG.md), under `## [0.9.1] - 2027-01-15`, for the people who use the app:
   it is what the app shows them.
3. Commit, then tag and push: `git tag v0.9.1; git push origin main v0.9.1`.
4. GitHub builds a draft release. Download its `SnowMapPy-setup.exe`, install it and make a small run. Then try
   the update file over the version before: `.\SnowMapPy-0.9.1-update.exe /P /UPDATE /R`.
5. Publish the draft. Installed copies find it within a day.
