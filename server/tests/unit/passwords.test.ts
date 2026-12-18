import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/security/passwords.js';

describe('password hashing', () => {
  it('produces a scrypt hash and verifies the correct password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(hash).not.toContain('correct horse');
    await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('password-one');
    await expect(verifyPassword('password-two', hash)).resolves.toBe(false);
  });

  it('fails closed on malformed or tampered hashes', async () => {
    await expect(verifyPassword('x', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$0$8$1$abc$def')).resolves.toBe(false);
    const hash = await hashPassword('some-password');
    await expect(verifyPassword('some-password', `${hash.slice(0, -4)}AAAA`)).resolves.toBe(false);
  });
});
