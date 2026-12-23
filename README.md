# Teambition 工单助手 1.2.1

[下载 Windows 安装器 install.cmd](https://github.com/MoreHeart09/teambition-dup-checker/releases/latest/download/install.cmd)

双击运行，按照窗口提示在 Chrome 中加载插件。后续更新时从插件的更新面板下载并运行新版安装器，然后在扩展程序页面重新加载插件并刷新工单页。

## 本地安装
解压压缩包，保留插件目录。Chrome 打开 chrome://extensions ，Edge 打开 edge://extensions ，开启开发者模式，选择「加载已解压的扩展程序」，选中含 manifest.json 的文件夹。停用旧版，刷新工单页。换目录安装时，原先的自定义设置可能需要重新填写。

## 使用
- 在同一浏览器用户配置中登录 Teambition 和 SaleSmartly，确认客服项目正确且有会话查看权限。
- 工单的「会话ID」有值时，点击右边的「查会话 ↗」。插件将 ID 作为 chat_session_code 参数，在新标签页打开已结束会话列表（tab_type=0）。若登录后筛选被重置，回到工单再点一次。
- 设置页的总开关即时生效。其余修改请点击「保存设置」。会话字段名默认忽略空格和英文大小写。会话跳转可单独关闭。
- 查重默认监控超管账号、超管邮箱。支持完全匹配和包含关键词，关闭自动查重后可在工单内手动查询。重新查重按钮作用于当前 Teambition 标签页。

## 数据与维护
会话 ID 会出现在跳转网址及浏览器历史中。插件不将会话 ID 写入同步设置，不读取客服页面。若 SaleSmartly 改版，请核对 content.js 中 sessionUrl 的路径和参数。

## 更新与回退

- v1.1 用户请先运行上方新版安装器。旧安装器仍会下载 main 开发分支，请换用 Release 附件。
- 默认目录为 %LOCALAPPDATA%\TeambitionDupChecker。使用其他目录时，下载 [正式版 ZIP](https://github.com/MoreHeart09/teambition-dup-checker/releases/latest/download/Teambition.zip)，备份后覆盖原目录，保持路径不变以沿用设置。
- 在 Chrome 运行时，每 6 小时向 api.github.com 查询最新正式版，不发送工单或会话内容。点击版本号可手动检查。红点代表有新版，可暂停提醒 6 小时。网络失败时显示上次结果。
- [历史版本](https://github.com/MoreHeart09/teambition-dup-checker/releases) 中的 install.cmd 绑定对应版本，下载 ZIP 后校验 SHA-256。降级需输入 YES。安装器会在原目录旁保留备份。
- 回到首次正式发布之前的 [v1.1.0](https://github.com/MoreHeart09/teambition-dup-checker/archive/5d40ada7d9843d7af35ba99aacf98531fdb32c51.zip) 时，请解压并将其中的扩展文件放回原目录，或恢复旧目录备份。每次替换后重新加载扩展并刷新工单页。

## 发布流程

更新 manifest.json 的三段版本号和 RELEASE.md，运行 node --test tests/update.test.cjs。提交代码后推送同版本标签（如 v1.2.1），GitHub Actions 会校验版本、测试、打包并发布正式版。仅推送 main 不发布。此流程仅用于递增的正式版。
