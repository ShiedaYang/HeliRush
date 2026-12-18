'use strict';
const fs = require('node:fs');
const path = require('node:path');
const [directory, output] = process.argv.slice(2);
const read = file => fs.readFileSync(path.join(directory, file), 'utf8');
const script = source => '<script>' + source.replace(/<\/script/gi, '<\\/script') + '</script>';
const icon = fs.readFileSync(path.join(directory, 'assets/icon.svg')).toString('base64');
const license = read('vendor/THREE-LICENSE.txt') + '\n' + read('vendor/three.min.js.LEGAL.txt');
const diagnostics = read('tools/audio-check.html')
  .replace(/<script src="\.\.\/assets\/audio\/samples\.js[^"]*"><\/script>/, '<script>window.RRAudioSamples=__SAMPLES__;</script>')
  .replace(/<script src="\.\.\/src\/audio\.js[^"]*"><\/script>/, () => script(read('src/audio.js')))
  .replace(/<a href="\.\.\/index\.html">.*?<\/a>/, '<p>关闭此窗口即可返回游戏。</p>');
const html = read('index.html')
  .replace('href="./index.html"', 'href=""')
  .replace('href="assets/icon.svg"', 'href="data:image/svg+xml;base64,' + icon + '"')
  .replace(/<link rel="stylesheet" href="styles\.css[^"]*">/, () => '<style>' + read('styles.css') + '</style>')
  .replace(/<script src="([^"?]+)(?:\?[^"]*)?"><\/script>/g, (_, file) => script(read(file)))
  .replace('href="tools/audio-check.html"', 'id="audio-diagnostics" href="#audio-check"')
  .replace('</body>', () => '<!--\n' + license + '\n-->\n' + script(
    '(() => {\n' +
    '  const diagnostics = ' + JSON.stringify(diagnostics) + ';\n' +
    '  const content = diagnostics.replace("__SAMPLES__", () => JSON.stringify(window.RRAudioSamples));\n' +
    '  document.getElementById("audio-diagnostics").href = URL.createObjectURL(new Blob([content], {type:"text/html;charset=utf-8"}));\n' +
    '})();'
  ) + '\n</body>');
if (/<script src=|<link rel="stylesheet"/.test(html.replace(/<script>[\s\S]*?<\/script>/gi, ''))) {
  throw new Error('The standalone game still references an external dependency.');
}
fs.writeFileSync(output, html, {flag: 'wx'});
