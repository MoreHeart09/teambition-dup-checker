# Teambition 工单查重助手 - 远程一键部署/更新脚本
# 用法（PowerShell）：
#   irm https://raw.githubusercontent.com/MoreHeart09/teambition-dup-checker/main/install.ps1 | iex

$ErrorActionPreference = 'Stop'

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.Windows.Forms.Application]::EnableVisualStyles()

$repoOwner  = 'MoreHeart09'
$repoName   = 'teambition-dup-checker'
$dstDir     = Join-Path $env:LOCALAPPDATA 'TeambitionDupChecker'
$tempRoot   = Join-Path ([System.IO.Path]::GetTempPath()) ("tb-dup-install-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$zipFile    = Join-Path $tempRoot 'repo.zip'
$extractDir = Join-Path $tempRoot 'extracted'

$archiveUrl = "https://github.com/$repoOwner/$repoName/releases/latest/download/Teambition.zip"
$downloadUrls = @($archiveUrl)

$extensionEntries = @(
    'manifest.json',
    'content.js',
    'content.css',
    'popup.html',
    'popup.css',
    'popup.js',
    'icons'
)

function Show-ErrorBox {
    param([string]$Message)
    [System.Windows.Forms.MessageBox]::Show(
        $Message,
        'Teambition 工单查重助手 - 安装失败',
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
}

function Copy-ToClipboardSafe {
    param([string]$Text)
    try {
        Set-Clipboard -Value $Text
        return
    } catch {}
    try {
        [System.Windows.Forms.Clipboard]::SetText($Text)
        return
    } catch {}
    try {
        $Text | clip.exe
    } catch {}
}

Write-Host '[Teambition 查重助手] 正在从 GitHub 下载最新版本...' -ForegroundColor Cyan

New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$downloaded = $false
$lastErr = ''

try {
    foreach ($url in $downloadUrls) {
        try {
            Write-Host "  尝试下载: $url" -ForegroundColor Gray
            if (Test-Path $zipFile) { Remove-Item -Force $zipFile }
            Invoke-WebRequest -Uri $url -OutFile $zipFile -UseBasicParsing -TimeoutSec 20

            $bytes = [System.IO.File]::ReadAllBytes($zipFile)
            if ($bytes.Length -lt 100 -or $bytes[0] -ne 0x50 -or $bytes[1] -ne 0x4B) {
                throw '下载内容不是有效的 ZIP 文件'
            }
            $downloaded = $true
            break
        } catch {
            $lastErr = $_.Exception.Message
        }
    }

    if (-not $downloaded) {
        Show-ErrorBox "无法从 GitHub 下载插件文件，请检查网络连接或代理后重试。`n`n最后错误：$lastErr"
        return
    }

    Write-Host '[Teambition 查重助手] 下载完成，正在解压部署...' -ForegroundColor Cyan
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zipFile, $extractDir)

    $manifestFile = Get-ChildItem -Path $extractDir -Filter 'manifest.json' -Recurse | Select-Object -First 1
    if (-not $manifestFile) {
        Show-ErrorBox '下载的压缩包中未找到 manifest.json，安装已中止。'
        return
    }
    $srcExtDir = $manifestFile.Directory.FullName

    $isUpdate = Test-Path (Join-Path $dstDir 'manifest.json')
    if (-not (Test-Path $dstDir)) {
        New-Item -ItemType Directory -Path $dstDir -Force | Out-Null
    } else {
        if (-not $isUpdate) { throw '目标目录已存在且没有插件清单，已停止。' }
        $backup = $dstDir + '.backup-' + [guid]::NewGuid().ToString('N')
        Copy-Item -LiteralPath $dstDir -Destination $backup -Recurse
    }

    foreach ($entry in $extensionEntries) {
        $srcPath = Join-Path $srcExtDir $entry
        if (Test-Path $srcPath) {
            Copy-Item -LiteralPath $srcPath -Destination $dstDir -Recurse -Force
        }
    }

    $version = '1.0.0'
    try {
        $manifestObj = Get-Content (Join-Path $dstDir 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($manifestObj.version) { $version = $manifestObj.version }
    } catch {}

    Copy-ToClipboardSafe -Text $dstDir
    Write-Host "[Teambition 查重助手] 已部署到: $dstDir (v$version)" -ForegroundColor Green

    # 弹出图形化引导窗口
    $form = New-Object System.Windows.Forms.Form
    $form.Text = "Teambition 工单查重助手 v$version - 安装向导"
    $form.Size = New-Object System.Drawing.Size(580, 460)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true
    $form.BackColor = [System.Drawing.Color]::White
    $form.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.5)

    $banner = New-Object System.Windows.Forms.Panel
    $banner.Location = New-Object System.Drawing.Point(0, 0)
    $banner.Size = New-Object System.Drawing.Size(580, 62)
    $banner.BackColor = [System.Drawing.Color]::FromArgb(238, 250, 242)
    $form.Controls.Add($banner)

    $bannerTitle = New-Object System.Windows.Forms.Label
    $bannerTitle.Location = New-Object System.Drawing.Point(20, 12)
    $bannerTitle.Size = New-Object System.Drawing.Size(530, 22)
    $bannerTitle.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10.5, [System.Drawing.FontStyle]::Bold)
    $bannerTitle.ForeColor = [System.Drawing.Color]::FromArgb(31, 122, 62)
    $bannerTitle.Text = if ($isUpdate) {
        "已从 GitHub 拉取最新代码并更新就绪（v$version）！"
    } else {
        "已从 GitHub 下载并部署就绪（v$version），路径已复制到剪贴板！"
    }
    $banner.Controls.Add($bannerTitle)

    $bannerSub = New-Object System.Windows.Forms.Label
    $bannerSub.Location = New-Object System.Drawing.Point(20, 36)
    $bannerSub.Size = New-Object System.Drawing.Size(530, 20)
    $bannerSub.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 8.5)
    $bannerSub.ForeColor = [System.Drawing.Color]::FromArgb(75, 130, 95)
    $bannerSub.Text = '注：Chrome 禁止外部脚本直连 chrome:// 页面，请按下方 10 秒步骤拖入或粘贴目录即可。'
    $banner.Controls.Add($bannerSub)

    $pathLabel = New-Object System.Windows.Forms.Label
    $pathLabel.Location = New-Object System.Drawing.Point(20, 76)
    $pathLabel.Size = New-Object System.Drawing.Size(530, 20)
    $pathLabel.ForeColor = [System.Drawing.Color]::FromArgb(89, 89, 89)
    $pathLabel.Text = '插件固定存放目录（已自动复制，后续升级跑同一条命令自动覆盖）：'
    $form.Controls.Add($pathLabel)

    $pathBox = New-Object System.Windows.Forms.TextBox
    $pathBox.Location = New-Object System.Drawing.Point(20, 100)
    $pathBox.Size = New-Object System.Drawing.Size(420, 28)
    $pathBox.ReadOnly = $true
    $pathBox.Text = $dstDir
    $pathBox.BackColor = [System.Drawing.Color]::FromArgb(247, 248, 250)
    $form.Controls.Add($pathBox)

    $copyPathBtn = New-Object System.Windows.Forms.Button
    $copyPathBtn.Location = New-Object System.Drawing.Point(448, 98)
    $copyPathBtn.Size = New-Object System.Drawing.Size(102, 28)
    $copyPathBtn.Text = '复制插件路径'
    $copyPathBtn.FlatStyle = 'System'
    $copyPathBtn.Add_Click({
        Copy-ToClipboardSafe -Text $dstDir
        $copyPathBtn.Text = '已复制路径!'
        $copyExtUrlBtn.Text = '复制扩展页网址'
    })
    $form.Controls.Add($copyPathBtn)

    $stepsGroup = New-Object System.Windows.Forms.GroupBox
    $stepsGroup.Location = New-Object System.Drawing.Point(20, 140)
    $stepsGroup.Size = New-Object System.Drawing.Size(530, 215)
    $stepsGroup.Text = ' 添加到 Chrome / Edge（首次安装 & 升级指南） '
    $stepsGroup.ForeColor = [System.Drawing.Color]::FromArgb(38, 38, 38)
    $form.Controls.Add($stepsGroup)

    $stepsLabel = New-Object System.Windows.Forms.Label
    $stepsLabel.Location = New-Object System.Drawing.Point(16, 26)
    $stepsLabel.Size = New-Object System.Drawing.Size(500, 178)
    $stepsLabel.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.2)
    $stepsLabel.ForeColor = [System.Drawing.Color]::FromArgb(31, 31, 31)
    $stepsLabel.Text = @"
