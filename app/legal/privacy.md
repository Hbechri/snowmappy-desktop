# Privacy policy

SnowMapPy is a program for Windows that makes daily snow cover maps from MODIS satellite data. This policy says what it does with information about you. In short: SnowMapPy has no server of its own, and its authors receive nothing. It talks to Google for the satellite data, to OpenFreeMap for the background map and to GitHub for new versions, as described below.

Last updated: {updated}. Responsible: {publisher}. Contact: {contact}.

## What stays on your computer

- Your Google sign-in. The refresh token is kept in Windows Credential Manager, which Windows encrypts for your Windows account, until you sign out. Access tokens are kept in memory for at most an hour. Neither is written to a file, a log or a result.
- The email address of your Google account, kept with the sign-in until you sign out, and shown on the Earth Engine account page.
- The id of your Google Cloud project, kept with the sign-in until you sign out. It is never written into results, logs or run folders.
- If you sign in with a sign-in file of your own, what SnowMapPy needs from it, kept in Windows Credential Manager until you stop using it.
- Your runs: the settings you choose and the results, in the folders you choose, with run records in `%LOCALAPPDATA%\SnowMapPy\jobs`. A run record holds the dates and a copy of the region's files.
- Your preferences, such as the theme, your snow fraction equations, the folder for new results and the folders given to an assistant, in the app's own storage.

## Google user data

When you sign in, SnowMapPy asks Google for your basic identity (`openid`), your email address (`email`) and read-only access to Earth Engine (`earthengine.readonly`).

- It uses them for two things only: to show which account is signed in, and to read MODIS snow cover and SRTM elevation from Earth Engine for the regions and dates you choose, under your own Cloud project. For this, the outline of your region (every shape in its file) and the dates are sent to Earth Engine with each run. The authors never receive them.
- A run you keep up to date makes SnowMapPy start with Windows and wait by the clock. Every 6 hours, every 30 minutes while a check cannot get through, and when you sign in or press Check now, it asks Earth Engine for its newest MODIS day, then reads the new days of that run's region, with the same sign-in. Turn the run's updates off or delete it, and once no run is kept up to date SnowMapPy no longer starts with Windows.
- Access to Earth Engine is read-only: SnowMapPy cannot change or delete anything in your Google account.
- The data goes directly between your computer and Google, over encrypted connections (HTTPS). It is not sent to the authors or to anyone else, it is not sold, and it is not used for advertising or to train AI models.
- SnowMapPy's use and transfer to any other app of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.
- Google handles your sign-in and your Earth Engine requests under the [Google Privacy Policy](https://policies.google.com/privacy) and the terms of your Cloud project.

## The background map

The maps are drawn over a background map from OpenFreeMap, made from OpenStreetMap data. To show it, your computer downloads map tiles of the area on screen from `tiles.openfreemap.org`, which therefore sees your IP address and the tiles requested, as any website would. No account or identifier of yours is sent. See the [OpenFreeMap privacy policy](https://openfreemap.org/privacy/).

## New versions

When it starts and once a day, SnowMapPy asks GitHub, where its versions are published, whether there is a newer one. It downloads and installs one only when you say so. GitHub therefore sees your IP address, as any website would. No account or identifier of yours is sent. See the [GitHub privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## AI assistants

If you connect an AI assistant, its SnowMapPy server runs on your computer and can only read and write in the folders you allow. What the assistant then sends to its own provider is covered by that provider's terms, not by this policy.

## What SnowMapPy does not do

SnowMapPy itself has no analytics, telemetry, crash reports, advertising, cookies or tracking, and no account with the authors. Its window is drawn by WebView2, the browser component of Windows, which may send diagnostic data and crash reports to Microsoft. How much is set in Windows: Settings, Privacy & security, Diagnostics & feedback.

## Removing your data

- Sign out on the Earth Engine account page: the sign-in, the email address and the project id are removed from Credential Manager, and Google is asked to forget the sign-in, which ends it on your other computers too.
- You can also revoke SnowMapPy's access at any time in your [Google Account permissions](https://myaccount.google.com/permissions).
- Uninstalling removes the program. If you tick "Delete the application data" as you uninstall, the run records, your preferences and the sign-in kept on this computer go too. Your results always stay in the folders you chose.

## Children

SnowMapPy is a research tool. It is not directed at children.

## Changes

A new version of this policy is published with a new date on the SnowMapPy website and in the app. If SnowMapPy ever uses Google user data in a new way, it asks for your consent again first.
