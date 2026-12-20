'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const server = read('server/server.js');
const riders = read('server/lib/riders.js');
const html = read('admin/index.html').split('\n');
const cardAt = html.findIndex(line => line.includes("'<div class=\"rider-card\"><div class=\"name\">") && line.includes('r.acceptingOrders'));
if (cardAt < 0) throw new Error('Duty card not found');
const routeStart = server.indexOf('  // ---- 骑手：APP 接单状态及心跳 ----');
const routeEnd = server.indexOf('  // ---- 老板：发单 ----', routeStart);
const payload = {
  edits: {
    'server/server.js': [['  // ---- 老板：发单 ----', server.slice(routeStart, routeEnd) + '  // ---- 老板：发单 ----']],
    'server/lib/riders.js': [
      ["const finances = require('./finances');", "const finances = require('./finances');\nconst dutyStore = require('./rider-duty-store');"],
      ['    id: r.id, name: r.name, username: r.username, online: r.online, lastSeenAt: r.lastSeenAt,', '    id: r.id, name: r.name, username: r.username, online: r.online, lastSeenAt: r.lastSeenAt,\n    ...dutyStore.get(r.id),'],
      ['module.exports = { add, update, remove, isActive, list };', riders.slice(riders.indexOf('function updateDuty(')).trimEnd()],
    ],
    'admin/index.html': [[html[cardAt].replace('r.acceptingOrders', 'r.online'), html.slice(cardAt, cardAt + 3).join('\n')]],
  },
  modules: Object.fromEntries(['server/lib/rider-duty.js', 'server/lib/rider-duty-store.js'].map(file => [file, read(file)])),
};
const script = `import pathlib,json,base64,shutil,datetime,subprocess,os,time,urllib.request
payload=json.loads(base64.b64decode('${Buffer.from(JSON.stringify(payload)).toString('base64')}'))
root=pathlib.Path('/www/wwwroot/yikotian-dispatch').resolve()
backup=pathlib.Path('/root/rider-duty-backups')/datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
planned={}; originals={}
for rel,edits in payload['edits'].items():
    p=(root/rel).resolve()
    if root not in p.parents: raise RuntimeError('Unsafe target')
    old=p.read_text(); text=old
    for before,after in edits:
        if text.count(before)!=1: raise RuntimeError('Anchor mismatch: '+rel)
        text=text.replace(before,after,1)
    planned[p]=text; originals[p]=p.read_bytes()
for rel,text in payload['modules'].items():
    p=(root/rel).resolve()
    if root not in p.parents or p.exists(): raise RuntimeError('New module conflicts: '+rel)
    planned[p]=text; originals[p]=None
backup.mkdir(parents=True,mode=0o700);os.chmod(backup,0o700)
for p,raw in originals.items():
    if raw is not None: (backup/p.name).write_bytes(raw)
print('BACKUP',backup,flush=True)
try:
    for p,text in planned.items():
        temp=p.with_name(p.name+'.duty-stage')
        temp.write_text(text);os.chmod(temp,0o644);os.replace(temp,p)
    for p in planned:
        if p.suffix=='.js': subprocess.run(['node','--check',str(p)],check=True)
    subprocess.run(['systemctl','restart','dispatch'],check=True)
    for attempt in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8910/api/health',timeout=3) as r:
                if r.status==200: break
        except Exception:
            if attempt==29: raise
            time.sleep(.3)
    print('DUTY_DEPLOYED_HEALTH_OK',flush=True)
except Exception:
    for p,raw in originals.items():
        if raw is None:
            if p.exists(): shutil.move(str(p),str(backup/(p.name+'.failed')))
        else: p.write_bytes(raw)
    subprocess.run(['systemctl','restart','dispatch'],check=False)
    print('ROLLED_BACK',flush=True)
    raise
`;
fs.mkdirSync(path.join(__dirname, 'build'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'build/duty-deploy.py'), script);
console.log('Prepared deployment with', Object.keys(payload.edits).length, 'anchored edits and', Object.keys(payload.modules).length, 'new modules');
