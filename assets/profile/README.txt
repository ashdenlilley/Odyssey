ODYSSEY   /   USER PROFILE

Run Odyssey once, then use Open profile.cmd to open your profile in Explorer.
You can also press Win+R and open %LOCALAPPDATA%\Odyssey.

Odyssey keeps the active profile outside versioned installations. Leave the
profile in place when unpacking an update. The User folder in the ZIP contains
this guide and the folder shortcut only.

settings.json     Telemetry port, save choice, screens, theme, heading and audio
controls.json     Saved shortcuts and focus protection
display.json      Display pin and mouse option
telemetry.dpapi   Optional encrypted passphrase for your Windows user and port

To move PCs, close Odyssey and copy the JSON preferences only. Select the
display again if needed and re-enter the telemetry passphrase. Never share
your passphrase, telemetry.dpapi or the WebView2 user data folder.
