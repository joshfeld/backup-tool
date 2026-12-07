# Backup Tool

A Windows desktop app that backs up files and folders to local or network drives, on demand or on a schedule. Built with Electron, React and TypeScript, and powered by Windows `robocopy`.

## Features

- **Backup locations**: the destination folders your backups go to, such as an external drive or a network share
- **Backup jobs**: copy one source file or folder to one or more locations
- **Incremental copying**: `robocopy` copies only new or changed files
- **Scheduling**: run jobs manually, every few hours, daily, weekly, monthly, or with a custom cron expression. Jobs missed while the app was closed run when it next starts
- **Live progress and run history**: file and byte counts, the full `robocopy` log, and the destination of every run
- **System tray**: closing the window keeps the app running in the tray, so scheduled backups still happen
- **Start when you sign in**: optionally start the installed app in the tray when you sign in to Windows
- **History cleanup**: run history older than a set number of days (30 by default) is removed automatically

## How backups work

**Folder jobs mirror the source.** A folder job copies into `<location>\<job name>` and makes that folder an exact copy of the source, using `robocopy /MIR`. Files you delete from the source are deleted from the backup on the next run. It is a mirror, not a versioned history.

To keep a mirror from deleting anything it shouldn't, each folder job only ever writes into a folder it created itself:

- On its first run, a job creates its folder and marks it with a small `.backup-tool-job` file. Don't delete that file; without it the job stops backing up there until you confirm the folder again.
- A job refuses to run into a folder that already exists and wasn't created by it. If that folder really is meant for the job, open the refused run in the job's run history and choose **Use this folder**. You'll be warned that anything else in it will be deleted on each run.
- A job never runs into another job's folder, or into a folder that is or contains another backup location.
- Job names must be valid, unique Windows folder names. Renaming a job starts a new folder, and the old one is left where it is.

**File jobs copy a single file** into the location's top folder. They never delete anything, but they overwrite a file with the same name there.

## Known limitations

- **Scheduled backups only run while the app is running**, in a window or in the tray. Turn on **Start when you sign in to Windows** in Settings to keep it running.
- **"Every N hours" counts from midnight**: it runs at midnight and every N hours after, starting again each midnight. 1, 2, 3, 4, 6, 8 or 12 hours gives even gaps; 24 or more runs once a day.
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
