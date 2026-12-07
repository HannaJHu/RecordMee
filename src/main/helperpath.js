// Where a helper process script lives. In the installed app the helpers (and the native modules they load) are
// unpacked next to app.asar (see "asarUnpack" in package.json), so they run from real files on disk.
// Works with Windows (\) and Linux (/) path separators.
const fs = require('fs');
const path = require('path');

function helperScript(name, dir = __dirname, exists = fs.existsSync) {
  const unpacked = dir.replace(/([\\/])app\.asar([\\/]|$)/, '$1app.asar.unpacked$2');
  const p = path.join(unpacked, name);
  return unpacked !== dir && exists(p) ? p : path.join(dir, name);
}

module.exports = { helperScript };
