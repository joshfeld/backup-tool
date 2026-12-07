# Backup Tool

A Windows desktop app that backs up files and folders to local or network drives, on demand or on a schedule. Built with Electron, React and TypeScript, and powered by Windows `robocopy`.

## Features

- **Backup locations**: the destination folders your backups go to, such as an external drive or a network share
- **Backup jobs**: copy one source file or folder to one or more locations
- **Incremental copying**: `robocopy` copies only new or changed files
- **Scheduling**: run jobs manually, every few hours, daily, weekly, monthly, or with a custom cron expression. "Every N hours" runs evenly spaced, starting N hours after you save. Jobs missed while the app was closed run when it next starts
- **Open backup folder**: open a job's backup at any of its locations in File Explorer, to check it or restore from it
- **Stop a running backup**: stop a job partway, from its page
- **Live progress and run history**: file and byte counts, the full `robocopy` log, and the destination of every run
- **Skipped folders and files**: leave out folders like `node_modules` or `.git`, and files like `*.tmp`, per job
- **Deletion protection**: files a folder backup deletes or overwrites are kept for 30 days (adjustable per job), so mistakes and ransomware don't spread to the backup
- **Failure alerts**: a Windows notification when a backup fails, and failed backups listed on the dashboard until they next succeed
- **System tray**: closing the window keeps the app running in the tray, so scheduled backups still happen
- **Start when you sign in**: optionally start the installed app in the tray when you sign in to Windows
- **History cleanup**: run history older than a set number of days (30 by default) is removed automatically
- **Automatic updates**: the installed app downloads new versions from this repository's GitHub releases in the background

## How backups work

**Folder jobs mirror the source.** A folder job copies into `<location>\<job name>` and makes that folder an exact copy of the source, using `robocopy /MIR`. Files you delete from the source are deleted from the backup on the next run, and changed files are overwritten.

**Folder jobs can skip folders and files**, set under **Skip** in the job's settings:

