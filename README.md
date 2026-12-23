# Teambition 工单助手 1.1.0

[下载 Windows 安装器 install.cmd](https://github.com/MoreHeart09/teambition-dup-checker/raw/refs/heads/main/install.cmd)

双击运行，按照窗口提示在 Chrome 中加载插件。后续更新时再次运行安装器，然后在扩展程序页面重新加载插件并刷新工单页。

## 本地安装
解压压缩包，保留插件目录。Chrome 打开 chrome://extensions ，Edge 打开 edge://extensions ，开启开发者模式，选择「加载已解压的扩展程序」，选中含 manifest.json 的文件夹。停用旧版，刷新工单页。换目录安装时，原先的自定义设置可能需要重新填写。

## 使用
- 在同一浏览器用户配置中登录 Teambition 和 SaleSmartly，确认客服项目正确且有会话查看权限。
- 工单的「会话ID」有值时，点击右边的「查会话 ↗」。插件将 ID 作为 chat_session_code 参数，在新标签页打开已结束会话列表（tab_type=0）。若登录后筛选被重置，回到工单再点一次。
- 设置页的总开关即时生效。其余修改请点击「保存设置」。会话字段名默认忽略空格和英文大小写。会话跳转可单独关闭。
- 查重默认监控超管账号、超管邮箱。支持完全匹配和包含关键词，关闭自动查重后可在工单内手动查询。重新查重按钮作用于当前 Teambition 标签页。

## 数据与维护
会话 ID 会出现在跳转网址及浏览器历史中。插件不将会话 ID 写入同步设置，不读取客服页面。若 SaleSmartly 改版，请核对 content.js 中 sessionUrl 的路径和参数。
## GitHub 安装器（Windows）
将本目录内的文件和 icons 文件夹上传至公开仓库 MoreHeart09/teambition-dup-checker 的 main 分支根目录。如使用其他仓库，请先编辑 install.cmd 开头的 $repo 和 $branch。下载可信仓库中的 install.cmd 后双击运行。脚本从 GitHub 下载分支 ZIP，仅提取所需的扩展文件。默认路径为 %LOCALAPPDATA%\TeambitionDupChecker。升级前会保留一份带随机后缀的旧目录备份。更新后在 chrome://extensions/ 重新加载插件并刷新工单页面。若之前从其他目录加载，请停用旧副本再加载新目录。
