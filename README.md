# Fable

A writing studio for novels, poetry, songs and screenplays. It runs in the browser, works offline, and keeps everything on the writer's own device. There's no account and no server.

- **Write:** a calm editor for prose and verse, a screenplay editor that lays out pages as you type, and a two-column editor for AV scripts.
- **Plan:** corkboard, outliner, plot grid, timeline and a web of characters and places.
- **Revise:** snapshots, alternate takes, side-by-side compare, comments, revision passes and a copy for beta readers.
- **Import:** Word, Markdown and plain text, split into chapters and scenes as you choose; for scripts, Fountain and Final Draft.
- **Export:** Word, ePub, HTML, Markdown, plain text and PDF; for scripts, also Final Draft, Fountain and CSV.

It's designed for desktop first. Phones and tablets work too, with fewer things on screen.

## Run it

There's nothing to build or install. From this folder:

```
python3 -m http.server 8000 -d fable
```

Then open http://localhost:8000. Opening `index.html` straight from disk won't work, because browsers block modules there.

## What's here

| | |
|---|---|
| `fable/` | The app. This is the only folder to put online |
| `desktop/` | The Linux desktop app, which puts a window around `fable/` |
| `tools/` | Tests, and scripts for keeping the code tidy |
| `docs/ARCHITECTURE.md` | How the code fits together, and where to make common changes |

## Put it online

GitHub puts `fable/` online at https://trapperflamingo.github.io/fable/ each time a push to `main` passes every test.

To host it somewhere else:

Copy `fable/` to any static host that uses HTTPS. Offline use and installing need HTTPS.

**Choose the web address first.** Browsers store work separately for each address, so if the address changes, writers have to move their projects with a backup. All sites under one `username.github.io` also share the same storage, so a domain of its own is safer.

## The Linux desktop app

It saves to real `.fable` files, opens them from the file manager, backs up to a folder and makes PDFs itself. There are two kinds, and both keep their work in the same place.

**AppImage, for most distros** (64-bit Intel or AMD). One file, with its own Electron. Make it executable and open it:

```
chmod +x Fable-*-x86_64.AppImage
./Fable-*-x86_64.AppImage
```

For a menu entry and double-clicking `.fable` files, add it with a tool such as Gear Lever or AppImageLauncher. Some systems, including Ubuntu from 24.04, stop it setting up its security sandbox; Fable then asks before opening. To build it: `cd desktop && npm install && sh appimage/build.sh`. That needs `zsync` installed. Build and share a new one whenever Electron has security fixes, even if Fable hasn't changed.

**Package for Arch, CachyOS and similar.** It uses the system's Electron, so `pacman` keeps that part up to date.

```
sudo pacman -S --needed base-devel git
git clone https://github.com/trapperflamingo/fable
cd fable/desktop/arch
makepkg -si
```

To remove it, `sudo pacman -R fable-studio`; your work stays in `~/.config/fable-studio` and `Documents/Fable Backups`.

- **It keeps its own projects,** apart from any browser. Move them with a backup.
- **Backups are on from the start,** in `Documents/Fable Backups`. Change that in the ▾ menu.
- **The menu bar** shows when you press Alt.
- **Spelling dictionaries** come from Google's server the first time. Nothing you write is sent. Edit › Check Spelling turns it off.
- **Not included:** dictation and Google Drive.

To work on it: `cd desktop && npm install && npm start`. Its tests need a screen, or `xvfb-run -a npm test`. 
### Updates

Fable never updates itself. It can tell you about new versions: turn that on at the foot of Home, or look yourself with Help › Updates.

- **AppImage:** open it with Gear Lever, or use AppImageUpdate. They fetch only what changed.
- **Arch, CachyOS and similar:** add Fable's own source once, and `sudo pacman -Syu` updates Fable with everything else. This works from the first release that has a `fable.db` file.

  ```
  curl -LO https://github.com/trapperflamingo/fable/releases/latest/download/fable-signing-key.asc
  gpg --show-keys fable-signing-key.asc
  ```

  Check that the long number matches the **key fingerprint: not made yet**. Then, with that number in place of `NUMBER`:

  ```
  sudo pacman-key --add fable-signing-key.asc
  sudo pacman-key --lsign-key NUMBER
  ```

  Add this to the end of `/etc/pacman.conf`, and run `sudo pacman -Syu fable-studio`:

  ```
  [fable]
  SigLevel = Required
  Server = https://github.com/trapperflamingo/fable/releases/latest/download
  ```

