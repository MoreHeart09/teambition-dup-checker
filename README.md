# Teambition 工单查重助手（Chrome / Edge 插件）

在任意 Teambition 项目的工单详情页中，针对指定的自定义字段（默认：`超管账号`、`超管邮箱`）自动在当前项目内原地查重，支持点击徽章弹出悬浮列表并一键新标签页打开重复工单。

## Windows 一键安装 / 升级（推荐）

### 方式一：按 `Win + R` 直接粘贴运行
```bat
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/MoreHeart09/teambition-dup-checker/main/install.ps1 | iex"
```

### 方式二：在 PowerShell 中运行
```powershell
irm https://raw.githubusercontent.com/MoreHeart09/teambition-dup-checker/main/install.ps1 | iex
```

> 如国内网络直连 `raw.githubusercontent.com` 较慢，可使用镜像命令：
> ```powershell
> irm https://ghfast.top/https://raw.githubusercontent.com/MoreHeart09/teambition-dup-checker/main/install.ps1 | iex
> ```

运行后会自动完成：
1. 从 GitHub 拉取最新版插件并部署到系统固定目录 `%LOCALAPPDATA%\TeambitionDupChecker`（防误删）
2. 自动把安装路径复制到剪贴板，弹出图形化安装向导
3. 打开 Chrome 扩展页（`chrome://extensions/`）并开启「开发者模式」后，点向导里的「定位插件文件夹」把 `TeambitionDupChecker` 直接拖进扩展页，或点「加载已解压的扩展程序」按 `Ctrl+V` 粘贴路径即可；后续升级只需重新跑同一条命令并在扩展卡片上点一下刷新图标

## 核心特点
- **全项目通用**：自动识别当前网址中的 `projectId`，通过 Teambition 项目自定义字段接口按**字段名称**动态匹配 `customfieldId`，无需绑定任何特定项目或视图。
- **不跳页原地查重**：在工单详情页目标字段下方自动显示 `✓ 无重复工单` / `⚠ 发现 N 条重复工单 ▾` 徽章，点击原地弹出悬浮列表，支持搜索过滤与新标签页打开。
- **自动排除当前工单**：在工单详情页查重时自动排除当前正在查看的这条工单本身。
- **字段可自由配置**：点击浏览器右上角插件图标，可随时增删监控字段名、开关自动查重、切换精确/包含匹配。
