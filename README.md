# Codex Meter for macOS & Windows

在 macOS 和 Windows 上查看这台电脑的 Codex 本月用量。仅供个人统计，20% 参考线不会限制使用。

[下载最新版本](https://github.com/KAYSON-source/codex-meter-windows/releases/latest) · [自动测试](https://github.com/KAYSON-source/codex-meter-windows/actions)

**macOS 13+**　下载 CodexMeter-macOS.zip，解压后打开 Codex Meter.app。支持 Apple 芯片和 Intel。每分钟自动更新，⌘R 刷新，⌘Q 退出。采用本地临时签名，未经 Apple 公证，系统可能拦截首次打开。

**Windows x64**　下载 CodexMeter.exe，双击后保留控制台窗口，默认浏览器会打开本机报表。若浏览器未打开，复制窗口里的本地网址。页面每分钟刷新一次，关掉控制台即可退出。超过 210 秒没有页面访问，程序将自动退出。程序未签名。

## 统计范围

- 读取当前用户 CODEX_HOME（macOS 默认为 ~/.codex，Windows 默认为 %USERPROFILE%\.codex）下 sessions 和 archived_sessions 的 JSONL 和 .jsonl.zst 文件。请在运行 Codex 的 用户下启动。不会自动读取 WSL、其他电脑、网页聊天。
- 按本机自然月，累加单文件累计值创新高的 token_count 事件中的 last_token_usage.total_tokens，含缓存。复制的日志、分支会话和缺失记录可能引入误差。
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
