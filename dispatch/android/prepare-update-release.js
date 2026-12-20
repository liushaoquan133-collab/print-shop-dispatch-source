'use strict';
// Run after build.ps1. Generates an audited static-release payload, not credentials.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const project=path.join(__dirname,'../..');
const xml=fs.readFileSync(path.join(__dirname,'AndroidManifest.xml'),'utf8');
const versionName=xml.match(/android:versionName="([0-9]+\.[0-9]+\.[0-9]+)"/)[1];
const versionCode=Number(xml.match(/android:versionCode="([0-9]+)"/)[1]);
const apk=fs.readFileSync(path.join(project,'发布包/安卓骑手',`派单骑手-v${versionName}.apk`));
const metadata={packageName:'asia.ygkldaq.rider',versionCode,versionName,
 downloadUrl:`https://ygkldaq.asia/downloads/rider/rider-v${versionName}.apk`,
 sha256:crypto.createHash('sha256').update(apk).digest('hex'),size:apk.length,
 notes:'新增自动检查版本更新，可在“我的”手动检查。保留开始/停止接单限制、直接拍照和文件上传。更新可稍后处理，不强制退出或停止配送。'};
const output=path.join(__dirname,'build/update-release');fs.mkdirSync(output,{recursive:true});
fs.writeFileSync(path.join(output,'latest.json'),JSON.stringify(metadata,null,2)+'\n');
const payload=Buffer.from(JSON.stringify({metadata,apk:apk.toString('base64')}));
const compressed=zlib.deflateSync(payload).toString('base64');
let parts=[];for(let i=0;i<compressed.length;i+=5000)parts.push(compressed.slice(i,i+5000));
fs.writeFileSync(path.join(output,'transfer-parts.json'),JSON.stringify(parts));
const publish=`import pathlib,base64,zlib,json,hashlib,datetime,os,urllib.request
stage=pathlib.Path('/root/rider-update-release.b64')
payload=json.loads(zlib.decompress(base64.b64decode(stage.read_text())))
m=payload['metadata']; raw=base64.b64decode(payload['apk'])
assert m['packageName']=='asia.ygkldaq.rider'
assert hashlib.sha256(raw).hexdigest()==m['sha256'] and len(raw)==m['size']
name='rider-v'+m['versionName']+'.apk'
assert m['downloadUrl']=='https://ygkldaq.asia/downloads/rider/'+name
root=pathlib.Path('/www/wwwroot/yikotian-dispatch/admin/downloads/rider')
root.mkdir(parents=True,exist_ok=True,mode=0o755)
latest=root/'latest.json'; apk=root/name
if latest.exists():
 old=json.loads(latest.read_text());assert old['versionCode']<=m['versionCode'],'Cannot downgrade published release'
 backup=pathlib.Path('/root/rider-update-backups')/datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
 backup.mkdir(parents=True,mode=0o700);(backup/'latest.json').write_bytes(latest.read_bytes());print('METADATA_BACKUP',backup)
if apk.exists(): assert hashlib.sha256(apk.read_bytes()).hexdigest()==m['sha256'],'Immutable release conflict'
else:
 temp=apk.with_suffix('.apk.stage');temp.write_bytes(raw);os.chmod(temp,0o644);os.replace(temp,apk)
with urllib.request.urlopen('http://127.0.0.1:8910/downloads/rider/'+name,timeout=10) as r: assert hashlib.sha256(r.read()).hexdigest()==m['sha256']
temp=root/'latest.json.stage';temp.write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\\n');os.chmod(temp,0o644);os.replace(temp,latest)
with urllib.request.urlopen('https://ygkldaq.asia/downloads/rider/latest.json?verify='+str(m['versionCode']),timeout=10) as r: assert json.load(r)['sha256']==m['sha256']
with urllib.request.urlopen(m['downloadUrl'],timeout=10) as r: assert hashlib.sha256(r.read()).hexdigest()==m['sha256']
print('RIDER_UPDATE_PUBLISHED',m['versionName'],m['versionCode'],m['size'])
print('PUBLIC_MANIFEST_OK PUBLIC_APK_SHA256_OK NO_SERVICE_RESTART')
stage.unlink()
`;
fs.writeFileSync(path.join(output,'publish.py'),publish);
console.log(JSON.stringify({versionName,versionCode,sha256:metadata.sha256,bytes:apk.length,transferParts:parts.length}));
