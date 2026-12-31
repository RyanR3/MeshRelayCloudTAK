# MeshRelay for CloudTAK

A plugin that puts the [MeshRelay](https://github.com/RyanR3/MeshRelayServer) dispatch console inside CloudTAK. Dispatchers listen and talk on MeshRelay channels, see MeshRelay units on the map, and handle emergencies, body cams, recordings and messages without leaving the map. It follows MeshRelay's own Command page as closely as CloudTAK allows.

It is a plugin for CloudTAK, a separate project, and it does nothing without a MeshRelay Server.

![Channel list and talk window in CloudTAK](screenshots/channels.png)

All names, units, positions and messages in the screenshots are made up. The map is drawn for the demo.

## What it does

- **Channels:** every channel you may use, grouped by agency. Click one to talk on it, or monitor others.
- **Push to talk:** hold the button or the Space bar. Talk to a channel, a whole agency (All Call) or one unit.
- **Units on the map:** MeshRelay units with their name, status, battery and last position. They are drawn in your browser only; nothing is sent to the TAK server.
- **Contacts:** MeshRelay units listed below your TAK contacts.
- **Emergencies:** an alert over CloudTAK with sound, Locate unit and Acknowledge.
- **Body cam:** live video from a unit, in a window you can move and resize.
- **Radio log:** who talked, when and for how long, with replay, transcripts and CSV export.
- **Recordings:** search the server's recordings by day, channel, unit or words, then play or download them.
- **Messages:** text to and from channels, agencies, units and TAK users.

| | |
|---|---|
| ![Units on the map with a unit's details](screenshots/map-units.png) | ![Emergency alert](screenshots/emergency.png) |
| ![Body cam window](screenshots/body-cam.png) | ![Recordings with transcripts](screenshots/recordings.png) |

More: [transmitting](screenshots/transmit.png), [contacts](screenshots/contacts.png), [radio log](screenshots/radio-log.png), [messages](screenshots/messages.png).

## Requirements

- **MeshRelay Server v4.26.0 or later.**
- **CloudTAK v14.10.0 or later.** Tested with v14.10.0, v14.21.12 and v14.24.0.
- **HTTPS on both, under the same registered domain**, for example `map.example.com` and `meshrelay.example.com`. MeshRelay's sign-in cookie is not sent to a page on another domain.
- **Chrome or Edge on a computer.** Tested in Chrome. Not supported in CloudTAK's iOS, Android and desktop apps.
- **A MeshRelay account that may use the console:** dispatcher, agency admin or super admin.

Minimum CloudTAK: v14.10.0

The examples below use `https://map.example.com` for CloudTAK and `https://meshrelay.example.com` for MeshRelay. Use your own addresses.

## Install

1. **Download** `meshrelay-<version>.tar.gz` from the [latest release](https://github.com/RyanR3/MeshRelayCloudTAK/releases/latest). Do not unpack it.
2. **Upload it** as a CloudTAK administrator, under **Admin → Plugins**.
3. **Make the [two settings](#the-two-settings)** on the servers, once.
4. **Load it.** Each user opens **Settings → Plugins** in CloudTAK, clicks **meshrelay** and confirms with **Load**, once per device.

**MeshRelay** then appears in the main menu. CloudTAK is not rebuilt. After you reload the page, open MeshRelay from the menu again.

### TAK Portal Marketplace

If your TAK Portal lists MeshRelay in its CloudTAK Plugin Marketplace, install it there instead of steps 1 and 2. Steps 3 and 4 stay the same.

## The two settings

They are different for every site, so no installer can bring them along. If something is missing, **Diagnostics** at the bottom of the MeshRelay panel shows the exact lines with your addresses, ready to copy.

### 1. Allow CloudTAK on the MeshRelay server

In MeshRelay's `config.json`:

```json
"console_origins": ["https://map.example.com"]
```

or in its environment, which is used instead of the file when it is set:

```
MESHRELAY_CONSOLE_ORIGINS=https://map.example.com
```

Give the exact address: `https`, no path, no `/` at the end, no wildcard. Then restart MeshRelay. That stops radio traffic for a few seconds.

> **List only an address you control.** CloudTAK, and every plugin installed in it, can then act as the MeshRelay dispatcher who is signed in to that browser, including talking on the radio.

A reverse proxy in front of MeshRelay must pass WebSockets on `/ws/dispatch` and `/api/dispatch/bodycam/stream`, and must leave the `Origin` header as it is.

### 2. Allow the connection in CloudTAK

CloudTAK's security policy blocks WebSockets to other hosts. In the CloudTAK folder, create `docker-compose.override.yml`, or add to it if you have one:

```yaml
services:
  api:
    environment:
      NGINX_CSP_CONNECT_SRC: "wss://meshrelay.example.com"
```

Then recreate the container. It does not have to be built again:

```sh
docker compose up -d api
docker compose exec api printenv NGINX_CSP_CONNECT_SRC
```

The second command must show the address.

- If you already set `NGINX_CSP_CONNECT_SRC`, add the address to your existing value, separated by a comma: `"https://tiles.example.com,wss://meshrelay.example.com"`. Only the last file that sets it counts; two files do not add up.
- Docker Compose loads `docker-compose.override.yml` by itself, unless `COMPOSE_FILE` is set in `.env`. Then use a file it lists.
- On [infra-TAK](https://github.com/takwerx/infra-TAK), use `docker-compose.custom.yml`. infra-TAK writes `docker-compose.override.yml` itself.
- TAK Portal writes `docker-compose.marketplace.yml` itself, and it is loaded last. If MeshRelay stops connecting after you install another plugin there, run the check above.
- Setting the variable only in `.env` is not enough, because the `api` service gets only the variables that its compose files name.

### Or let the script do it

On the machine that runs CloudTAK in Docker:

```sh
git clone --depth 1 https://github.com/RyanR3/MeshRelayCloudTAK.git
sudo bash MeshRelayCloudTAK/setup.sh
```

It finds CloudTAK, asks for the two addresses, shows what it will do and asks before it changes anything. It makes setting 2. If MeshRelay runs on the same machine as a service, it offers to make setting 1 too, as a separate question. Otherwise it shows the line to add. It keeps a copy of every file it changes in `/var/backups/meshrelay-cloudtak`.

| Option | |
|---|---|
| `--dry-run` | Only show what would be done |
| `--yes` | Do not ask. Does not change MeshRelay |
| `--allow-console` | Answer yes to the MeshRelay question |
| `--cloudtak-dir DIR` | CloudTAK's folder, if the script does not find it |
| `--cloudtak-url URL`, `--meshrelay-url URL` | The two addresses |
| `--uninstall` | Take the settings away again, and a built-in copy of the plugin |
| `--remove-built-in` | Remove a built-in copy only. See below |
| `--built-in` | Build the plugin into CloudTAK. See below |

### The address for everyone

The plugin suggests `meshrelay` on your own domain. If yours is different, a CloudTAK administrator can type it in the MeshRelay panel and press **Use this address for everyone**. Users who typed another address themselves keep it. Only the address is stored.

## Update

Upload the new file under **Admin → Plugins**, or update it in the Marketplace. The settings stay. Newer CloudTAK versions then show **Restart to update** under **Settings → Plugins**. In older ones, each user clicks the plugin there twice: once for **Unload**, once for **Load**. The plugin goes off duty meanwhile.

### Coming from v1.0

v1.0 was built into CloudTAK. Upload the new version as above, then remove the built-in copy, so that there is only one:

```sh
sudo bash MeshRelayCloudTAK/setup.sh --remove-built-in
```

This builds CloudTAK again without it and keeps the settings.

### Building it into CloudTAK

You can still build the plugin into CloudTAK. Every user then has it without loading it, but CloudTAK must be built again for each update of either one, and there is no address for everyone. `sudo bash setup.sh --built-in` does it. By hand: copy the `meshrelay` folder to `app/plugins/meshrelay`, add `!app/plugins/meshrelay` at the end of a copy of `.dockerignore` named `Dockerfile.dockerignore`, and build the `api` service.

## Using it

1. Open **MeshRelay** in CloudTAK's menu and check the server address.
2. Press **Go on duty** and allow the microphone.
3. If you are not signed in to MeshRelay yet, press **Sign in to MeshRelay** for single sign-on, or **With a password** for a MeshRelay account. A small window opens. The plugin checks every two seconds and closes the window when you are signed in. Press **Go on duty** again if it does not start by itself.
4. Click a channel, then hold **Hold to talk** or the Space bar.

Pop-ups must be allowed for the CloudTAK address. The plugin uses the MeshRelay session in your browser and never stores a password.

## How it differs from the Command page

- **Your place is separate.** You can have one console on the Command page and one in CloudTAK, each on its own channel. If you press to talk on both, the newest press wins. A second CloudTAK tab takes over from the first.
- **Talking stops a replay**, so a recording is not picked up by your microphone.
- **You can talk for 60 seconds at a time on every channel.** This limits the damage of a stuck button.
- **Messages count as read only when you can see them.**
- **Body cam video always comes through MeshRelay.** Direct WebRTC playback is only on the Command page.
- **You can't set a unit's status here.** Use the Command page.
- **Channels shared between agencies are not in the channel list.** Their recordings are in Recordings.
- **Recordings shows the newest 500 matches.** Narrow the search to see older ones.
- **Windows can be moved and resized**, and each browser remembers them.

## Safety

- The plugin never transmits by itself. It needs a press, and stops when you let go, close the talk window, switch to another window or tab, lose the network or the connection, when the computer sleeps, and when the plugin is unloaded.
- The light and timer in the talk window show when you are on the air. The MeshRelay button at the left of the map gets a red ring.
- Emergencies are only acknowledged by a click.
- Browsers can sleep, lose the network or block sound. Do not make this your only way to receive an emergency.
- Try it on a test channel before you use it on a live one. Channels marked LMR go out over a real radio.

## Troubleshooting

Open **Diagnostics** at the bottom of the MeshRelay panel and press **Run test** while you are off duty. It checks sign-in, the connection, microphone and sound.

| What you see | What to do |
|---|---|
| Diagnostics shows a setting to make | Copy the line to the server it names, then restart or recreate what it says. |
| "Failed to fetch" for the identity check | You are not signed in to MeshRelay, or CloudTAK's address is not in `console_origins`. The browser can't tell which. Sign in first, then check the list and the MeshRelay log. |
| Signing in works, but the plugin still says you are signed out | The two addresses are probably not under the same registered domain, or the browser blocks the cookie. |
| "This MeshRelay server is too old", or recordings or body cam are not available | Update MeshRelay Server to v4.26.0 or later. |
| **MeshRelay** is not in the menu | Load it under **Settings → Plugins**. Each device needs that once. |
| "MeshRelay is not running" | The plugin was unloaded or CloudTAK is still starting. Load it under **Settings → Plugins**. |
| `setup.sh` stops and says that a file cannot be changed safely | Nothing was changed. Add the value it shows to that file yourself, then run the script again. |

## Not tested

- Firefox, Safari and phones. On a phone-size screen the pages open, but the plugin was made for a computer.
- Screen readers. All controls are ordinary buttons and fields, but nobody has tried it.
- Several plugins that change CloudTAK's Contacts page at the same time.

## Building the file

`meshrelay-<version>.tar.gz` holds `manifest.json` and one `index.js`. To build it yourself you need Node.js 24 or later and the CloudTAK source of the oldest supported version:

```sh
git clone --depth 1 --branch v14.10.0 https://github.com/dfpc-coe/CloudTAK.git
(cd CloudTAK/app && npm ci)
CLOUDTAK_DIR=$PWD/CloudTAK node MeshRelayCloudTAK/scripts/bundle.mjs
```

The file is then in `MeshRelayCloudTAK/dist`.

## Licence

Copyright (C) 2026 Ryan Fridlich

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License, version 3, as published by the Free Software Foundation. It comes with no warranty. See [LICENSE](LICENSE).

It is a plugin for [CloudTAK](https://github.com/dfpc-coe/CloudTAK) (AGPL-3.0, a separate project) and needs [MeshRelay Server](https://github.com/RyanR3/MeshRelayServer) (AGPL-3.0). This project is not affiliated with or endorsed by the CloudTAK project.
