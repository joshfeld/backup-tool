import { describe, it, expect } from 'vitest';
import { buildRobocopyArgs, validatePathForExec } from '../../src/main/services/robocopy';

describe('Robocopy', () => {
  describe('validatePathForExec', () => {
    it('accepts valid Windows absolute paths', () => {
      expect(() => validatePathForExec('C:\\Users\\me\\Documents')).not.toThrow();
      expect(() => validatePathForExec('E:\\Backups\\Daily')).not.toThrow();
    });

    it('accepts valid Unix absolute paths', () => {
      expect(() => validatePathForExec('/home/user/backups')).not.toThrow();
    });

    it('rejects relative paths', () => {
      expect(() => validatePathForExec('relative/path')).toThrow('Invalid path');
    });

    it('rejects paths with parent traversal', () => {
      expect(() => validatePathForExec('C:\\Users\\..\\Admin')).toThrow('Invalid path');
    });

    it('rejects paths with semicolons (command injection)', () => {
      expect(() => validatePathForExec('C:\\test; rm -rf /')).toThrow('dangerous characters');
    });

    it('rejects paths with ampersands (command chaining)', () => {
      expect(() => validatePathForExec('C:\\test & del *')).toThrow('dangerous characters');
    });

    it('rejects paths with pipe characters', () => {
      expect(() => validatePathForExec('C:\\test | echo pwned')).toThrow('dangerous characters');
    });

    it('rejects paths with backticks', () => {
      expect(() => validatePathForExec('C:\\test`whoami`')).toThrow('dangerous characters');
    });

    // Allowed on purpose: UNC paths such as \\wsl$\Ubuntu use it, and robocopy
    // runs without a shell, so nothing expands it
    it('allows dollar signs, as in WSL network paths', () => {
      expect(() => validatePathForExec('\\\\wsl$\\Ubuntu\\home')).not.toThrow();
      expect(() => validatePathForExec('C:\\test$PATH')).not.toThrow();
    });

    it('rejects paths with redirect operators', () => {
      expect(() => validatePathForExec('C:\\test > output.txt')).toThrow('dangerous characters');
      expect(() => validatePathForExec('C:\\test < input.txt')).toThrow('dangerous characters');
    });

    it('rejects paths with newlines', () => {
      expect(() => validatePathForExec('C:\\test\nrm -rf /')).toThrow('dangerous characters');
    });
  });

  describe('buildRobocopyArgs', () => {
    it('builds correct args for folder backup', () => {
      const args = buildRobocopyArgs('C:\\Source', 'E:\\Dest', 'folder');
      expect(args[0]).toBe('C:\\Source');
      expect(args[1]).toBe('E:\\Dest');
      expect(args).toContain('/MIR');
      expect(args).toContain('/R:3');
      expect(args).toContain('/W:5');
      expect(args).toContain('/BYTES');
    });

    it('builds correct args for single file backup', () => {
      const args = buildRobocopyArgs('C:\\Data\\report.pdf', 'E:\\Dest', 'file');
      // For files: source is the directory, then dest, then filename
      expect(args[0]).toBe('C:\\Data');
      expect(args[1]).toBe('E:\\Dest');
      expect(args[2]).toBe('report.pdf');
      expect(args).not.toContain('/MIR'); // No mirror for single files
    });

    it('does not include /MIR for file type', () => {
      const args = buildRobocopyArgs('C:\\file.txt', 'E:\\Dest', 'file');
      expect(args).not.toContain('/MIR');
    });

    it('includes /NJH and /NJS for parseable output', () => {
      const args = buildRobocopyArgs('C:\\Source', 'E:\\Dest', 'folder');
      expect(args).toContain('/NJH');
      expect(args).toContain('/NJS');
    });

    it('throws on invalid source path', () => {
      expect(() => buildRobocopyArgs('relative/path', 'E:\\Dest', 'folder')).toThrow();
    });

    it('throws on invalid dest path', () => {
      expect(() => buildRobocopyArgs('C:\\Source', 'relative/dest', 'folder')).toThrow();
    });

    it('throws on injection attempt in source', () => {
      expect(() => buildRobocopyArgs('C:\\Source; rm -rf /', 'E:\\Dest', 'folder')).toThrow();
    });

    it('throws on injection attempt in dest', () => {
      expect(() => buildRobocopyArgs('C:\\Source', 'E:\\Dest & del *', 'folder')).toThrow();
    });
  });
});
