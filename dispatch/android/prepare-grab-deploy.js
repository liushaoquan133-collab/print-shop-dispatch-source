'use strict';
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'admin/rider.html'),'utf8').replace(/\r\n/g,'\n');
const newButton=html.split('\n').find(x=>x.includes('onclick="grab('));
const oldButton=`      '<button class="btn btn-primary ' + (grabbing[o.id] ? 'disabled' : '') + '" onclick="grab(\\'' + o.id + '\\')">' + (grabbing[o.id] ? '抢单中…' : '🚀 抢单') + '</button>' +`;
const edits={
 'server/server.js':[
  ["const riders = require('./lib/riders');","const riders = require('./lib/riders');\nconst dutyStore = require('./lib/rider-duty-store');"],
  ['    const r = orders.grabOrder(grabMatch[1], authz.user);',"    if (!dutyStore.get(authz.user.id).acceptingOrders) return sendJson(res, 403, { error: '请先在骑手端点击开始接单，等待后台同步成功后再抢单', code: 'RIDER_OFF_DUTY' });\n    const r = orders.grabOrder(grabMatch[1], authz.user);"],
  ['    return sendJson(res, 200, { orders: list });','    return sendJson(res, 200, { orders: list, ...dutyStore.get(authz.user.id) });']
 ],
 'admin/rider.html':[
  ['let hallOrders = [];',"let hallOrders = [];\nlet hallAccepting = false;\nfunction canGrabOrders() { return hallAccepting && window.riderNativeCanGrab !== false; }"],
  ["    const r = await api('/api/hall');","    const r = await api('/api/hall');\n    hallAccepting = r.acceptingOrders === true;"],
  [oldButton,newButton],
  ['async function grab(id) {',"async function grab(id) {\n  if (!canGrabOrders()) { alert('请先开始接单，等待后台同步成功后再抢单'); return; }"]
 ]
};
if(!newButton)throw Error('Missing button');
const script=`import pathlib,json,base64,datetime,subprocess,os,time,urllib.request,urllib.error,uuid
edits=json.loads(base64.b64decode('${Buffer.from(JSON.stringify(edits)).toString('base64')}'))
root=pathlib.Path('/www/wwwroot/yikotian-dispatch').resolve()
backup=pathlib.Path('/root/rider-duty-backups')/('grab-gate-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
planned={}; originals={}
for rel,pairs in edits.items():
 p=(root/rel).resolve()
 if root not in p.parents: raise RuntimeError('Unsafe target')
 old=p.read_text(); text=old
 for before,after in pairs:
  if text.count(before)!=1: raise RuntimeError('Anchor mismatch '+rel+' '+before[:70])
  text=text.replace(before,after,1)
 planned[p]=text; originals[p]=p.read_bytes()
backup.mkdir(parents=True,mode=0o700)
for p,raw in originals.items(): (backup/p.name).write_bytes(raw)
print('BACKUP',backup,flush=True)
try:
 for p,text in planned.items():
  temp=p.with_name(p.name+'.grab-stage');temp.write_text(text);os.chmod(temp,0o644);os.replace(temp,p)
 subprocess.run(['node','--check',str(root/'server/server.js')],check=True)
 subprocess.run(['systemctl','restart','dispatch'],check=True)
 for i in range(30):
  try:
   with urllib.request.urlopen('http://127.0.0.1:8910/api/health',timeout=3) as response: assert response.status==200
   break
  except Exception:
   if i==29: raise
   time.sleep(.3)
 print('GRAB_GATE_DEPLOYED_HEALTH_OK',flush=True)
except Exception:
 for p,raw in originals.items(): p.write_bytes(raw)
 subprocess.run(['systemctl','restart','dispatch'],check=False)
 print('ROLLED_BACK',flush=True);raise
def req(route,token='',body=None):
 headers={'Content-Type':'application/json'}
 if token: headers['Authorization']='Bearer '+token
 request=urllib.request.Request('http://127.0.0.1:8910'+route,data=None if body is None else json.dumps(body).encode(),headers=headers)
 try:
  with urllib.request.urlopen(request,timeout=10) as r: return r.status,json.load(r)
 except urllib.error.HTTPError as e: return e.code,json.load(e)
db=json.loads(pathlib.Path('/www/wwwroot/yikotian-dispatch-data/dispatch.json').read_text())
rider=next((r for r in db['riders'] if r['username']=='1234'),None)
if rider:
 code,login=req('/api/login',body={'username':rider['username'],'password':rider['password'],'role':'rider'})
 assert code==200,'Test rider login failed'
 token=login['token'];session='live-guard-'+str(uuid.uuid4())
 assert req('/api/rider/duty',token,{'event':'start','sessionId':session})[0]==200
 try:
  assert req('/api/hall',token)[1]['acceptingOrders'] is True
  assert req('/api/orders/__nonexistent_guard_probe__/grab',token,{})[0]==409
 finally: assert req('/api/rider/duty',token,{'event':'stop','sessionId':session})[0]==200
 code,hall=req('/api/hall',token);assert code==200 and hall['acceptingOrders'] is False
 code,blocked=req('/api/orders/__nonexistent_guard_probe__/grab',token,{})
 assert code==403 and blocked.get('code')=='RIDER_OFF_DUTY'
 print('LIVE_VERIFY: stopped hall readable, stopped grab 403, started gate passed, final stopped; no order created',flush=True)
else: print('LIVE_VERIFY_SKIPPED: no test rider',flush=True)
`;
fs.mkdirSync(path.join(__dirname,'build'),{recursive:true});
fs.writeFileSync(path.join(__dirname,'build/grab-deploy.py'),script);
console.log('Prepared anchored production patch, two files; no business data copy');
