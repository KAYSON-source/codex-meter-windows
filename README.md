# Codex Meter for macOS & Windows

在 macOS 和 Windows 上查看这台电脑的 Codex 本月用量。仅供个人统计，不会限制使用。

[下载最新版本](https://github.com/KAYSON-source/codex-meter-windows/releases/latest) · [自动测试](https://github.com/KAYSON-source/codex-meter-windows/actions)

**macOS 13+**　下载 CodexMeter-macOS.zip，解压后打开 Codex Meter.app。支持 Apple 芯片和 Intel。每分钟自动更新，⌘R 刷新，⌘Q 退出。采用本地临时签名，未经 Apple 公证，系统可能拦截首次打开。

**Windows x64**　下载 CodexMeter.exe，双击后保留控制台窗口，默认浏览器会打开本机报表。若浏览器未打开，复制窗口里的本地网址。页面每分钟刷新一次，关掉控制台即可退出。超过 210 秒没有页面访问，程序将自动退出。程序未签名。

## 统计范围

- 读取当前用户 CODEX_HOME（macOS 默认为 ~/.codex，Windows 默认为 %USERPROFILE%\.codex）下 sessions 和 archived_sessions 的 JSONL 和 .jsonl.zst 文件。请在运行 Codex 的用户下启动。不会自动读取 WSL、其他电脑、网页聊天。
- 按韩国时间自然月，累加单文件累计值创新高的 token_count 事件中的 last_token_usage.total_tokens，含缓存。复制的日志、分支会话和缺失记录可能引入误差。
- 从 2026-12-17 起读取最新套餐的可用历史，按[官方积分表](https://help.openai.com/en/articles/12642688-chatgpt-rate-card-for-plus-pro-and-business)分别加权非缓存输入、缓存和输出。推理已含在输出中。速度缺失按标准档估算。没有可核实费率的模型只列出原始数量。两项工作量均为参考值，不能直接兑换为周额度。
- 积分等价保留按积分表计算的数值。仅套餐加权工作量参与核对，按请求计算后汇总。Plus 与 Pro 的 GPT-6.3 Astra 参考[官方套餐使用量对比](https://help.openai.com/en/articles/20001275-agentic-tools-in-chatgpt)，按 GPT-6.2 Astra 同档的约三分之一估算。这是相对用量推算，并非官方逐 Token 换算公式。6.3 Astra Fast 按[速度倍率表](https://learn.chatgpt.com/docs/pricing)在两种口径下均乘 2。原始 Token、账号周快照和其他模型不除以三。
- v0.6 重新读取本地日志，云端单独存储 v6 汇总。升级后保留身份，所有成员都需运行新版。
- 只有三个位置都同步了相同套餐且没有读取错误才计算个人估算。按周重置时间分组，合并同一半小时的快照，高水位避免回退重复计数。仅考虑截至三端共同同步时间已结束、有额度增长、有已知工作量且无未知模型的时段。每周至少四个时段才估算。取单位百分点工作量的第 75 百分位作经验参照，分配量取时段工作量除以参照值和时段内可观测增量的较小值，再按工作量比例分摊。该规则是启发式估计，三台设备接入不保证日志完整，不能精确分离网页消耗。
- 本月参考占比 = 周额度增幅百分点之和 × 7 ÷ 当月天数。例如 30 天内观察到 60 个百分点，折算为 14%。按整月持续订阅估算。中途升级、首条记录、取整、长任务、离线或并发会影响结果。数据无法区分同套餐的不同账号，也无法从快照剔除同时发生的其他用量。不要据此结算费用。
- 原始日志仅在本机处理，启用小组模式才会同步汇总。Mac 版在应用窗口直接显示报表。Windows 报表服务仅监听 127.0.0.1 随机端口，网址带随机路径。请勿转发运行中的地址。

## 构建

macOS 使用 Xcode Command Line Tools 和 Go 执行 `bash mac/build.sh`，生成 dist/CodexMeter-macOS.zip。

Windows x64，Go 1.24 或更高版本，使用 klauspost/compress 解压日志。

```powershell
go test ./...
go build -trimpath -ldflags="-s -w" -o CodexMeter.exe .
```

## 三人看板（v0.6 小组版）

小组版首次打开后选择自己的名字，即可自动同步本机统计，点击「打开三人看板」后输入访问密码，查看三人周、月用量。应用和浏览器会分别记住你的选择。之前已配对的设备沿用原位置。选错时展开「当前成员」切换。切换后本机历史统计将写入新位置，不会自动清理原位置，原成员重新同步即可覆盖。

- 小组成员相互信任，任何拿到小组安装包的人都可以选择任意身份并覆盖该位置。每个名字只用一台电脑。只把专用安装包私发给成员，不要上传到公开仓库或公共下载站。
- 公开构建不包含小组配置。未选择身份时只做本地统计。配对后运行时约每五分钟同步每半小时的积分等价和套餐加权工作量、是否存在未知模型、套餐标识、额度范围和周快照。关闭软件停止同步。退出桌面端后删除用户配置目录下的 Codex Meter/device.meter 可解除身份。
- 看板登录有效期 12 小时，点击「退出」清除当前浏览器登录。旧链接和配对文件不能代替密码。桌面端保留本机统计与同步，个人分摊结果在网页查看。

- 统一使用韩国时间，最早从 2026-12-17 起。网页可调整本次查看的起点。月占比按整月折算，周占比跟随账号重置窗口，跨月时保留当周记录。选定起点前的数据不参与设备占比。顶部快照始终展示账号真实周进度。
- 无法解释的量记作未归属。旧版汇总不参与计算。每台电脑只保留最新回算结果，停止上传 45 天后过期。测试命令为 go test ./... 和 node --test web/ledger.test.js。

### 自行部署

web 目录下执行 npm ci。创建独立 KV，将其 ID 设为 METER_KV，使用 cf deploy --secrets-file 指向仓库外的私密 JSON。部署文件须保留 BOARD_PASSWORD（看板密码）和 SESSION_KEY（独立生成的高强度随机签名密钥）。改密码时同时更换 SESSION_KEY 使旧登录失效。KEYS 为 JSON 字符串，内容是四个独立随机 32 字节 base64url 无填充密钥组成的数组，顺序为只读和 A/B/C 上传。配对文件为含 Slot（1 至 3）、View、Write 的 JSON。更换部署地址时同时更新 sync.go、mac/App.m 和 index.html。切勿提交密钥或配对文件。

小组版另需配置 Worker 的 INVITE（独立随机值）和 NAMES（三个显示名的 JSON 数组字符串）。私有分发配置包含 Names 数组和 Invite 字段。打包 macOS 时设置 METER_GROUP 指向该配置文件。Windows 可用 python3 package_windows.py 将配置附加到未签名的程序副本。所有带小组配置的程序和配置文件均需保密。