【首次安装】
1. 打开 Chrome 地址栏输入 chrome://extensions 回车（或点右上角 ⋮ → 扩展程序 → 管理扩展程序），打开右上角【开发者模式】；
2. 方式 A（最懒）：点下方【定位插件文件夹】，把选中的 TeambitionDupChecker 文件夹直接拖进 Chrome 扩展页空白处松手，即装好！
3. 方式 B：点扩展页左上角【加载已解压的扩展程序】→ 地址栏 Ctrl+V 粘贴路径回车 → 点【选择文件夹】；
4. 刷新 Teambition 页面即可生效。

【已安装过的升级】
只需在扩展页找到「Teambition 工单查重助手」，点击卡片右下角刷新按钮（↻）即可！
"@
    $stepsGroup.Controls.Add($stepsLabel)

    $selectFolderBtn = New-Object System.Windows.Forms.Button
    $selectFolderBtn.Location = New-Object System.Drawing.Point(20, 370)
    $selectFolderBtn.Size = New-Object System.Drawing.Size(160, 34)
    $selectFolderBtn.Text = '定位插件文件夹（可直拖）'
    $selectFolderBtn.FlatStyle = 'System'
    $selectFolderBtn.Add_Click({
        Start-Process explorer.exe -ArgumentList "/select,`"$dstDir`""
    })
    $form.Controls.Add($selectFolderBtn)

    $copyExtUrlBtn = New-Object System.Windows.Forms.Button
    $copyExtUrlBtn.Location = New-Object System.Drawing.Point(190, 370)
    $copyExtUrlBtn.Size = New-Object System.Drawing.Size(145, 34)
    $copyExtUrlBtn.Text = '复制扩展页网址'
    $copyExtUrlBtn.FlatStyle = 'System'
    $copyExtUrlBtn.Add_Click({
        Copy-ToClipboardSafe -Text 'chrome://extensions/'
        $copyExtUrlBtn.Text = '已复制网址!'
        $copyPathBtn.Text = '复制插件路径'
    })
    $form.Controls.Add($copyExtUrlBtn)

    $okBtn = New-Object System.Windows.Forms.Button
    $okBtn.Location = New-Object System.Drawing.Point(450, 370)
    $okBtn.Size = New-Object System.Drawing.Size(100, 34)
    $okBtn.Text = '我知道了'
    $okBtn.FlatStyle = 'System'
    $okBtn.DialogResult = [System.Windows.Forms.DialogResult]::OK
    $form.AcceptButton = $okBtn
    $form.Controls.Add($okBtn)

    $form.Add_Shown({ $form.Activate() })
    [void]$form.ShowDialog()
} finally {
    if (Test-Path $tempRoot) {
        Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
