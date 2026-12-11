#!/usr/bin/env node
/*
 * Dual Lyrics for YouTube - makes a ready-to-install copy for each browser.
 *
 *   node tools/build.mjs
 *
 * The files in the repository are the Chromium version (Chrome, Edge, Brave,
 * Opera, Vivaldi). This script copies them into dist/<browser>/ with the
 * manifest adjusted for that browser, and zips each copy into packages/.
 * It needs only Node.js 18 or later; nothing to install.
 *
 * The zips are byte-for-byte the same every time for the same files, so a
 * rebuild with no code changes shows no change in git.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PACKAGES = path.join(ROOT, 'packages');

// Everything the extension itself is made of. Nothing else goes into a package.
const INCLUDE = ['manifest.json', 'background.js', 'lib', 'content', 'popup', 'panel', 'options', 'ui', 'icons'];

const FIREFOX_ID = 'dual-lyrics-for-youtube@nowblank';

/** Manifest changes for each browser. Each gets its own copy of the Chromium manifest. */
const TARGETS = {
  // Chrome, Edge, Brave, Opera, Vivaldi: the manifest as it is in the repository.
  chromium: (m) => m,

  // Firefox 140 or later (desktop), 142 or later (Android).
  firefox: (m) => {
    dropChromeOnly(m);
    // Firefox runs the background as a page, not a service worker.
    m.background = { scripts: ['lib/core.js', 'background.js'] };
    // Firefox's own sidebar takes the place of the side panel.
    m.sidebar_action = {
      default_panel: 'panel/panel.html',
      default_title: 'Dual Lyrics',
      default_icon: { ...m.action.default_icon },
      open_at_install: false
    };
    m.browser_specific_settings = {
      gecko: {
        id: FIREFOX_ID,
        strict_min_version: '140.0', // current ESR; also needed for the built-in data consent below
        // The video's title and channel go to the lyrics site (LRCLIB) to find the song.
        data_collection_permissions: { required: ['websiteContent'] }
      },
      gecko_android: { strict_min_version: '142.0' }
    };
    return m;
  },

  // Safari 18 or later (Mac, iPhone, iPad), after conversion with Xcode.
  safari: (m) => {
    dropChromeOnly(m);
    // Safari prefers a non-persistent background page (required on iPhone and iPad).
    m.background = { scripts: ['lib/core.js', 'background.js'], persistent: false };
    m.browser_specific_settings = { safari: { strict_min_version: '18.0' } };
    return m;
  }
};

function dropChromeOnly(m) {
  delete m.minimum_chrome_version;
  delete m.side_panel;
  m.permissions = (m.permissions || []).filter((p) => p !== 'sidePanel');
}

async function listFiles(rel) {
  const abs = path.join(ROOT, rel);
  const st = await fs.stat(abs);
  if (st.isFile()) return [rel];
  const out = [];
  for (const name of (await fs.readdir(abs)).sort()) {
    if (name.startsWith('.')) continue;
    out.push(...(await listFiles(path.posix.join(rel, name))));
  }
  return out;
}

// --- A small zip writer (deflate, fixed dates) ---------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  const DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1 January 1980
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = packed.length < data.length;
    const body = useDeflate ? packed : data;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // made on Unix, zip 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(useDeflate ? 8 : 0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(((0o100644 << 16) >>> 0), 38); // plain file, rw-r--r--
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// --- Build ---------------------------------------------------------------------
async function main() {
  const base = JSON.parse(await fs.readFile(path.join(ROOT, 'manifest.json'), 'utf8'));
  const core = await fs.readFile(path.join(ROOT, 'lib/core.js'), 'utf8');
  const coreVersion = (/const VERSION = '([^']+)'/.exec(core) || [])[1];
  if (coreVersion !== base.version) {
    throw new Error('Version mismatch: manifest.json says ' + base.version + ', lib/core.js says ' + coreVersion);
  }

  const files = [];
  for (const rel of INCLUDE) files.push(...(await listFiles(rel)));

  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(PACKAGES, { recursive: true });

  for (const [target, adjust] of Object.entries(TARGETS)) {
    const manifest = adjust(structuredClone(base));
    const entries = [];
    for (const rel of files) {
      const data = rel === 'manifest.json'
        ? Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8')
        : await fs.readFile(path.join(ROOT, rel));
      entries.push({ name: rel, data });
      const out = path.join(DIST, target, rel);
      await fs.mkdir(path.dirname(out), { recursive: true });
      await fs.writeFile(out, data);
    }
    const zipPath = path.join(PACKAGES, 'dual-lyrics-' + target + '.zip');
    await fs.writeFile(zipPath, zip(entries));
    console.log('Built ' + path.relative(ROOT, zipPath) + ' (' + entries.length + ' files, version ' + base.version + ')');
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
