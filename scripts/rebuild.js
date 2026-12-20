'use strict';

/**
 * 打印店送单系统 · 一键重新打包脚本
 * 用法：node scripts/rebuild.js   （或双击 重新打包.bat）
 * 产物：发布包/打印店送单系统.exe 与 发布包/打印店送单系统-绿色版.zip
 * 依赖：本机 Node.js + 网络（首次运行会通过 npx 下载 esbuild / postject）
 */

var execSync = require('child_process').execSync;
var spawn = require('child_process').spawn;
var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var OUT = path.join(ROOT, '发布包');
var FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
var NL = String.fromCharCode(10);

function log(msg) { console.log('[打包] ' + msg); }
function sh(cmd) {
  log('执行: ' + cmd);
  execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
}
function mb(p) { return (fs.statSync(p).size / 1048576).toFixed(1) + ' MB'; }

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.readdirSync(src).forEach(function (name) {
    var s = path.join(src, name);
    var d = path.join(dest, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  });
}

function genEmbedded() {
  log('1/6 生成内置页面副本 server/embedded_public.js');
  var pubDir = path.join(ROOT, 'public');
  var lines = ['// 由打包脚本自动生成：public/ 文件内容的内存副本（单文件 exe 用）', 'module.exports = {'];
  fs.readdirSync(pubDir).forEach(function (f) {
    if (!fs.statSync(path.join(pubDir, f)).isFile()) return;
    lines.push('  ' + JSON.stringify(f) + ': ' + JSON.stringify(fs.readFileSync(path.join(pubDir, f), 'utf8')) + ',');
  });
  lines.push('};');
  fs.writeFileSync(path.join(ROOT, 'server', 'embedded_public.js'), lines.join(NL));
}

function stepBundle() {
  log('2/6 esbuild 打包（首次会自动下载 esbuild）');
  sh('npx --yes esbuild@0.24.2 server/server.js --bundle --platform=node --format=cjs --outfile=sea-bundle.cjs');
}

function stepBlob() {
  log('3/6 生成 SEA 注入包');
  fs.writeFileSync(path.join(ROOT, 'sea-config.json'), JSON.stringify({
    main: 'sea-bundle.cjs',
    output: 'sea-prep.blob',
    disableExperimentalSEAWarning: true
  }));
  sh('node --experimental-sea-config sea-config.json');
}

function stepExe() {
  log('4/6 复制 node.exe 作为 exe 底座');
  fs.mkdirSync(OUT, { recursive: true });
  var base = fs.realpathSync(process.execPath);
  fs.copyFileSync(base, path.join(OUT, '打印店送单系统.exe'));
  log('5/6 注入 blob（首次会自动下载 postject）');
  sh('npx --yes postject "' + path.join(OUT, '打印店送单系统.exe') + '" NODE_SEA_BLOB sea-prep.blob --sentinel-fuse ' + FUSE);
}

function stepGreen() {
  log('6/6 制作绿色版');
  var pack = path.join(OUT, '打印店送单系统');
  fs.rmSync(pack, { recursive: true, force: true });
  fs.mkdirSync(path.join(pack, 'data'), { recursive: true });
  copyDir(path.join(ROOT, 'server'), path.join(pack, 'server'));
  copyDir(path.join(ROOT, 'public'), path.join(pack, 'public'));
  ['package.json', 'README.md', '启动打印店配送系统.bat', '启动打印店配送系统(穿透版).bat'].forEach(function (f) {
    fs.copyFileSync(path.join(ROOT, f), path.join(pack, f));
  });
  fs.copyFileSync(fs.realpathSync(process.execPath), path.join(pack, 'node.exe'));
  var bat = fs.readFileSync(path.join(ROOT, '启动打印店配送系统.bat'), 'utf8');
  bat = bat.split('node --version').join('"%~dp0node.exe" --version');
  bat = bat.split('node server/server.js').join('"%~dp0node.exe" server/server.js');
  fs.writeFileSync(path.join(pack, '启动打印店配送系统.bat'), bat);
  var batPub = fs.readFileSync(path.join(ROOT, '启动打印店配送系统(穿透版).bat'), 'utf8');
  batPub = batPub.split('node --version').join('"%~dp0node.exe" --version');
  batPub = batPub.split('node server/server.js').join('"%~dp0node.exe" server/server.js');
  fs.writeFileSync(path.join(pack, '启动打印店配送系统(穿透版).bat'), batPub);
  var zipPath = path.join(OUT, '打印店送单系统-绿色版.zip');
  fs.rmSync(zipPath, { force: true });
  sh('tar -a -c -f "' + zipPath + '" -C "' + OUT + '" 打印店送单系统');
  return zipPath;
}

function selfTest(exePath) {
  return new Promise(function (resolve) {
    log('自检：用 9900 端口临时启动 exe 验证');
    var child = spawn(exePath, [], {
      env: Object.assign({}, process.env, { PORT: '9900' }),
      stdio: 'ignore',
      windowsHide: true
    });
    var done = false;
    function finish(ok, msg) {
      if (done) return;
      done = true;
      try { child.kill(); } catch (e) { /* ignore */ }
      console.log(ok ? '  ✓ 自检通过：' + msg : '  ✗ 自检失败：' + msg);
      resolve(ok);
    }
    var timer = setTimeout(function () { finish(false, '启动超时（8 秒）'); }, 8000);
    child.on('error', function (e) { clearTimeout(timer); finish(false, e.message); });
    child.on('exit', function (code) { clearTimeout(timer); finish(false, '进程提前退出，代码 ' + code); });
    setTimeout(function () {
      var req = http.get({ host: '127.0.0.1', port: 9900, path: '/api/health', timeout: 3000 }, function (res) {
        var body = '';
        res.on('data', function (d) { body += d; });
        res.on('end', function () {
          clearTimeout(timer);
          finish(res.statusCode === 200 && body.indexOf('"ok":true') >= 0, '健康检查 200，返回 ' + body.length + ' 字节');
        });
      });
      req.on('error', function () { clearTimeout(timer); finish(false, '健康检查连接失败'); });
    }, 2000);
  });
}

async function main() {
  try {
    console.log('================================================');
    console.log('  打印店送单系统 · 重新打包');
    console.log('================================================');
    genEmbedded();
    stepBundle();
    stepBlob();
    stepExe();
    var zipPath = stepGreen();
    var ok = await selfTest(path.join(OUT, '打印店送单系统.exe'));
    ['sea-bundle.cjs', 'sea-prep.blob', 'sea-config.json'].forEach(function (f) {
      fs.rmSync(path.join(ROOT, f), { force: true });
    });
    console.log('------------------------------------------------');
    if (ok) {
      console.log('打包成功！产物：');
      console.log('  打印店送单系统.exe         ' + mb(path.join(OUT, '打印店送单系统.exe')));
      console.log('  打印店送单系统-绿色版.zip   ' + mb(zipPath));
      console.log('  位置：发布包 文件夹');
    } else {
      console.log('打包完成，但自检未通过，请人工检查 exe 能否启动。');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error('打包失败：' + e.message);
    process.exitCode = 1;
  }
}

main();
