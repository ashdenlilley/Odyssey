ODYSSEY 0.7.1   /   USER PROFILE

Run Odyssey once, then use Open profile.cmd. You can also press Win+R
and open %LOCALAPPDATA%\Odyssey.

Setup installs the app in %LOCALAPPDATA%\Programs\Odyssey. Installed
and portable builds use the same per-user profile and model library.

settings.json     Telemetry, appearance, audio, MFDs and per-ship pip estimates
controls.json     Keyboard shortcuts including the 13 power bindings
display.json      Pinned display and optional Edge Direct USB bus ID
telemetry.dpapi   Optional encrypted passphrase for this account and port
SCmodels          Ship models and optional pilot.glb
Industry          Local UEX snapshots and optional mining or crafting references

Open Start > Odyssey > Ship models to add GLBs. Restart after changes.
To move PCs, close Odyssey. Transfer settings.json, controls.json and
your own model files. Pin the new display and enter the telemetry
passphrase again. Never share your passphrase, telemetry.dpapi or WebView2.

Before removing Odyssey, return Touch input to Windows and close the app.
If you shared the Edge, open Set up Edge Direct (Beta) in the Odyssey Start
menu folder and choose U to undo sharing. See docs/edge-direct.md.
Uninstalling Odyssey leaves this profile, the library and usbipd-win intact.