- **Built from source:** run `git pull` and `makepkg -si` again.

Version 0.70.0 and earlier can't do any of this, so the next one has to be downloaded by hand.

### Releases

On GitHub, Actions › Desktop app › Run workflow makes a draft release with every file, to check and publish. Don't mark it as a pre-release: update tools skip those.

The pacman source has to be signed. Set that up once:

1. On your own computer, run `sh desktop/arch/make-key.sh`. It makes a folder, `fable-signing-key`, in your home folder. Keep a copy somewhere safe and offline.
2. On GitHub, in Settings › Secrets and variables › Actions, add a secret called `PACMAN_KEY` and paste in all of `PRIVATE-KEY.asc`. Never put it anywhere else.
3. Put the number from `fingerprint.txt` in this file, above.

Without the secret, a release still works but `pacman` can't update from it. Anyone with the key, or with your GitHub account, could send people a false update, so protect the account with a passkey. If the key is stolen, take the secret off GitHub, tell people to run `sudo pacman-key --delete` with its number, and make a new one.

## Google Drive

Drive is optional. It lets Firefox and Safari save to a real file, which Chrome and Edge can do by themselves. It needs a client ID from Google Cloud:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and turn on the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com).
2. Create an OAuth client ID of the type **Web application**. Under **Authorized JavaScript origins**, add the address Fable runs at.
3. Paste the client ID into Fable's Google Drive settings, or put it in `fable/drive-config.js` to set it up for everyone who uses your copy.

To open `.fable` files that Fable didn't save itself, also turn on the Google Picker API, and add an API key and the project number. Limit the key to your address and to that API, because anyone can read what's in `drive-config.js`. Never put a client secret there.

Fable asks for the `drive.file` permission only. It can't see anything else in a writer's Drive. This hasn't been tested with a real Google account yet.

## Test it

You need Python 3.11 or later and Google Chrome.

```
python3 -m venv .venv && source .venv/bin/activate
pip install -r tools/requirements.txt
npm install --prefix tools          (for the accessibility test; needs Node.js)
python3 tools/run.py                everything, about 3 minutes
python3 tools/run.py home script    only tests with either word in their name
```

GitHub runs the same tests on every push.

**Version numbers:** everything before 1.0.0 is a pre-release. The middle number goes up with each set of changes, and the last with small fixes. Builds before 0.69.0 were called v1 to v69 in the history, so v52 is 0.52.

**When you change the app,** raise `VERSION` in `fable/sw.js` and `fable/js/core/version.js`, and the version in `desktop/package.json` and `desktop/arch/PKGBUILD`, or installed copies won't update. List any new file in `SHELL` there too.

## Not tested yet

All testing has been in Chrome on Linux, with phones simulated. These haven't been tried:

- Safari, Firefox, and real iPhones, iPads and Android phones
- exported files in Microsoft Word and Final Draft
- Google Drive
- the desktop app on a real computer: Wayland, printers and spelling
- screen readers

## Licence

Copyright (C) 2026 Trapper Flamingo.

Fable is free software under the [GNU Affero General Public License, version 3 only](LICENSE). You can use it, change it, share it and charge for it. If you share a changed version, or run one for other people as a website, you must offer them its source code under the same licence. Fable comes with no warranty.

**What you write with Fable is yours.** The licence covers the code, not your work.

[Extra permissions](fable/LICENSE-EXCEPTIONS.txt) make three things clear: files Fable makes, such as beta reader copies, can be shared on any terms; Fable may be combined with Google's Drive code; and it may be combined with the rhyme data.

Some parts come from other people and have their own terms: the rhyme data (`fable/js/data/rhymes.js`, shared under CC BY-SA 4.0) and some of the icons. See [`fable/THIRD-PARTY-NOTICES.txt`](fable/THIRD-PARTY-NOTICES.txt). The licence files in `fable/` have to stay with the app wherever it goes.

**If you run a changed copy,** set `SOURCE_URL` in `fable/js/ui/about.js` to where your source is, so Studio › About Fable links to it.
