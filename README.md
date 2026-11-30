# WorkLog Tracker — starter MVP

A personal, Jira-independent work log app. The current milestone includes:
- Add a work log with date, 24-hour start time, title, description, duration, category and optional project/workstream.
- Calculate and display the end time, including activities that cross midnight.
- Persist records in IndexedDB using Dexie.
- Show today's totals and recent entries.
- Edit work logs, including historical records that need a start time.
- Browse work logs in a monthly calendar or searchable/filterable list.
- Duplicate activities into a prefilled new-entry form.
- Download and transactionally merge or replace data from versioned JSON backups.
- Configure the default work-log category.
- Delete saved entries.
- Responsive desktop and mobile layout.

## Requirements
- Node.js 20.19+ or 22.12+
- npm

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173).

## Production build

```bash
npm run build
npm run preview
```

## Data storage
Records are stored in the browser's IndexedDB database named `WorkLogTrackerDB`. They remain on this browser/device and are not synced to other devices. Dexie migrations preserve existing records and convert their IDs to UUIDs; historical records without start times remain available and are marked for completion rather than assigned a guessed time. Clearing browser site data can delete records, so export/backup functionality is a planned next step. The app does not require a Jira issue ID or Jira connection.

## Current scope
Work logs remain independent of Jira. The app currently supports local activity management, calendar and list history, search and date filtering, JSON backup/restore and a dashboard. XLSX export and installable PWA support remain future milestones.