- A name, like `node_modules`, skips every folder or file with that name anywhere in the source. `*` and `?` work as wildcards, like `*.tmp` or `~$*`. A full path, like `C:\Code\app\dist`, skips only that one folder, and must be inside the source.
- Common choices are a click away: `node_modules`, `.git`, `__pycache__` and `.venv` for folders, and `*.tmp`, `~$*` (Office's lock files), `Thumbs.db` and `desktop.ini` for files.
- Skipped items are neither copied nor deleted from the backup. Copies made before you skipped something stay in the backup; delete them from the backup folder yourself if you don't need them.

**Deleted and replaced files are kept for 30 days by default**, so a file deleted by mistake, or changed by mistake or by ransomware, can be got back:

- Before each run, the job checks what the mirror would delete or overwrite in the backup. It moves those files to `.backup-tool-removed\<date and time>` inside the job's folder, keeping their place in the folder, and then mirrors.
- To get a file back, open the job, choose **Open backup folder** next to the location, then look in `.backup-tool-removed`.
- Kept files are deleted once they're older than the number of days set for the job. Change it, or turn keeping off, in the job's settings. Turning it off leaves files already kept where they are.
- If a file can't be moved aside, the run copies nothing and fails, so nothing is lost.
- Kept files take up space on the backup drive until they're deleted. Each run also checks the backup twice, so large folders take a little longer.

To keep a mirror from deleting anything it shouldn't, each folder job only ever writes into a folder it created itself:

- On its first run, a job creates its folder and marks it with a small `.backup-tool-job` file. Don't delete that file; without it the job stops backing up there until you confirm the folder again.
- A job refuses to run into a folder that already exists and wasn't created by it. If that folder really is meant for the job, open the refused run in the job's run history and choose **Use this folder**. You'll be warned that anything else in it will be removed on the next run. It's kept in `.backup-tool-removed` if the job keeps deleted files.
- A job never runs into another job's folder, or into a folder that is or contains another backup location.
- Job names must be valid, unique Windows folder names. Renaming a job starts a new folder, and the old one is left where it is.

**When a backup fails**, the app shows it in several places until it's dealt with:

- A Windows notification, if the app isn't in front at the time. Clicking it opens the job. Failures within a couple of seconds of each other share one notification. Turn notifications off under **Settings**.
- A **needs attention** list on the dashboard, with what went wrong, and a count next to **Dashboard** in the sidebar.
- A red dot on the tray icon and the taskbar button, and a **Backups Need Attention** item in the tray menu.
- A **Last run failed** label on the job, and the failure at the top of its page.

A failure clears when the next backup of that job to that location succeeds. You can also choose **Dismiss** to hide it until a backup fails again. Failures of paused jobs, or at turned-off locations, aren't listed.

**File jobs copy a single file** into the location's top folder. They never delete anything, but they overwrite a file with the same name there, and don't keep the old version.

**Each job runs once at a time.** While a job is running, **Run Now** is turned off, and a scheduled run that comes due is skipped. Different jobs can run at the same time.

**To stop a running job**, open it and choose **Stop**. Copying stops straight away, the run shows as stopped in the job's history, and any locations the job hadn't reached yet are skipped. Files already copied stay in the backup, and the next run copies the rest. Until then the backup is only partly up to date. Files the run had already moved aside stay in `.backup-tool-removed`.

**Quitting the app during a backup stops it**, and the run shows as stopped in the job's history. If the app crashes or is ended during a backup, the run shows as failed when the app next starts. Either way, the next run copies whatever was missed.

## Known limitations

- **Scheduled backups only run while the app is running**, in a window or in the tray. Turn on **Start when you sign in to Windows** in Settings to keep it running.
- **Monthly backups on the 29th, 30th or 31st** skip months that don't have that day.
- **Windows only**, because backups use `robocopy`.

## Installing

Build the installer:

```bash
npm run setup
npm run make
```

Use `npm run setup` rather than `npm install`; see [Development](#development) for why.

Then run `out\make\squirrel.windows\x64\Backup Tool-<version> Setup.exe`. It installs for the current user without needing administrator rights, and adds Start menu and desktop shortcuts. Remove the app under **Settings > Apps**.

The installer isn't code-signed, so Windows SmartScreen may warn you before running it.

Your locations, jobs, run history and settings are stored in `%APPDATA%\Backup Tool\data.db`. They are kept when you update or uninstall the app. Uninstalling removes the app from Windows' startup list.

### Updates

The installed app checks for a new version once a week and downloads it in the background. If the app wasn't running when a check was due, it checks a minute after it next starts. The new version is used the next time the app starts. To use it straight away, choose **Restart to update** in the sidebar or the tray menu. A restart waits until no backup is running.

Updates come from the latest published release at [github.com/joshfeld/backup-tool/releases](https://github.com/joshfeld/backup-tool/releases). Under **Settings > Updates** you can choose **Check for updates** at any time, or turn automatic checks off. Copies run with `npm start` don't update.

## Development

Requirements:

- **Windows**
- **Node.js 22.17** or newer
- **npm**

```bash
npm run setup
npm start
```

`npm run setup` installs the dependencies without running their install scripts, then runs the one that's needed. Plain `npm install` also works if you have the Visual Studio C++ build tools. Without them it fails: an [npm bug](https://github.com/npm/cli/issues/9837) makes it try to compile `better-sqlite3` from source instead of using the binary the package includes.

`npm start` uses the same data folder as the installed app, so it sees your real locations and jobs, and can run them. Only one copy runs at a time: while the installed app is open, `npm start` just brings its window forward. Start on boot can be turned on in development, but only takes effect in the installed app.

### Scripts

| Command | Description |
|---|---|
| `npm run setup` | Install dependencies (use instead of `npm install`) |
| `npm start` | Start the app in development mode |
| `npm test` | Run the test suite |
| `npm run test:watch` | Run tests in watch mode |
| `npm run package` | Package the app without an installer, into `out\` |
| `npm run make` | Build the Windows installer |
| `npm run publish` | Build the installer and upload it to a draft GitHub release (used by the release workflow) |

### Releasing a new version

`main` only takes changes through pull requests, so the version change goes through one too.

1. From an up-to-date `main`, start a branch for the release:

   ```bash
   git switch -c release-1.0.1
   ```

2. Bump the version. This commits the change and tags it, e.g. `v1.0.1`:

   ```bash
   npm version patch
   ```

   Use `minor` or `major` for bigger changes.

3. Push the branch and the tag. The tag starts the **Release** workflow:

   ```bash
   git push -u origin release-1.0.1 --follow-tags
   ```

4. Open a pull request for the branch and merge it, so `main` has the new version.

5. The **Release** workflow tests the app, builds the installer, and uploads it to a draft release. When it finishes, open the draft under **Releases** on GitHub, check the notes, and choose **Publish release**.

Installed apps only see published releases, so nothing changes for them until the last step. Don't delete or rename `RELEASES` or the `.nupkg` file in a release: that's what the app updates from.

To try updates without publishing, build with `BACKUP_TOOL_UPDATE_FEED` set to a folder URL that serves another build's `RELEASES` and `.nupkg` files.

### Tech stack

- **Electron 45**, built and packaged with **Electron Forge** and **Vite**
- **React 19**, **Tailwind CSS 4**, **Radix UI** and **Zustand** for the interface
- **better-sqlite3** for the local database
- **node-cron** for scheduling
- **Zod** to validate everything the window sends to the main process

### Project structure

```
src/
├── main/                  # Electron main process
│   ├── database/          # SQLite connection, migrations, repositories
│   ├── services/          # Backup runs, robocopy wrapper, job folders, scheduler
│   ├── utils/             # Path utilities
│   ├── index.ts           # App entry point, window and tray
│   └── ipc-handlers.ts    # Handlers for requests from the window
├── preload/               # Bridge between the window and the main process
├── renderer/              # React interface
│   ├── components/        # Dashboard, backups, locations, settings, layout
│   ├── stores/            # Zustand stores
│   └── lib/               # API helpers, constants
└── shared/                # Types, validation, job name rules, channel names
```

## License

[MIT](LICENSE)
