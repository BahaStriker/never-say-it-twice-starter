'use strict';
// Made-up secrets for the tests. Every one is put together from pieces at run time, so
// that no file in this repo contains anything a secret scanner could take for a real
// secret: ./check would rightly fail the repo, and scanners on GitHub flag the commit.
// tests/unit/repo-hygiene.test.js checks that none of them appears literally anywhere.

const join = (...parts) => parts.join('');

module.exports = {
  anthropicKey: join('sk-', 'ant-', 'api03-', 'Zx9Qv'.repeat(6)),
  githubToken: join('ghp', '_', 'A1b2C3d4E5'.repeat(4)),
  githubPat: join('github', '_pat_', '11ABCDEFG0_'.repeat(4)),
  npmToken: join('npm', '_', 'aB3dE6gH9j'.repeat(4)),
  awsKeyId: join('AKIA', 'IOSFODNN7', 'EXAMPLE'),
  slackToken: join('xox', 'b-', '123456789012-', 'abcdefghijkl'),
  bearer: join('Bear', 'er ', 'abcdefghijklmnopqrstuvwxyz', '012345'),
  jwt: join('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJ', 'zdWIiOiIxMjM0NTY3ODkwIn0', '.', 'dozjgNryP4J3jVmNHl0w5N'),
  urlPassword: join('pl4n', 'ted-', 'url', '-pw'),
  url() { return join('postgres', ':', '//', 'admin', ':', this.urlPassword, '@', 'db.internal:5432/app'); },
  pemBody: join('MIIE', 'owIBAAKCAQEA', 'planted'.repeat(3)),
  pem() { return join('-----BEGIN RSA ', 'PRIVATE KEY-----', '\n', this.pemBody, '\n', '-----END RSA ', 'PRIVATE KEY-----'); },
  // No recognisable shape: only caught because it looks random.
  random: join('q7Rk', '2ZpX', '9mLw', '4TnB', '8vYc', '3HdJ', '6sFg'),
  // Values planted in the fixture's .env file.
  envSecret: join('hunt', 'er2-', 'planted', '-secret'),       // secret-looking name
  envShortSecret: join('pw', '4x'),                            // secret-looking name, short value
  envLongValue: join('acct-', '9981', '-eu-west-', 'planted'), // ordinary name, long value
  // Planted in a config file that is not a .env file.
  configSecret: join('sk-', 'live-', 'c0nf1gPlanted'.repeat(3)),
  // Planted in the environment of the hook process.
  exportedSecret: join('exported-', 'planted', '-value-', '42'),
};
