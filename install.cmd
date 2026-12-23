@echo off
setlocal
chcp 65001 >nul
powershell.exe -NoProfile -Command ^
 "$ErrorActionPreference='Stop'; $repo='MoreHeart09/teambition-dup-checker'; $tag='latest'; $sha='';" ^
 "$dest=Join-Path $env:LOCALAPPDATA 'TeambitionDupChecker'; $stage=$dest+'.stage-'+[guid]::NewGuid().ToString('N'); $backup=$dest+'.backup-'+[guid]::NewGuid().ToString('N');" ^
 "try {" ^
 "  Add-Type -AssemblyName System.IO.Compression.FileSystem; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
 "  Write-Host ('正在从 GitHub 下载工单助手  '+$repo) -ForegroundColor Cyan;" ^
 "  $base='https://github.com/'+$repo+'/releases/'; if($tag -eq 'latest'){ $base+='latest/download/' }else{ $base+='download/'+$tag+'/' }; $url=$base+'Teambition.zip';" ^
 "  $zip=$stage+'.zip'; Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $zip -TimeoutSec 60;" ^
 "  $algo=[Security.Cryptography.SHA256]::Create(); try { $actual=[BitConverter]::ToString($algo.ComputeHash([IO.File]::ReadAllBytes($zip))).Replace('-','') } finally { $algo.Dispose() }; if($sha -and $actual -ne $sha){ throw '安装包校验失败，已停止。' }; $archive=[IO.Compression.ZipFile]::OpenRead($zip);" ^
 "  try {" ^
 "    $root='';" ^
 "    New-Item -ItemType Directory -Path (Join-Path $stage 'icons') | Out-Null;" ^
 "    foreach($file in @('manifest.json','content.js','content.css','popup.html','popup.css','popup.js','icons/icon16.png','icons/icon48.png','icons/icon128.png')) {" ^
 "      $entry=$archive.GetEntry($root+$file); if(!$entry -or !$entry.Length){throw ('缺少文件  '+$file)};" ^
 "      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $stage $file));" ^
 "    }" ^
 "  } finally { $archive.Dispose() };" ^
 "  $manifest=Get-Content -LiteralPath (Join-Path $stage 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json;" ^
 "  if($manifest.manifest_version -ne 3 -or $manifest.name -ne 'Teambition 工单助手' -or ($tag -ne 'latest' -and ('v'+$manifest.version) -ne $tag)){throw '安装包版本不匹配。'};" ^
 "  $update=Test-Path -LiteralPath $dest;" ^
 "  if($update){" ^
 "    $old=Get-Content -LiteralPath (Join-Path $dest 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json;" ^
 "    if($old.name -notin @('Teambition 工单查重助手','Teambition 工单助手')){throw '已有目录不匹配，已停止。'}; if([version]$old.version -gt [version]$manifest.version){if((Read-Host ('回退到 v'+$manifest.version+'？输入 YES 确认')) -cne 'YES'){throw '已取消回退'}};" ^
 "    [IO.Directory]::Move($dest,$backup); Write-Host ('旧版备份  '+$backup);" ^
 "  };" ^
 "  try { [IO.Directory]::Move($stage,$dest) } catch { if($update){[IO.Directory]::Move($backup,$dest)}; throw };" ^
 "  Write-Host ('插件文件已就绪  v'+$manifest.version+'  '+$dest) -ForegroundColor Green;" ^
 "  try { Set-Clipboard -Value $dest; Write-Host '目录已复制到剪贴板。' } catch { Write-Host '请手动复制上面的目录。' };" ^
 "  Write-Host '在 Chrome 地址栏输入 chrome://extensions/ 并回车。' -ForegroundColor Cyan;" ^
 "  Write-Host '首次使用：开启开发者模式，点击 加载已解压的扩展程序，粘贴目录并选择。';" ^
 "  Write-Host '已从此目录加载：点击工单助手卡片上的重新加载按钮。最后刷新工单页。';" ^
 "} catch { Write-Host $_.Exception.Message -ForegroundColor Red; exit 1 } finally {" ^
 "  if($zip -and (Test-Path -LiteralPath $zip)){Remove-Item -LiteralPath $zip -Force};" ^
 "  if((Test-Path -LiteralPath $stage) -and ([IO.Path]::GetFullPath($stage).StartsWith($dest+'.stage-'))){Remove-Item -LiteralPath $stage -Force -Recurse}" ^
 "}"
set "result=%errorlevel%"
pause
exit /b %result%
