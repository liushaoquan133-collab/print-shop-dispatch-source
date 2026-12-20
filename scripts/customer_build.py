"""Compile and package the existing customer application; no deployment side effects."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import zipfile

ROOT=Path(__file__).resolve().parent.parent
ADMIN_FILES=('index.html','rider.html','customer-orders.html','customer-orders.js','customer-orders.css')

def version_from_config(text):
    match=re.search(r"version\s*:\s*['\"](\d+\.\d+\.\d+)(?:-[^'\"]*)?['\"]",text)
    if not match:raise ValueError('Missing valid customer version')
    return match[1]

def collect_native(root):
    result={}
    for p in sorted(root.rglob('*')):
        if not p.is_file() or p.is_symlink():continue
        rel=p.relative_to(root)
        if p.name=='project.private.config.json' or any(x.startswith('.') or x in ('test','data','node_modules','__pycache__') for x in rel.parts):continue
        if p.suffix.lower() not in ('.js','.json','.wxml','.wxss','.png','.jpg','.jpeg','.svg','.md'):continue
        data=p.read_bytes()
        if p.name=='project.config.json':
            config=json.loads(data);config['appid']='touristappid';data=json.dumps(config,ensure_ascii=False,indent=2).encode('utf-8')
        result[rel.as_posix()]=data
    return result

def collect_server(root):
    result={}
    candidates=[root/'server/server.js']+list((root/'server/lib').glob('*.js'))+list((root/'server/lib').glob('*.py'))+[root/'admin'/name for name in ADMIN_FILES]
    for p in candidates:
        if p.is_file() and not p.is_symlink() and not p.name.startswith('.'):
            result['dispatch/'+p.relative_to(root).as_posix()]=p.read_bytes()
    guide=root/'customer-business.md'
    if guide.exists():result['README-客户业务版.md']=guide.read_bytes()
    return result

def write_archive(target,files):
    target.parent.mkdir(parents=True,exist_ok=True)
    manifest={name:hashlib.sha256(data).hexdigest() for name,data in files.items()}
    temporary=target.with_suffix('.zip.tmp')
    try:
        with zipfile.ZipFile(temporary,'w',zipfile.ZIP_DEFLATED) as z:
            for name,data in files.items():z.writestr(name,data)
            z.writestr('MANIFEST.sha256.json',json.dumps(manifest,ensure_ascii=False,indent=2))
        with zipfile.ZipFile(temporary) as z:
            assert set(z.namelist())==set(manifest)|{'MANIFEST.sha256.json'}
            for name,digest in manifest.items():assert hashlib.sha256(z.read(name)).hexdigest()==digest
        os.replace(temporary,target)
    finally:
        if temporary.exists():temporary.unlink()
    return {'file':str(target),'files':len(files),'sha256':hashlib.sha256(target.read_bytes()).hexdigest()}

def validate(root):
    native=root/'dispatch/customer-miniapp'
    compiler=os.environ.get('WX_DEVTOOLS_COMPILER')
    choices=[Path(compiler)] if compiler else [Path('D:/微信web开发者工具/resources/app.asar.unpacked/node_modules/wcc-exec'),Path('D:/微信web开发者工具/code/package.nw/node_modules/wcc-exec')]
    folder=next((p for p in choices if (p/'wcc.exe').is_file() and (p/'wcsc.exe').is_file()),None)
    if folder is None:raise RuntimeError('Set WX_DEVTOOLS_COMPILER to the installed wcc/wcsc directory')
    app=json.loads((native/'app.json').read_text(encoding='utf-8'))
    for page in app['pages']:
        for ext in ['.js','.json','.wxml','.wxss']:assert (native/(page+ext)).is_file(),page+ext
    for p in native.rglob('*.json'):json.loads(p.read_text(encoding='utf-8'))
    with tempfile.TemporaryDirectory(prefix='customer-build-') as temp:
        assert Path(temp).resolve().is_relative_to(Path(tempfile.gettempdir()).resolve())
        for suffix,exe in [('.wxml','wcc.exe'),('.wxss','wcsc.exe')]:
            files=list(native.rglob('*'+suffix))
            for i,p in enumerate(files):
                subprocess.run([str(folder/exe),'-o',str(Path(temp)/(str(i)+'.js')),str(p.relative_to(native))],cwd=native,check=True,capture_output=True)
            print('COMPILE',suffix,len(files))
    for p in list(native.rglob('*.js'))+list((root/'dispatch/server/lib').glob('*.js'))+[root/'dispatch/server/server.js',root/'dispatch/admin/customer-orders.js']:
        subprocess.run(['node','--check',str(p)],check=True,capture_output=True)
    print('JS/JSON validation passed')

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--package-only',action='store_true');args=parser.parse_args()
    version=version_from_config((ROOT/'dispatch/customer-miniapp/config.js').read_text(encoding='utf-8'))
    before=(collect_native(ROOT/'dispatch/customer-miniapp'),collect_server(ROOT/'dispatch'))
    if not args.package_only:validate(ROOT)
    after=(collect_native(ROOT/'dispatch/customer-miniapp'),collect_server(ROOT/'dispatch'))
    if before!=after:raise RuntimeError('Source changed during validation; retry after other work finishes')
    destination=ROOT/'发布包/客户真实后端版'
    reports=[write_archive(destination/('客户小程序-v'+version+'-真实后端版.zip'),{'customer-miniapp/'+k:v for k,v in after[0].items()}),write_archive(destination/('派单服务-v'+version+'-客户接入源码.zip'),after[1])]
    for r in reports:print(json.dumps(r,ensure_ascii=True))

if __name__=='__main__':main()
