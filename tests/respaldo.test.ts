import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const limpio = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && !k.startsWith('RESPALDO')),
);

describe('carpeta de respaldos', () => {
  let base: string;
  let repo: string;
  const correr = (comando: string, ...args: string[]) =>
    execFileSync(comando, args, { cwd: repo, env: limpio, stdio: 'pipe' });

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'respaldo-'));
    repo = join(base, 'app');
    mkdirSync(repo);
    cpSync(resolve('scripts'), join(repo, 'scripts'), { recursive: true });
    correr('git', 'init', '-q');
    correr('git', 'add', '.');
    correr('git', '-c', 'user.name=p', '-c', 'user.email=p@p', 'commit', '-qm', 'p');
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  const guardaEn = (carpeta: string) => {
    expect(() => correr('bash', 'scripts/exigir-respaldo.sh')).toThrow();
    correr('bash', 'scripts/respaldo.sh');
    expect(readdirSync(carpeta)).toHaveLength(1);
    correr('bash', 'scripts/exigir-respaldo.sh');
  };

  it('usa la carpeta hermana si .env no dice otra', () => {
    guardaEn(join(base, 'mensualidad-respaldos'));
  });

  it('usa la carpeta RESPALDOS de .env', () => {
    writeFileSync(join(repo, '.env'), `RESPALDOS=${join(base, 'otra')}\n`);
    guardaEn(join(base, 'otra'));
  });
});
