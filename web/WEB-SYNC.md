# 网页同步

登录看板后选自己的名字，点击「复制 AI 提示词」，在这台电脑上的 Codex 新对话中粘贴并发送。等待 AI 确认，再刷新看板查看「上传记录」。每次同步都要重新复制。换电脑也选同一个名字，每人最多两台。

- 提示词含 15 分钟内有效的单次写入授权。不要转发、公开或放入代码仓库。它不能查看看板或替换设备。
- 需要能执行本机命令、读取本机 Codex 日志并访问看板的 AI，以及现有 Node.js 22 或以上环境。有压缩日志时建议使用 Node.js 24。普通网页聊天无法直接读取电脑日志。
- 扫描从韩国时间 2026-12-17 开始，复用旧版设备编号。新设备仅在系统应用数据目录的 Codex Meter 文件夹中保留随机 installation.id。不要把它同步到另一台电脑。
- 上传内容包含模型、速度、Token 计数、事件摘要、分时周额度快照、套餐类型和设备标识。单次请求上限 10 MB 或 12,000 个时间段。超限时返回 413 或 400。
- 若未收到回执先检查上传记录。成员或设备冲突时核对原有绑定，不要删除编号重试。

## 用截图核对

在用量分析页截取 Top chats 表格，保留标题和 % of weekly limit 表头。点击「导入截图」选择图片，也可以直接粘贴或拖入网页。核对韩国时间、标题和周占比，只勾选自己的对话再提交。识别遗漏时点击「手动添加」。请勿使用上方功能占比。

截图在浏览器内处理。网页按去空格和大小写归一化后的标题摘要匹配。摘要不能保证绝对匿名。每周首次记录只建立基准，后续按同一标题的差值核对。请跳过重名、共用或归属不明确的对话。需要看板已有本周有效快照。网页和桌面导入按成员取较大差值，可能低估两种来源完全不同的对话。

## 部署识别资源

在单独的构建目录安装以下固定版本。将下列文件按原始字节写入看板 DATA 命名空间，键名为 ocr6- 加文件名。不要为 gz 文件添加 HTTP Content-Encoding。

- tesseract.js 6.0.1 的 dist/tesseract.min.js 和 dist/worker.min.js
- tesseract.js-core 6.1.2 的 tesseract-core-lstm.wasm.js
- @tesseract.js-data/eng 和 @tesseract.js-data/chi_sim 1.0.0 的 4.0.0_best_int 目录下对应的 traineddata.gz

[Tesseract.js](https://github.com/naptha/tesseract.js)、[Tesseract.js-core](https://github.com/naptha/tesseract.js-core) 和 [Tesseract 语言数据](https://github.com/tesseract-ocr/tessdata_fast) 遵循 [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)。
