// Packages a skill folder as a zip claude.ai can take (Explore → Plugins →
// Add → Upload plugin): the folder itself at the top of the zip, SKILL.md
// inside it. Plain Node, no dependencies. Nothing in the folder is run.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Version control files never go in the zip.
const VCS_NAMES = new Set([
  '.git', '.gitignore', '.gitattributes', '.gitmodules', '.gitkeep',
  '.svn', '.hg', '.hgignore', '.hgtags', '.bzr', '.bzrignore', 'CVS', '.cvsignore'
]);
const MAX_FILES = 2000;
const MAX_BYTES = 50 * 1024 * 1024;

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
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Files and folders under `dir`, relative, with / separators. Symlinks are
// left out: they could point anywhere.
function collect(dir) {
  const out = [];
  let bytes = 0;
  (function walk(abs, rel) {
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (VCS_NAMES.has(e.name) || e.isSymbolicLink()) continue;
      const full = path.join(abs, e.name);
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        out.push({ rel: r + '/', dir: true });
        walk(full, r);
      } else if (e.isFile()) {
        const st = fs.statSync(full);
        bytes += st.size;
        if (out.length >= MAX_FILES || bytes > MAX_BYTES) throw new Error('The skill is too big to package (over ' + MAX_FILES + ' files or 50 MB).');
        out.push({ rel: r, full, mtime: st.mtime, mode: st.mode });
      }
    }
  })(dir, '');
  return out;
}

function dosTime(d) {
  const year = Math.max(d.getFullYear(), 1980);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

// The zip, as a Buffer: `<top>/` then everything in `folder` under it.
function zipSkill(folder, top, { platform = process.platform } = {}) {
  if (!fs.existsSync(path.join(folder, 'SKILL.md'))) throw new Error('No SKILL.md in ' + folder);
  const entries = [{ rel: '', dir: true }, ...collect(folder)];
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(top + '/' + e.rel, 'utf8');
    const data = e.dir ? Buffer.alloc(0) : fs.readFileSync(e.full);
    const packed = e.dir ? data : zlib.deflateRawSync(data, { level: 9 });
    const method = e.dir ? 0 : 8;
    const crc = e.dir ? 0 : crc32(data);
    const { time, date } = dosTime(e.mtime || new Date());

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // made by: Unix, 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    // Unix permissions: keep a script's executable bit; folders 755. Windows has
    // no such bit, so there a script is known by its first line.
    const runs = e.mode & 0o111 || (platform === 'win32' && data.subarray(0, 2).toString('latin1') === '#!');
    const perms = e.dir ? 0o40755 : 0o100000 | (runs ? 0o755 : 0o644);
    central.writeUInt32LE(((perms << 16) | (e.dir ? 0x10 : 0)) >>> 0, 38);
    central.writeUInt32LE(offset, 42);

    locals.push(local, name, packed);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// Write the zip into `dir` as <name>.zip, or <name>-2.zip, -3, ... if taken.
// Never overwrites: the file is created with 'wx', so even a file that
// appears meanwhile is left alone. Returns the path written.
function saveZip(dir, name, buf) {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 1; i < 10000; i++) {
    const file = path.join(dir, name + (i === 1 ? '' : '-' + i) + '.zip');
    try {
      fs.writeFileSync(file, buf, { flag: 'wx' });
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new Error('Too many copies of ' + name + '.zip in ' + dir + '.');
}

module.exports = { zipSkill, saveZip, crc32, VCS_NAMES };
