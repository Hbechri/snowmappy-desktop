# For IT administrators

A colleague wants to use SnowMapPy with an account of your organisation. This page says what the program is, what it asks Google for, and how to allow it.

## What it is

SnowMapPy is a free desktop program for snow research. It downloads public NASA satellite data from Google Earth Engine and computes snow cover maps on the person's own computer. Its [source code]({source}) is public, under the MIT licence.

- It is installed for one person, in `%LOCALAPPDATA%\SnowMapPy`, without administrator rights.
- It has no server and no account of its own. Nothing is sent to its authors.
- The sign-in is kept in the person's Windows Credential Manager.

## What it asks Google for

- `openid` and `email`: the address of the signed-in account, shown in the program so that people see which one they use.
- `https://www.googleapis.com/auth/earthengine.readonly`: reading data from Earth Engine. It cannot write or delete anything there, and gives no access to Gmail, Drive, Calendar or other Google Cloud services.

Requests to Earth Engine go through a Cloud project of the person's own. The details are in the [privacy policy](../privacy/).

## How to allow it

In the Google Admin console, open Security, Access and data control, API controls, then Manage App Access. Add the app by its client ID and choose its access. Google explains each step in [Control which apps access Google Workspace data](https://support.google.com/a/answer/7281227).

- Client ID of SnowMapPy: {client_id}.
- Until Google has reviewed SnowMapPy, a person may sign in with a client of their own instead. Its ID is then the one in their file, and stands in the address bar of Google's sign-in page.

## What it connects to

- `accounts.google.com` and `oauth2.googleapis.com`: the sign-in.
- `earthengine-highvolume.googleapis.com`: the satellite data.
- `tiles.openfreemap.org`: the background map behind the results.
- `github.com` and `release-assets.githubusercontent.com`: new versions of the program, which install only when the person agrees and only when signed by the project.
- `go.microsoft.com` and Microsoft's download servers: only while installing, and only on a computer without WebView2, the part of Windows that draws the window. WebView2 may also send diagnostic data to Microsoft, as set in Windows.

SnowMapPy uses the proxy server set in Windows and trusts the certificates your organisation has added there. It does not read a proxy setup script (PAC): on such a network, set the variable `HTTPS_PROXY` to `http://host:port` for this person.

Questions are welcome on [the project's page]({issues}).
