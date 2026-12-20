$ErrorActionPreference='Stop'
$androidRoot=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$local=Join-Path $androidRoot '.local'
$jdk=(Get-ChildItem (Join-Path $local 'jdk') -Directory | Select-Object -First 1).FullName
$tools=(Get-ChildItem (Join-Path $local 'build-tools') -Directory | Select-Object -First 1).FullName
$platform=(Get-ChildItem (Join-Path $local 'platform') -Directory | Select-Object -First 1).FullName
$output=Join-Path $env:LOCALAPPDATA 'YgkldaqCameraSmoke'
New-Item -ItemType Directory -Force "$output/classes","$output/dex" | Out-Null
function Run($exe,$parameters){& $exe @parameters;if($LASTEXITCODE -ne 0){throw "Smoke build failed: $exe"}}
$manifest='<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="asia.ygkldaq.rider.smoke"><uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/><application android:label="Rider Camera Smoke"/><instrumentation android:name=".CameraSmoke" android:targetPackage="asia.ygkldaq.rider"/></manifest>'
[IO.File]::WriteAllText("$output/AndroidManifest.xml",$manifest)
Copy-Item -LiteralPath "$platform/android.jar" -Destination "$output/android.jar" -Force
Run "$tools/aapt2.exe" @('link','-o',"$output/base.apk",'--manifest',"$output/AndroidManifest.xml",'-I',"$output/android.jar")
Run "$jdk/bin/javac.exe" @('--release','8','-encoding','UTF-8','-classpath',"$platform/android.jar",'-d',"$output/classes","$PSScriptRoot/CameraSmoke.java")
$classes=@(Get-ChildItem "$output/classes" -Filter '*.class' -Recurse | ForEach-Object FullName)
Run "$jdk/bin/java.exe" (@('-cp',"$tools/lib/d8.jar",'com.android.tools.r8.D8','--min-api','26','--lib',"$platform/android.jar",'--output',"$output/dex")+$classes)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::Open("$output/base.apk",[IO.Compression.ZipArchiveMode]::Update)
try{[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,"$output/dex/classes.dex",'classes.dex')|Out-Null}finally{$archive.Dispose()}
Run "$tools/zipalign.exe" @('-f','4',"$output/base.apk","$output/aligned.apk")
Run "$jdk/bin/java.exe" @('-jar',"$tools/lib/apksigner.jar",'sign','--ks',"$local/rider-release.jks",'--ks-key-alias','rider','--ks-pass',"file:$local/signing-password.txt",'--out',"$output/smoke.apk","$output/aligned.apk")
Write-Output "SMOKE_APK $output/smoke.apk"
