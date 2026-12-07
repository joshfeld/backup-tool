import { defineConfig } from 'vite';
import path from 'path';

// Squirrel reads the RELEASES file and packages of the latest GitHub release from
// here. Drafts and pre-releases are skipped. BACKUP_TOOL_UPDATE_FEED points a
// build at another feed, to test updates locally.
const updateFeedUrl =
  process.env.BACKUP_TOOL_UPDATE_FEED || 'https://github.com/joshfeld/backup-tool/releases/latest/download';

export default defineConfig({
  define: {
    UPDATE_FEED_URL: JSON.stringify(updateFeedUrl),
  },
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  build: {
    rollupOptions: {
      external: ['better-sqlite3', 'electron'],
    },
  },
});
