# Changelog

## v1.0.1

- The talk window no longer opens under CloudTAK's callsign box in the lower left corner. The same goes for the radio log and body cam windows, for windows saved by v1.0.0, and after the browser window changes size. You can still drag a window over the box.
- Radio log and Recordings: the Replay, Play and Download buttons are always whole, down to the smallest window. Long names are shortened instead.
- The buttons in a window's title bar stay on one line in a small window.
- `setup.sh` installs, updates and removes the plugin on the machine that runs CloudTAK.
- README: installation without changing CloudTAK's own files, and notes for TAK Portal.
- `package.json` with the version and the oldest supported CloudTAK.

## v1.0.0

First public release. Built and checked against CloudTAK v14.10.0. Needs MeshRelay Server v4.26.0 or later.

- Channels by agency, push to talk, all call, and talking to one unit
- MeshRelay units on the CloudTAK map and in Contacts
- Emergency alerts with Locate and Acknowledge
- Body cam viewer
- Radio log with replay and CSV export
- Server recordings with search, transcripts, playback and download
- Messages to channels, agencies, units and TAK users
- Windows that scale their contents and remember their size and place
