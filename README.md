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
- **CloudTAK v14.10.0.** This is the version the plugin was built and checked against. It uses parts of CloudTAK that can change, so other versions may not build.
- **HTTPS on both, under the same registered domain**, for example `map.example.com` and `meshrelay.example.com`. MeshRelay's sign-in cookie is not sent to a page on another domain.
- **Chrome or Edge on a computer.** Tested in Chrome. Safari, Firefox and phone-size screens have not been tested.
- **A MeshRelay account that may use the console:** dispatcher, agency admin or super admin.

## Install

The examples use `https://map.example.com` for CloudTAK and `https://meshrelay.example.com` for MeshRelay. Use your own addresses.

### 1. Allow CloudTAK on the MeshRelay server

In MeshRelay's `config.json`:

```json
"console_origins": ["https://map.example.com"]
```

or in its environment, which is used instead of the file when it is set:

```
MESHRELAY_CONSOLE_ORIGINS=https://map.example.com
```

Give the exact address: `https`, no path, no `/` at the end, no wildcard. Restart MeshRelay.

> **List only an address you control.** CloudTAK, and every plugin installed in it, can then act as the MeshRelay dispatcher who is signed in to that browser, including talking on the radio.

A reverse proxy in front of MeshRelay must pass WebSockets on `/ws/dispatch` and `/api/dispatch/bodycam/stream`, and must leave the `Origin` header as it is.

### 2. Copy the plugin into CloudTAK

From the folder that holds your CloudTAK source:

```sh
git clone https://github.com/RyanR3/MeshRelayCloudTAK.git
cp -R MeshRelayCloudTAK/meshrelay CloudTAK/app/plugins/meshrelay
```

You should now have `CloudTAK/app/plugins/meshrelay/index.ts`.

CloudTAK's `WEB_PLUGINS` build setting does not work with this repository, because it expects the plugin at the top level and here it is in the `meshrelay` folder. Copy it as shown.

### 3. Let Docker see the plugin

CloudTAK's `.dockerignore` leaves plugin folders out of the build. Add this line **after** `app/plugins/*`:

```
!app/plugins/meshrelay
```

If your copy has a `Dockerfile.dockerignore`, Docker uses that file instead, so add the line there.

### 4. Allow the connection to MeshRelay

CloudTAK's security policy blocks WebSockets to other hosts. In `docker-compose.yml`, add this to the `environment` list of the `api` service:

```yaml
            - NGINX_CSP_CONNECT_SRC=wss://meshrelay.example.com
```

If you already set `NGINX_CSP_CONNECT_SRC`, add the address to your existing value. Setting it only in `.env` is not enough, because the service gets only the variables on this list.

### 5. Rebuild CloudTAK

```sh
cd CloudTAK
docker compose build api
docker compose up -d api
```

Reload CloudTAK in the browser. **MeshRelay** appears in the main menu.

To update, replace `app/plugins/meshrelay` with the new version and repeat this step. To remove the plugin, delete that folder and rebuild.

## Using it

1. Open **MeshRelay** in CloudTAK's menu and check the server address. The plugin suggests `meshrelay` on your own domain.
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

- The plugin never transmits by itself. It needs a press, and stops when you let go, close the talk window or lose the connection.
- The light and timer in the talk window show when you are on the air. The MeshRelay button at the left of the map gets a red ring.
- Emergencies are only acknowledged by a click.
- Browsers can sleep, lose the network or block sound. Do not make this your only way to receive an emergency.
- Try it on a test channel before you use it on a live one. Channels marked LMR go out over a real radio.

## Troubleshooting

Open **Diagnostics** at the bottom of the MeshRelay panel and press **Run test** while you are off duty. It checks sign-in, the connection, microphone and sound.

| What you see | What to do |
|---|---|
| The browser console says that connecting to `wss://...` violates the Content Security Policy | Do step 4, then recreate the `api` container. Check that the address is exactly your MeshRelay host. |
| "Failed to fetch" for the identity check | You are not signed in to MeshRelay, or CloudTAK's address is not in `console_origins`. The browser can't tell which. Sign in first, then check the list and the MeshRelay log. |
| Signing in works, but the plugin still says you are signed out | The two addresses are probably not under the same registered domain, or the browser blocks the cookie. |
| "Recordings are not available on this server." | Update MeshRelay Server to v4.26.0 or later. |
| "This MeshRelay server is too old for body cam in CloudTAK" | Update MeshRelay Server to v4.26.0 or later. |
| MeshRelay is not in the menu after the build | The folder was left out of the image. Check step 3 and that `app/plugins/meshrelay/index.ts` exists. |
| The build fails on files that start with `._` | macOS made them while copying. Run `find app/plugins/meshrelay -name '._*' -delete`. |
| The old version still shows after an update | Close every CloudTAK tab and open it again. |

## Licence

Copyright (C) 2026 Ryan Fridlich

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License, version 3, as published by the Free Software Foundation. It comes with no warranty. See [LICENSE](LICENSE).

It is a plugin for [CloudTAK](https://github.com/dfpc-coe/CloudTAK) (AGPL-3.0, a separate project) and needs [MeshRelay Server](https://github.com/RyanR3/MeshRelayServer) (AGPL-3.0). This project is not affiliated with or endorsed by the CloudTAK project.
