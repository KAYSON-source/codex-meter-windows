# Codex Meter for macOS & Windows

在 macOS 和 Windows 上查看这台电脑的 Codex 本月用量。仅供个人统计，20% 参考线不会限制使用。

[下载最新版本](https://github.com/KAYSON-source/codex-meter-windows/releases/latest) · [自动测试](https://github.com/KAYSON-source/codex-meter-windows/actions)

**macOS 13+**　下载 CodexMeter-macOS.zip，解压后打开 Codex Meter.app。支持 Apple 芯片和 Intel。每分钟自动更新，⌘R 刷新，⌘Q 退出。采用本地临时签名，未经 Apple 公证，系统可能拦截首次打开。

**Windows x64**　下载 CodexMeter.exe，双击后保留控制台窗口，默认浏览器会打开本机报表。若浏览器未打开，复制窗口里的本地网址。页面每分钟刷新一次，关掉控制台即可退出。超过 210 秒没有页面访问，程序将自动退出。程序未签名。

## 统计范围

- 读取当前用户 CODEX_HOME（macOS 默认为 ~/.codex，Windows 默认为 %USERPROFILE%\.codex）下 sessions 和 archived_sessions 的 JSONL 和 .jsonl.zst 文件。请在运行 Codex 的 用户下启动。不会自动读取 WSL、其他电脑、网页聊天。
- 按韩国时间自然月，累加单文件累计值创新高的 token_count 事件中的 last_token_usage.total_tokens，含缓存。复制的日志、分支会话和缺失记录可能引入误差。
- 账号周快照是全账号最近一次观测，可能过期。估算仅取最新套餐，按时间合并快照，累计相隔最多 120 秒、周重置时间相差不超过 5 秒且后一次有新 Token 的超过该周窗口已观测最高值的增幅。
- 本月参考占比 = 周额度增幅百分点之和 × 7 ÷ 当月天数。例如 30 天内观察到 60 个百分点，折算为 14%。按整月持续订阅估算。中途升级、首条记录、取整、长任务、离线或并发会影响结果。数据无法区分同套餐的不同账号，也无法从快照剔除同时发生的其他用量。不要据此结算费用。
- 只在本机处理日志，仅读取用量相关字段用于统计，无外部请求。Mac 版在应用窗口直接显示报表。Windows 报表服务仅监听 127.0.0.1 随机端口，网址带随机路径。请勿转发运行中的地址。

## 构建

macOS 使用 Xcode Command Line Tools 和 Go 执行 `bash mac/build.sh`，生成 dist/CodexMeter-macOS.zip。

Windows x64，Go 1.24 或更高版本，使用 klauspost/compress 解压日志。

```powershell
go test ./...
go build -trimpath -ldflags="-s -w" -o CodexMeter.exe .
```

## 三人看板（v0.3）

[打开看板](https://codex-meter-trio.xmwhy66.workers.dev/) 后选择自己的 .meter 文件。配对文件包含个人上传权限和看板只读权限，勿公开或交叉使用。仅打开网页不会采集数据。每个位置仅供一台电脑使用。

- Mac 在 Codex Meter 菜单选择「导入配对文件并同步…」（⌘O）。⌘B 打开看板。
- Windows 将自己的 .meter 文件拖到 CodexMeter.exe 图标上启动。后续正常双击即可。
- 默认离线。配对后应用运行时约每五分钟上传日期、额度整数变化和周快照。网页只提交只读凭证，刷新后可能有缓存延迟。关闭应用即可停止。解除配对可在退出后删除系统用户配置目录下的 Codex Meter/device.meter（macOS 为 ~/Library/Application Support，Windows 为 %APPDATA%）。
- 统一使用韩国时间，最早从 2026-12-17 起。网页可调整本次查看的起点。月占比按整月折算，周占比跟随账号重置窗口，跨月时保留当周记录。选定起点前的数据不参与设备占比。顶部快照始终展示账号真实周进度。
- 本地值未消除多机重叠。网页对同一周内的同一整数百分点去重并在涉及的设备间均分。首条记录、并发和网页聊天都会影响归属，不适合计费。每个位置只保留最新一份汇总，停止上传 45 天后过期。

### 自行部署

web 目录下执行 npm ci。创建独立 KV，将其 ID 设为 METER_KV，使用 cf deploy --secrets-file 指向仓库外的私密 JSON。KEYS 为 JSON 字符串，内容是四个独立随机 32 字节 base64url 无填充密钥组成的数组，顺序为只读和 A/B/C 上传。配对文件为含 Slot（1 至 3）、View、Write 的 JSON。更换部署地址时同时更新 sync.go、mac/App.m 和 index.html。切勿提交密钥或配对文件。
