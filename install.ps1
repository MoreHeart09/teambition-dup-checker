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

$repoOwner = 'MoreHeart09'
$repoName  = 'teambition-dup-checker'
$branch    = 'main'
$dstDir    = Join-Path $env:LOCALAPPDATA 'TeambitionDupChecker'
$tempRoot  = Join-Path ([System.IO.Path]::GetTempPath()) ("tb-dup-install-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$zipFile   = Join-Path $tempRoot 'repo.zip'
$extractDir = Join-Path $tempRoot 'extracted'

$archiveUrl = "https://github.com/$repoOwner/$repoName/archive/refs/heads/$branch.zip"
$downloadUrls = @(
    $archiveUrl,
    "https://ghfast.top/$archiveUrl",
    "https://gh-proxy.com/$archiveUrl"
)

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

function Find-BrowserExe {
    param([string]$BrowserName)
    $exeName = if ($BrowserName -eq 'chrome') { 'chrome.exe' } else { 'msedge.exe' }

    $regPaths = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exeName",
        "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exeName"
    )
    foreach ($rp in $regPaths) {
        try {
            $val = (Get-ItemProperty -Path $rp -ErrorAction SilentlyContinue).'(default)'
            if ($val -and (Test-Path $val)) { return $val }
        } catch {}
    }

    $candidates = if ($BrowserName -eq 'chrome') {
        @(
            (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
            (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
            (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
        )
    } else {
        @(
            (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
            (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
            (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\Application\msedge.exe')
        )
    }

    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) { return $c }
    }
    return $null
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

            # 校验是否为合法 ZIP（PK 文件头）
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
        Get-ChildItem -Path $dstDir -Force | Remove-Item -Recurse -Force
    }

    foreach ($entry in $extensionEntries) {
        $srcPath = Join-Path $srcExtDir $entry
        if (Test-Path $srcPath) {
            Copy-Item -Path $srcPath -Destination (Join-Path $dstDir $entry) -Recurse -Force
        }
    }

    $version = '1.0.0'
    try {
        $manifestObj = Get-Content (Join-Path $dstDir 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($manifestObj.version) { $version = $manifestObj.version }
    } catch {}

    Copy-ToClipboardSafe -Text $dstDir
    Write-Host "[Teambition 查重助手] 已部署到: $dstDir (v$version)" -ForegroundColor Green

    $chromeExe = Find-BrowserExe -BrowserName 'chrome'
    $edgeExe   = Find-BrowserExe -BrowserName 'edge'

    function Open-ExtensionsPage {
        param([string]$Browser)
        if ($Browser -eq 'chrome' -and $chromeExe) {
            Start-Process -FilePath $chromeExe -ArgumentList 'chrome://extensions/'
            return $true
        }
        if ($Browser -eq 'edge' -and $edgeExe) {
            Start-Process -FilePath $edgeExe -ArgumentList 'edge://extensions/'
            return $true
        }
        return $false
    }

    $launchedBrowser = $null
    if (Open-ExtensionsPage -Browser 'chrome') {
        $launchedBrowser = 'Chrome'
    } elseif (Open-ExtensionsPage -Browser 'edge') {
        $launchedBrowser = 'Edge'
    }

    # 弹出图形化引导窗口
    $form = New-Object System.Windows.Forms.Form
    $form.Text = "Teambition 工单查重助手 v$version - 一键安装向导"
    $form.Size = New-Object System.Drawing.Size(560, 415)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true
    $form.BackColor = [System.Drawing.Color]::White
    $form.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.5)

    $banner = New-Object System.Windows.Forms.Panel
    $banner.Location = New-Object System.Drawing.Point(0, 0)
    $banner.Size = New-Object System.Drawing.Size(560, 62)
    $banner.BackColor = [System.Drawing.Color]::FromArgb(238, 250, 242)
    $form.Controls.Add($banner)

    $bannerTitle = New-Object System.Windows.Forms.Label
    $bannerTitle.Location = New-Object System.Drawing.Point(20, 12)
    $bannerTitle.Size = New-Object System.Drawing.Size(510, 22)
    $bannerTitle.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10.5, [System.Drawing.FontStyle]::Bold)
    $bannerTitle.ForeColor = [System.Drawing.Color]::FromArgb(31, 122, 62)
    $bannerTitle.Text = if ($isUpdate) {
        "已从 GitHub 拉取并覆盖更新完成（v$version）！"
    } else {
        "已从 GitHub 下载并部署就绪，路径已自动复制到剪贴板！"
    }
    $banner.Controls.Add($bannerTitle)

    $bannerSub = New-Object System.Windows.Forms.Label
    $bannerSub.Location = New-Object System.Drawing.Point(20, 36)
    $bannerSub.Size = New-Object System.Drawing.Size(510, 20)
    $bannerSub.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 8.5)
    $bannerSub.ForeColor = [System.Drawing.Color]::FromArgb(75, 130, 95)
    $bannerSub.Text = if ($launchedBrowser) {
        "已自动为你打开 $launchedBrowser 扩展程序页面，请按下方步骤完成最后一步。"
    } else {
        "未自动检测到 Chrome/Edge，请手动在浏览器地址栏输入 chrome://extensions/ 打开扩展页。"
    }
    $banner.Controls.Add($bannerSub)

    $pathLabel = New-Object System.Windows.Forms.Label
    $pathLabel.Location = New-Object System.Drawing.Point(20, 78)
    $pathLabel.Size = New-Object System.Drawing.Size(510, 20)
    $pathLabel.ForeColor = [System.Drawing.Color]::FromArgb(89, 89, 89)
    $pathLabel.Text = '插件固定存放目录（后续升级重新运行同一条命令即可自动覆盖）：'
    $form.Controls.Add($pathLabel)

    $pathBox = New-Object System.Windows.Forms.TextBox
    $pathBox.Location = New-Object System.Drawing.Point(20, 102)
    $pathBox.Size = New-Object System.Drawing.Size(395, 28)
    $pathBox.ReadOnly = $true
    $pathBox.Text = $dstDir
    $pathBox.BackColor = [System.Drawing.Color]::FromArgb(247, 248, 250)
    $form.Controls.Add($pathBox)

    $copyBtn = New-Object System.Windows.Forms.Button
    $copyBtn.Location = New-Object System.Drawing.Point(425, 100)
    $copyBtn.Size = New-Object System.Drawing.Size(105, 28)
    $copyBtn.Text = '重新复制路径'
    $copyBtn.FlatStyle = 'System'
    $copyBtn.Add_Click({
        Copy-ToClipboardSafe -Text $dstDir
        $copyBtn.Text = '已复制！'
    })
    $form.Controls.Add($copyBtn)

    $stepsGroup = New-Object System.Windows.Forms.GroupBox
    $stepsGroup.Location = New-Object System.Drawing.Point(20, 142)
    $stepsGroup.Size = New-Object System.Drawing.Size(510, 175)
    $stepsGroup.Text = if ($isUpdate) { ' 更新生效步骤（仅需 1 步） ' } else { ' 首次安装步骤（约 10 秒） ' }
    $stepsGroup.ForeColor = [System.Drawing.Color]::FromArgb(38, 38, 38)
    $form.Controls.Add($stepsGroup)

    $stepsLabel = New-Object System.Windows.Forms.Label
    $stepsLabel.Location = New-Object System.Drawing.Point(16, 26)
    $stepsLabel.Size = New-Object System.Drawing.Size(480, 138)
    $stepsLabel.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.5)
    $stepsLabel.ForeColor = [System.Drawing.Color]::FromArgb(31, 31, 31)
    $stepsLabel.Text = if ($isUpdate) {
@"
1. 切换到刚打开的浏览器「扩展程序」页面；

2. 找到「Teambition 工单查重助手」，点击卡片右下角的【刷新按钮（↻）】；

3. 刷新你正在使用的 Teambition 页面即可生效！

（如果你之前卸载过本插件，可点「加载已解压的扩展程序」并按 Ctrl+V 粘贴上方路径重新加载。）
"@
    } else {
@"
1. 切换到刚打开的浏览器「扩展程序」页面，打开右上角【开发者模式】开关；

2. 点击左上角【加载已解压的扩展程序】（Edge 为「加载解压缩的扩展」）；

3. 在弹出的选择文件夹窗口里，点击顶部地址栏按【Ctrl + V】粘贴并回车，
   然后点击右下角【选择文件夹】；

4. 刷新 Teambition 页面，打开工单详情即可看到自动查重徽章！
"@
    }
    $stepsGroup.Controls.Add($stepsLabel)

    $openChromeBtn = New-Object System.Windows.Forms.Button
    $openChromeBtn.Location = New-Object System.Drawing.Point(20, 330)
    $openChromeBtn.Size = New-Object System.Drawing.Size(128, 32)
    $openChromeBtn.Text = '打开 Chrome 扩展页'
    $openChromeBtn.Enabled = [bool]$chromeExe
    $openChromeBtn.FlatStyle = 'System'
    $openChromeBtn.Add_Click({ Open-ExtensionsPage -Browser 'chrome' | Out-Null })
    $form.Controls.Add($openChromeBtn)

    $openEdgeBtn = New-Object System.Windows.Forms.Button
    $openEdgeBtn.Location = New-Object System.Drawing.Point(156, 330)
    $openEdgeBtn.Size = New-Object System.Drawing.Size(120, 32)
    $openEdgeBtn.Text = '打开 Edge 扩展页'
    $openEdgeBtn.Enabled = [bool]$edgeExe
    $openEdgeBtn.FlatStyle = 'System'
    $openEdgeBtn.Add_Click({ Open-ExtensionsPage -Browser 'edge' | Out-Null })
    $form.Controls.Add($openEdgeBtn)

    $openFolderBtn = New-Object System.Windows.Forms.Button
    $openFolderBtn.Location = New-Object System.Drawing.Point(284, 330)
    $openFolderBtn.Size = New-Object System.Drawing.Size(110, 32)
    $openFolderBtn.Text = '打开插件目录'
    $openFolderBtn.FlatStyle = 'System'
    $openFolderBtn.Add_Click({ Start-Process explorer.exe $dstDir })
    $form.Controls.Add($openFolderBtn)

    $okBtn = New-Object System.Windows.Forms.Button
    $okBtn.Location = New-Object System.Drawing.Point(430, 330)
    $okBtn.Size = New-Object System.Drawing.Size(100, 32)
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
