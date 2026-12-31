# Fable

A writing studio for novels, poetry, songs and screenplays. It runs in the browser, works offline, and keeps everything on the writer's own device. There's no account and no server.

- **Write:** a calm editor for prose and verse, a screenplay editor that lays out pages as you type, and a two-column editor for AV scripts.
- **Plan:** corkboard, outliner, plot grid, timeline and a web of characters and places.
- **Revise:** snapshots, alternate takes, side-by-side compare, comments, revision passes and a copy for beta readers.
- **Export:** Word, ePub, HTML, Markdown, plain text and PDF; for scripts, also Final Draft, Fountain and CSV.

It's designed for desktop first. Phones and tablets work too, with fewer things on screen.

## Run it

There's nothing to build or install. From this folder:

```
python3 -m http.server 8000 -d fable
```

Then open http://localhost:8000. Opening `index.html` straight from disk won't work, because browsers block modules there.

To look around with something in it, choose **Import…** on Home and pick `demo/Neon Tide.fable`.

## What's here

| | |
|---|---|
| `fable/` | The app. This is the only folder to put online |
| `tools/` | Tests, and scripts for keeping the code tidy |
| `demo/` | A sample project to import. Keep it out of the online copy |
| `docs/HANDOFF.md` | Where things stand, known limits, and decisions to keep |
| `docs/ARCHITECTURE.md` | How the code fits together, and where to make common changes |

## Put it online

Copy `fable/` to any static host that uses HTTPS. Offline use and installing need HTTPS.

**Choose the web address first.** Browsers store work separately for each address, so if the address changes, writers have to move their projects with a backup. All sites under one `username.github.io` also share the same storage, so a domain of its own is safer.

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

**When you change the app,** raise `VERSION` in `fable/sw.js`, or installed copies won't update. List any new file in `SHELL` there too.

## Not tested yet

All testing has been in Chrome on Linux, with phones simulated. These haven't been tried:

- Safari, Firefox, and real iPhones, iPads and Android phones
- exported files in Microsoft Word and Final Draft
- Google Drive
- screen readers

## Licence

Copyright (C) 2026 Trapper Flamingo.

Fable is free software under the [GNU Affero General Public License, version 3 only](LICENSE). You can use it, change it, share it and charge for it. If you share a changed version, or run one for other people as a website, you must offer them its source code under the same licence. Fable comes with no warranty.

**What you write with Fable is yours.** The licence covers the code, not your work.

[Extra permissions](fable/LICENSE-EXCEPTIONS.txt) make three things clear: files Fable makes, such as beta reader copies, can be shared on any terms; Fable may be combined with Google's Drive code; and it may be combined with the rhyme data.

Some parts come from other people and have their own terms: the rhyme data (`fable/js/data/rhymes.js`, shared under CC BY-SA 4.0) and some of the icons. See [`fable/THIRD-PARTY-NOTICES.txt`](fable/THIRD-PARTY-NOTICES.txt). The licence files in `fable/` have to stay with the app wherever it goes.

**If you run a changed copy,** set `SOURCE_URL` in `fable/js/ui/about.js` to where its source is. The link then shows in Studio › About Fable.
