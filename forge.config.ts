import type { ForgeConfig } from '@electron-forge/shared-types';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FuseV1Options, FuseVersion } from '@electron/fuses';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { PublisherGitHub } from '@electron-forge/publisher-github';
import { removeLocales, trimBetterSqlite } from './build/trim-package';

// Modules left out of the Vite bundle (and their runtime dependencies), which
// must be copied into the packaged app.
const nativeModules = ['better-sqlite3'];
const packagedPaths = [
  '/.vite',
  '/package.json',
  ...nativeModules.map((name) => `/node_modules/${name}`),
];

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    icon: 'assets/icon',
    // Copied to resources/assets, where the window and tray icons are loaded from
    extraResource: ['assets'],
    // The installer names the Start menu folder after the exe's company, which
    // otherwise comes from package.json's author
    win32metadata: { CompanyName: 'Backup Tool' },
    // Replaces the Vite plugin's default, which packages only /.vite
    ignore: (file: string) =>
      !!file &&
      file !== '/node_modules' &&
      !packagedPaths.some((p) => file === p || file.startsWith(`${p}/`)),
    // Leave out what the app never uses, to make the installer and updates smaller
    afterExtract: [
      ({ buildPath }) => {
        const removed = removeLocales(buildPath);
        console.log(`Removed ${(removed / 1048576).toFixed(1)} MB of unused Chromium languages`);
      },
    ],
    afterCopy: [
      ({ buildPath, platform, arch }) => {
        const removed = trimBetterSqlite(buildPath, platform, arch);
        console.log(`Removed ${(removed / 1048576).toFixed(1)} MB of unused better-sqlite3 files`);
      },
    ],
  },
  rebuildConfig: {
    // better-sqlite3 ships a Node-API binary that works with any Electron version.
    // Rebuilding it would need C++ build tools and isn't necessary.
    ignoreModules: ['better-sqlite3'],
  },
  makers: [
    new MakerSquirrel({
      setupIcon: 'assets/icon.ico',
      // Publisher shown in Settings > Apps, matching the exe's company
      authors: 'Backup Tool',
      // Otherwise generated from authors
      copyright: `Copyright © ${new Date().getFullYear()} joshfeld`,
    }),
    new MakerZIP({}, ['darwin']),
  ],
  publishers: [
    // Uploads the installer and the files the app updates from (RELEASES and the
    // .nupkg) to a draft release named v<version>. Installed apps only see it
    // once it is published on GitHub.
    new PublisherGitHub({
      repository: { owner: 'joshfeld', name: 'backup-tool' },
      draft: true,
      prerelease: false,
      generateReleaseNotes: true,
    }),
  ],
  plugins: [
    new VitePlugin({
      build: [
        {
          entry: 'src/main/index.ts',
          config: 'vite.main.config.ts',
          target: 'main',
        },
        {
          entry: 'src/preload/preload.ts',
          config: 'vite.preload.config.ts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.ts',
        },
      ],
    }),
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
