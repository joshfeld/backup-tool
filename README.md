# Backup Tool

A Windows desktop application for managing local file backups with scheduling, incremental copying, and system tray integration. Built with Electron, React, and TypeScript.

## Features

- **Backup Locations** — Define multiple destination directories where backups are stored
- **Backup Jobs** — Configure jobs that copy a source file or folder to one or more backup locations
- **Incremental Copying** — Uses Windows `robocopy /MIR` for folders and timestamp checks for files, so only changed data is transferred
- **Flexible Scheduling** — Run backups manually, or schedule them at an interval, daily, weekly, monthly, or with a custom cron expression
- **Real-time Progress** — Track running backups with live file/byte counters and current file info
- **Run History** — View past backup runs with status, file counts, byte counts, and errors
- **System Tray** — Minimize to tray so scheduled backups keep running in the background
- **Start on Boot** — Optionally launch at Windows startup to ensure backups never miss a schedule
- **Log Retention** — Configure how many days of backup run history to keep (1–365 days)
- **Dashboard** — Overview of active locations, active jobs, and the next scheduled run

## Tech Stack

- **Electron Forge + Vite** — Build and packaging
- **React 19** — UI framework
- **Tailwind CSS 4 + Radix UI** — Styling and accessible components
- **Zustand** — State management
- **better-sqlite3** — Local SQLite database (`%APPDATA%/backup-tool/data.db`)
- **node-cron** — Scheduling engine
- **Zod** — Input validation on all IPC channels

## Prerequisites

- **Windows** (required — backups use `robocopy`)
- **Node.js** >= 18
- **npm**

## Running Locally

```bash
# Install dependencies
npm install

# Start the Electron app in development mode
npm start
```

## Scripts

| Command | Description |
|---|---|
| `npm start` | Start the app in development mode |
| `npm test` | Run the test suite |
| `npm run test:watch` | Run tests in watch mode |
| `npm run package` | Package the app for distribution |
| `npm run make` | Build distributable installers |

## Project Structure

```
src/
├── main/                  # Electron main process
│   ├── database/          # SQLite connection, migrations, repositories
│   ├── services/          # Backup execution, robocopy wrapper, scheduler
│   ├── utils/             # Path utilities
│   ├── index.ts           # App entry point, window/tray creation
│   └── ipc-handlers.ts    # IPC channel handlers
├── preload/               # Context bridge (renderer ↔ main)
├── renderer/              # React UI
│   ├── components/        # Dashboard, backups, locations, settings, layout
│   ├── stores/            # Zustand stores
│   └── lib/               # API helpers, constants
└── shared/                # Types, validation schemas, IPC channel names
```

## License

MIT
