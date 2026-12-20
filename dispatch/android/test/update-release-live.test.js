'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
(async()=>{
 const local=JSON.parse(fs.readFileSync(path.join(__dirname,'../build/update-release/latest.json'),'utf8'));
 const response=await fetch('https://ygkldaq.asia/downloads/rider/latest.json?t='+Date.now(),{signal:AbortSignal.timeout(15000)});
 assert.equal(response.status,200);
 const release=await response.json();
 assert.equal(release.packageName,'asia.ygkldaq.rider');assert.equal(release.versionCode,local.versionCode);assert.equal(release.sha256,local.sha256);
 assert.match(release.downloadUrl,/^https:\/\/ygkldaq\.asia\/downloads\/rider\/rider-v[0-9]+\.[0-9]+\.[0-9]+\.apk$/);
 const apkResponse=await fetch(release.downloadUrl,{signal:AbortSignal.timeout(15000)});assert.equal(apkResponse.status,200);
 const apk=Buffer.from(await apkResponse.arrayBuffer());assert.equal(apk.length,local.size);
 assert.equal(crypto.createHash('sha256').update(apk).digest('hex'),local.sha256);
 console.log('PASS: public HTTPS manifest, installed package identity, release version, APK size and SHA256 match local signed release');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
