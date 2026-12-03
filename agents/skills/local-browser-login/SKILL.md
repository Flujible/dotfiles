---
name: local-browser-login
description: Log the Cursor browser into the local iot-management app, bypassing the Google sign-in popup, and navigate it. Use when validating a ticket or checking UI in the browser on localhost and the app shows its login page.
---

# Local browser login

Follow `~/Develop/iot-management/.scratch/agent-login/README.md`. It holds the requirements, the three steps (generate the session, open the app, run the snippet with `browser_cdp`) and troubleshooting.

Done when a snapshot of the app shows the logged-in navigation bar on the requested path.

## Navigating

Loading a deep link redirects to `/`. Navigate inside the loaded app instead, with `Runtime.evaluate`:

```js
history.pushState({}, "", "<path>"); dispatchEvent(new PopStateEvent("popstate"));
```

| Page | Path |
| --- | --- |
| Site summary tab | `/sites/site-summary/<siteId>?selectedSiteTab=<tab>`, e.g. `camera-image-report`, `devices`, `device-health`, `gateways`, `setup`, `activity` |
| Camera image report | `/sites/camera-image-report` |
| Device details | `/devices/device-details?barcode=<barcode>` |

- The standalone camera image report lists only Camera and IPM devices with a valid setup. A device flagged invalid (e.g. "Assign to correct detector") shows only on its site's Camera images tab.
- The upstream camera images API rejects more than 30 barcodes in one request (ACD-24673), so select at most 30 cameras.
- Read page state with `Runtime.evaluate` DOM queries (`document.querySelectorAll`, text content) rather than repeated `browser_snapshot` calls; each snapshot of a long list costs thousands of tokens. Keep long evaluations short: split them rather than running one long script.
