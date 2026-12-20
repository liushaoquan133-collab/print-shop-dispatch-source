$ErrorActionPreference = 'Stop'
$local = Join-Path $PSScriptRoot '.local'
$jdk = (Get-ChildItem -LiteralPath (Join-Path $local 'jdk') -Directory | Select-Object -First 1).FullName
$tools = (Get-ChildItem -LiteralPath (Join-Path $local 'build-tools') -Directory | Select-Object -First 1).FullName
$platform = (Get-ChildItem -LiteralPath (Join-Path $local 'platform') -Directory | Select-Object -First 1).FullName
$androidJar = Join-Path $platform 'android.jar'
$output = Join-Path $env:LOCALAPPDATA 'YgkldaqRiderBuild'
$release = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '发布包\安卓骑手'
foreach ($directory in @($output, "$output\generated", "$output\classes", "$output\dex", "$output\test", $release)) { New-Item -ItemType Directory -Force -Path $directory | Out-Null }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'res') -Destination $output -Recurse -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'AndroidManifest.xml') -Destination "$output\AndroidManifest.xml" -Force
function Run-Tool($exe, $toolArgs) {
    & $exe @toolArgs
    if ($LASTEXITCODE -ne 0) { throw "Tool failed with exit code $LASTEXITCODE : $exe" }
}
Copy-Item -LiteralPath $androidJar -Destination "$output\android.jar" -Force
Run-Tool (Join-Path $tools 'aapt2.exe') @('compile', '--dir', "$output\res", '-o', "$output\resources.zip")
Run-Tool (Join-Path $tools 'aapt2.exe') @('link', '-o', "$output\unsigned.apk", '--manifest', "$output\AndroidManifest.xml", '-I', "$output\android.jar", '--java', "$output\generated", "$output\resources.zip")
$sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src'), "$output\generated" -Filter '*.java' -Recurse | ForEach-Object FullName)
Run-Tool (Join-Path $jdk 'bin\javac.exe') (@('-encoding','UTF-8','--release','8','-classpath',$androidJar,'-d',"$output\classes") + $sources)
$classes = @(Get-ChildItem -LiteralPath "$output\classes" -Filter '*.class' -Recurse | ForEach-Object FullName)
Run-Tool (Join-Path $jdk 'bin\java.exe') (@('-cp',(Join-Path $tools 'lib\d8.jar'),'com.android.tools.r8.D8','--min-api','26','--lib',$androidJar,'--output',"$output\dex") + $classes)
Copy-Item -LiteralPath "$output\unsigned.apk" -Destination "$output\with-dex.apk" -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$apkZip = [System.IO.Compression.ZipFile]::Open("$output\with-dex.apk", [System.IO.Compression.ZipArchiveMode]::Update)
try { [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apkZip, "$output\dex\classes.dex", 'classes.dex') | Out-Null } finally { $apkZip.Dispose() }
Run-Tool (Join-Path $tools 'zipalign.exe') @('-f','-p','4',"$output\with-dex.apk","$output\aligned.apk")
$key = Join-Path $local 'rider-release.jks'
$passFile = Join-Path $local 'signing-password.txt'
if (-not (Test-Path -LiteralPath $key)) {
    if (-not (Test-Path -LiteralPath $passFile)) {
        $random = New-Object byte[] 32
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($random); $rng.Dispose()
        [IO.File]::WriteAllText($passFile, [Convert]::ToBase64String($random))
    }
    Run-Tool (Join-Path $jdk 'bin\keytool.exe') @('-genkeypair','-keystore',$key,'-storepass:file',$passFile,'-keypass:file',$passFile,'-alias','rider','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=Dispatch Rider, O=Ygkldaq','-noprompt')
}
[xml]$manifestInfo = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'AndroidManifest.xml') -Raw
$version = $manifestInfo.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
$apkPath = Join-Path $release ("派单骑手-v" + $version + '.apk')
Run-Tool (Join-Path $jdk 'bin\java.exe') @('-jar',(Join-Path $tools 'lib\apksigner.jar'),'sign','--ks',$key,'--ks-key-alias','rider','--ks-pass',"file:$passFile",'--out',$apkPath,"$output\aligned.apk")
Run-Tool (Join-Path $jdk 'bin\java.exe') @('-jar',(Join-Path $tools 'lib\apksigner.jar'),'verify','--verbose',$apkPath)
Copy-Item -LiteralPath $apkPath -Destination "$output\rider.apk" -Force
Run-Tool (Join-Path $tools 'aapt2.exe') @('dump','badging',"$output\rider.apk")
Run-Tool (Join-Path $jdk 'bin\javac.exe') @('-encoding','UTF-8','-d',"$output\test",(Join-Path $PSScriptRoot 'src\asia\ygkldaq\rider\OrderTracker.java'),(Join-Path $PSScriptRoot 'test\OrderTrackerTest.java'))
Run-Tool (Join-Path $jdk 'bin\java.exe') @('-cp',"$output\test",'asia.ygkldaq.rider.OrderTrackerTest')
Run-Tool (Join-Path $jdk 'bin\javac.exe') @('-encoding','UTF-8','-d',"$output\test",(Join-Path $PSScriptRoot 'src\asia\ygkldaq\rider\SyncStatus.java'),(Join-Path $PSScriptRoot 'src\asia\ygkldaq\rider\StopReportPolicy.java'),(Join-Path $PSScriptRoot 'test\SyncStatusTest.java'))
Run-Tool (Join-Path $jdk 'bin\java.exe') @('-cp',"$output\test",'asia.ygkldaq.rider.SyncStatusTest')
Get-FileHash -LiteralPath $apkPath -Algorithm SHA256
Run-Tool (Join-Path $jdk 'bin\javac.exe') @('-encoding','UTF-8','-d',"$output\test",(Join-Path $PSScriptRoot 'src\asia\ygkldaq\rider\CaptureFiles.java'),(Join-Path $PSScriptRoot 'test\CaptureFilesTest.java'))
Run-Tool (Join-Path $jdk 'bin\java.exe') @('-cp',"$output\test",'asia.ygkldaq.rider.CaptureFilesTest')
Write-Output "APK_READY $apkPath"
Run-Tool (Join-Path $jdk 'bin\javac.exe') @('-encoding','UTF-8','-d',"$output\test",(Join-Path $PSScriptRoot 'src\asia\ygkldaq\rider\UpdatePolicy.java'),(Join-Path $PSScriptRoot 'test\UpdatePolicyTest.java'))
Run-Tool (Join-Path $jdk 'bin\java.exe') @('-cp',"$output\test",'asia.ygkldaq.rider.UpdatePolicyTest')
