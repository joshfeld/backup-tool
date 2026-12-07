import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'events';
import { pathToFileURL } from 'url';
import {
  CONTENT_SECURITY_POLICY,
  isAllowedNavigation,
  lockDownWebContents,
  denyAllPermissions,
} from '../../src/main/web-security';

const appFile = pathToFileURL('C:\\Program Files\\Backup Tool\\resources\\app.asar\\.vite\\renderer\\main_window\\index.html').href;

describe('content security policy', () => {
  const directives = Object.fromEntries(
    CONTENT_SECURITY_POLICY.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values])
  );

  it('blocks everything not listed, and only allows the app\'s own scripts', () => {
    expect(directives['default-src']).toEqual(["'none'"]);
    expect(directives['script-src']).toEqual(["'self'"]);
  });

  it.each(['object-src', 'base-uri', 'form-action', 'frame-src'])('turns off %s', (name) => {
    expect(directives[name]).toEqual(["'none'"]);
  });

  it('never allows inline scripts or eval', () => {
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
  });
});

describe('isAllowedNavigation', () => {
  it.each([
    [appFile, true],
    [appFile + '#settings', true],
    [appFile.toUpperCase().replace('FILE:', 'file:'), true],
    ['https://example.com/', false],
    ['file:///C:/Windows/System32/calc.exe', false],
    [appFile.replace('index.html', 'other.html'), false],
    ['javascript:alert(1)', false],
    ['not a url', false],
  ])('built app: %s -> %s', (target, allowed) => {
    expect(isAllowedNavigation(target, appFile)).toBe(allowed);
  });

  it.each([
    ['http://localhost:5173/', true],
    ['http://localhost:5173/src/renderer/main.tsx', true],
    ['http://localhost:5174/', false],
    ['https://localhost:5173/', false],
    ['https://example.com/', false],
  ])('development: %s -> %s', (target, allowed) => {
    expect(isAllowedNavigation(target, 'http://localhost:5173/')).toBe(allowed);
  });
});

describe('lockDownWebContents', () => {
  const setup = () => {
    const contents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
    lockDownWebContents(contents as any, () => appFile);
    const emit = (name: string, ...args: unknown[]) => {
      const event = { preventDefault: vi.fn() };
      contents.emit(name, event, ...args);
      return event.preventDefault.mock.calls.length > 0;
    };
    return { contents, emit };
  };

  it('denies every new window', () => {
    const { contents } = setup();
    const handler = contents.setWindowOpenHandler.mock.calls[0][0];
    expect(handler({ url: 'https://example.com/' })).toEqual({ action: 'deny' });
  });

  it('stops navigation away from the app, but not within it', () => {
    const { emit } = setup();
    expect(emit('will-navigate', 'https://example.com/')).toBe(true);
    expect(emit('will-navigate', appFile)).toBe(false);
  });

  it('stops embedded web views', () => {
    const { emit } = setup();
    expect(emit('will-attach-webview', {}, {})).toBe(true);
  });
});

describe('denyAllPermissions', () => {
  it('refuses permission requests and checks', () => {
    const session = { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() };
    denyAllPermissions(session as any);
    const callback = vi.fn();
    session.setPermissionRequestHandler.mock.calls[0][0]({}, 'media', callback);
    expect(callback).toHaveBeenCalledWith(false);
    expect(session.setPermissionCheckHandler.mock.calls[0][0]({}, 'notifications')).toBe(false);
  });
});
