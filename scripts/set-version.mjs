#!/usr/bin/env node
/**
 * Syncs the app version across package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml.
 * Usage: npm run release:version -- 1.2.0
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawArg = (process.argv[2] || '').trim().replace(/^v/i, '');

if (!rawArg || !/^\d+\.\d+(\.\d+)?$/.test(rawArg)) {
  console.error('Uso: npm run release:version -- <versione> (es. 1.2 o 1.2.0)');
  process.exit(1);
}

const semver = rawArg.split('.').length === 2 ? `${rawArg}.0` : rawArg;

// 1. package.json
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = semver;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// 2. src-tauri/tauri.conf.json
const tauriPath = path.join(root, 'src-tauri', 'tauri.conf.json');
const tauriCfg = JSON.parse(fs.readFileSync(tauriPath, 'utf8'));
tauriCfg.version = semver;
fs.writeFileSync(tauriPath, `${JSON.stringify(tauriCfg, null, 2)}\n`, 'utf8');

// 3. src-tauri/Cargo.toml
const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
const cargoRaw = fs.readFileSync(cargoPath, 'utf8');
const cargoNext = cargoRaw.replace(/^version\s*=\s*"[^"]+"/m, `version = "${semver}"`);
fs.writeFileSync(cargoPath, cargoNext, 'utf8');

console.log(`Versione aggiornata a ${semver} in package.json, src-tauri/tauri.conf.json e src-tauri/Cargo.toml.`);
