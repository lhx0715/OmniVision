# 全知视界 · OmniVision

把检索报告、读书笔记和原始文件放进同一个个人知识库。沿着知识图谱找联系，带着问题核对原文，再把值得长期关注的主题整理成周报。

![全知视界的搜索首页和探索主题](docs/home.png)

## 先试一次

需要 Node.js 22.12 以上的 22.x 版本或 24.x 和 npm。macOS 可直接双击 [Start-OmniVision.command](Start-OmniVision.command)，首次启动会安装依赖并打开浏览器。也可以在项目目录执行以下命令。

```sh
npm ci
npm run dev
```

打开 [本地首页](http://localhost:5173/)。端口被占用时请以终端输出为准。前端会把 `/api` 转发到本地后端，默认端口为 3001。用 `Ctrl+C` 停止服务。首次运行无需创建配置文件或初始化数据库。

| 想做什么 | 操作 | 需要的服务 |
| --- | --- | --- |
| 看完整报告 | 点击马斯克、乔布斯、iPhone、比特币、2008 年金融危机或世界杯 | 默认演示模式使用本地整理的历史资料 |
| 确认多义词 | 在全景检索中输入「苹果」，选择要看的主题 | 本地示例可用 |
| 比较两个主题 | 输入「马斯克 vs 乔布斯」，或用「双项对比」交换左右顺序 | 本地示例可用 |
| 找其他主题的原文 | 选择「公开资料」，输入「苏轼」 | 需联网，免密钥，无模型调用 |
| 为其他主题生成报告、展开或追问 | 配置模型后重启，在「全景检索」中输入主题 | 兼容 OpenAI Chat Completions 的模型和可访问的检索源 |
| 在本机管理资料、图谱和研究记录 | 打开[个人知识库](http://localhost:5173/studio) | 浏览器存储，无需登录 |
| 使用云端收藏、云端订阅与旧版探索档案 | 配置账户服务，注册并登录 | PostgreSQL 和签名密钥 |

![马斯克与乔布斯的对比摘要、参考来源和同维度卡片](docs/compare.png)

手机按维度依次展示两个主题，见[手机首页截图](docs/mobile.png)。在报告里可以筛选参考来源、翻看时间线、展开趋势原始数据。资料不足时只展示有内容的卡片。模型生成内容可能出错，重要信息请打开原文核实。

- **导出** 支持下载或复制 Markdown，也可下载 HTML 后用浏览器打印为 PDF。导出包含所有分页的数据、双方的对比结果和参考链接。
- **回看** 档案库在浏览器本地保留最近 50 条查询，可筛选、逐条删除或清空。当前标签页最多暂存 20 份单主题报告，保留 24 小时。刷新页面或重新打开对比时会再次检索。可用「收藏报告」保留完整文本，换设备前导出备份。
- **键盘** 用 `/` 或 `⌘K` 或 `Ctrl+K` 聚焦搜索框，`Esc` 停止检索或关闭弹窗，`1–6` 定位卡片，`←` 和 `→` 浏览单主题时间线。

## 试用个人知识库

不接入任何模型或数据库也可以完整体验下面这条路径。

1. 打开[知识库](http://localhost:5173/studio)，点击「载入 5 份示例并查看图谱」。示例包括苹果产品史、发布时间、原文链接和一条待验证的推断。
2. 在[知识图谱](http://localhost:5173/studio/atlas)切到「路径」，输入「乔布斯」和「iPhone」。选中连线，展开证据，打开原文。试试切到「时间」查看产品线如何变化。
3. 打开[研究助手](http://localhost:5173/studio/research)，输入「iPhone 5s 首周末卖出了 900 万部吗？」并选择「反向验证」。核对引用，看看统计口径是否包含 5c。可以从任一步继续追问、创建新分支、逐项确认关系，或导出当前分支的 Markdown 报告。
4. 打开[知识周报](http://localhost:5173/studio/pulse)，切到「知识周报」查看新增资料、跨资料关联和缺口。要跟踪公开网页变化，可从图谱节点或资料详情点击「跟踪主题」，确认订阅后才会发出查询。
5. 点击右上角「备份」下载 JSON。在新设备打开应用，选择备份文件并确认合并。已有记录会保留，新导入的订阅默认暂停。

![苹果产品史示例的全局知识图谱](docs/atlas.png)

### 收集与整理

- 首页可收藏整份报告、单张卡片、对比结果或公开资料摘要。知识库支持写笔记、全文搜索、置顶、按类型和专题筛选、批量移动及删除。修改实体或移除资料后，图谱会重算，其他资料仍支持的关系继续保留。
- [导入资料](http://localhost:5173/studio/import)支持 PDF、DOCX、Markdown、TXT、CSV、SRT、VTT、PNG、JPEG、WebP 和 BMP。每批最多 16 份文档，每份最多 32 MB 或 200 万字，PDF 最多 500 页。PDF 按页标注，缺少文本的页面和图片在浏览器进行简体中文及英文 OCR。字幕保留时间标记。扫描件与复杂版式可能识别不准，请在预览里校正。
- 网页和 GitHub 仓库主页由服务端提取正文或默认分支的 README.md，保留原始链接。只接受可访问的公共 HTTP / HTTPS 地址。登录墙、依赖脚本的页面、非标准端口或代理网络的虚拟地址可能无法读取，可粘贴正文并补充来源。
- 可在保存前修订摘要、专题、标签、实体、关系和证据。本地建议使用文本规则，自动识别的关系默认标为推断。重复的来源标识或相同正文会复用原记录。新版本请编辑原资料，或保存正文有变化的新摘记。

### 探索和查证

| 视图 | 用法 |
| --- | --- |
| 全局 / 局部 | 按专题或节点缩小范围，查看邻居和依据，拖动、双指缩放或重新居中。双击节点可预览拓展，点「联网查找」再查询 |
| 路径 | 找两个实体之间的最短路径，可选择只沿箭头。连通性只能说明有关联 |
| 时间 | 按资料入库顺序或带有年份的关系回放，缺少年份的关系不进入年份轴 |
| 因果 | 筛选含因果措辞的关系。请结合证据核实因果假设 |
| 聚类 | 根据图中连接划分社群，可进入某个社群继续阅读 |

- 线型区分标注、推断与同篇提及，支持隐藏推断和共现。可新增节点、编辑关系、合并异名、按链接查看依据，并导出 SVG / JSON。大图同时绘制最多 150 个节点和 450 条边，寻路与图谱 JSON 使用当前筛选范围内的完整数据。[手机图谱预览](docs/atlas-mobile.png)
- 研究模式包括自由探索、智能拓展、深度研究和反向验证。深度研究可设置 2 到 4 轮，随时停止，单个会话最多 100 步。模型未配置时使用本地原文摘录、关键词和近义词检索、BM25 排序及交叉核对。引用可回到本机资料或公开链接。资料不足时会列出仍待补充的证据。
- 默认仅检索个人知识库，可限定专题。联网补充、语义向量和模型分析可分别开启，每次研究结束后恢复本地模式。联网查询会发出输入的问题或关键词，语义重排和模型分析每轮最多分别发送 24 和 10 条候选片段及当轮问题。模型生成的引文必须能在对应片段中找到，仍需人工核对结论。

![深度研究的路径、证据与待核对事项](docs/research.png)

### 更新与数据归属

- 可每 6 小时、每天或每周检查公开资料，按网址记录新发现、标题或摘要变化，保留各主题最近 80 个链接及上一次变化前的内容。时间按发现或更新计算，可能晚于原文发布。订阅不会自动把未经确认的资料加入图谱。
- 本机订阅在网站打开时运行，断网或关页后会在下一次打开时补查。周报按本地周一开始，使用当前保留的记录动态汇总。需要固定历史版本时，点击「保存周报」或「导出周报」。有来源的资料及报告、卡片超过 90 天未复核时，可从知识库「待复核」打开，检查后点「我已核对原文」。
- **本机资料**位于当前浏览器配置下同一站点的 IndexedDB。域名、协议、端口或浏览器不同就会看到不同的库。本站登录和退出都不会清除本机库。同一浏览器配置的使用者也能查看。备份包含资料文本、标签、关系、来源、研究会话和本机订阅，不含原始附件、账户凭据、云端订阅或独立检索历史。JSON 为明文，清除站点数据前请备份。
- **云端收藏**与本机资料独立。登录后可在云端卡片详情复制单项，或通过「备份 → 从云端复制收藏」批量复制。在旧探索会话中选择「转入本机知识库」，可修改摘要、挑选本步关系。云端图谱可以按节点查看来源卡片，已生成的文件夹图谱会在下次读取时按收藏变动更新。历史版本未记录的原文链接无法自动补回。

## 按需启用服务

如果还没有 `.env`，先从[配置样例](.env.example)复制。修改后重新启动前后端。密钥只放在服务端，勿提交到 Git 或写入前端变量。

```sh
cp -n .env.example .env
```

### 检索和模型

- 留空 `LLM_API_KEY` 时，全景检索只使用本地示例。未收录的关键词会显示提示。选择「公开资料」或「联网查资料」后，服务端才会将相应关键词发给维基百科和 DuckDuckGo，返回最多 8 条去重后的原文摘要和链接。外部来源受网络和可用性影响。
- 设置 `LLM_API_KEY`、`LLM_BASE_URL` 和 `LLM_MODEL` 启用模型生成。地址应为 API 根路径，客户端会追加 `/chat/completions`。模型需支持 JSON 响应。可用 `LLM_ROUTER_MODEL` 单独指定分类模型。
- 可接入[自建 SearXNG](docker/searxng/README.md)、Serper、Tavily 或 Exa。在样例中填写对应地址或密钥。默认最多检索两轮，可将 `REACT_MAX_STEPS` 设为 1 到 5。未接入通用检索服务时只检索一轮。
- 联网模式会向模型和检索服务发送查询及相关内容，请避免输入隐私信息。生成失败会显示错误或标注历史结果，演示资料不会混入实时报告。点击「重新检索」可以跳过已有缓存。

### PostgreSQL、账户与图谱

1. 创建空的 PostgreSQL 数据库，将连接地址写入 `DATABASE_URL`。
2. **仅在新建空库上**运行 `npm run db:push` 初始化表结构。升级已有环境时，先备份并对照 [Prisma 模型](prisma/schema.prisma)审查字段和索引差异，再在副本上验证迁移。
3. 单独配置数据库可缓存联网检索和报告。正常缓存有效期 24 小时，更新失败时最多回读 7 天内生成的报告并提示用户。缓存会包含查询和相关资料。
4. 需要账户时，用 `openssl rand -hex 32` 生成随机值，填入 `JWT_SECRET`。服务要求至少 32 字节。多实例使用同一个值，轮换后需重新登录。

[健康检查](http://localhost:5173/api/health) 返回当前引擎及账户与数据库的配置状态，不读取数据库。使用 DeepSeek 官方接口时，服务端会短暂缓存可用性检查结果。额度不足时自动使用本地示例和资料整理，可选择公开资料继续联网检索。服务恢复后约一分钟刷新页面即可重试，前端不显示账户额度。缺少数据库或签名密钥时，账户功能自动关闭，访客仍可检索和导出。

### 可选的增强功能

| 功能 | 服务端配置与行为 |
| --- | --- |
| AI 整理、研究分析 | 使用上面的模型配置。导入页另行确认后才会发送标题和正文前 10,000 字。配置模型后，旧云端收藏和手动生成文件夹图谱也可能调用模型 |
| 向量重排 | 设置 `EMBEDDING_MODEL`。兼容 `/embeddings` 的服务可另填 `EMBEDDING_BASE_URL` 和 `EMBEDDING_API_KEY`。默认使用同一模型服务，独立地址需单独配密钥，本机服务允许免密钥。将相关候选按向量相似度重排，不持久保存向量 |
| pgvector | 可选。在已有 PostgreSQL 实例装好并启用 [pgvector](https://github.com/pgvector/pgvector) 扩展后设置 `PGVECTOR_ENABLED=true`。不可用时用服务端余弦相似度计算，向量接口失败则保留本地检索 |
| 音视频 | 设置 `TRANSCRIPTION_BASE_URL`，服务需支持 `/audio/transcriptions`。可填独立的 `TRANSCRIPTION_API_KEY` 和 `TRANSCRIPTION_MODEL`。勾选同意上传后可转录 MP3、MP4、M4A、WAV、WebM、OGG、FLAC 等，具体格式由服务决定。单文件上限自托管 24 MB，Vercel 模式 4 MB |

### 旧库升级和订阅调度

将需要升级的原库连接串放入当前进程的 `DATABASE_URL`，确认指向正确的数据库。下列命令不会自动读取仓库里的 .env。先运行只读检查，再在备份和副本验证完成后执行升级。升级程序会等待在途写入提交，暂时锁定应用表写入，在原库的独立私有 schema 中保留一份旧数据，再执行增量 SQL，逐行比较旧字段后提交。检查同时覆盖订阅表的行级安全、访问授权和所需索引。需要对 public 下的 12 张旧表有访问权和建表、建 schema 权限。已升级的实例会跳过重复执行。私有副本仅用于这次升级恢复，仍应保留独立的数据库备份。
[增量升级 SQL](prisma/upgrade-workspace.sql) 适用于已存在原版 OmniVision 表结构的 PostgreSQL 数据库。先备份并在副本上验证，升级脚本仅增加字段、索引和订阅表，保留无法追溯到卡片的旧版图谱记录。全新空库使用上面的初始化命令。

```sh
npm run db:upgrade -- --check
npm run db:upgrade -- --apply
npx prisma generate
```

- 开启账户功能后，常驻 Express 默认每分钟扫描到期的云端订阅，每批最多 8 条。每账户最多 30 个云端主题。`WATCH_WORKER=off` 可关闭进程内调度。
- 使用无常驻进程的部署时，配置独立的随机 `CRON_SECRET`，至少 32 个字符。让外部定时任务定期发起 `GET /api/watch/scheduled`，在请求头中传入 `Authorization: Bearer <CRON_SECRET>`。Vercel 配置每天 01:15 UTC 执行一次，需设置上述密钥。每次最多处理 8 个主题，实际执行时间受平台套餐影响。登录后打开「订阅与周报」会按当前账户补查到期主题。若需要无人值守时也能每 6 小时更新，需设置更频繁的外部调度或使用常驻服务。不要把密钥放在 URL 中。

## 构建、测试和部署

```sh
npm run lint
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

- 发布后可执行 `OV_URL=https://www.omnivision.top npm run test:smoke`。使用隔离的桌面和手机浏览器环境，从实际部署的资源验证首页、对比、导出、档案、图谱、研究、导入、OCR、备份与周报。线上测试仅放行同源静态 GET 请求及健康和能力查询，检索、对比和联网结果由本地样例提供。账户写入和模型调用需要在单独的测试环境验证。默认使用本机 Chrome。也可在 [GitHub Actions](https://github.com/lhx0715/OmniVision/actions/workflows/production-smoke.yml) 中选择 main 并点击 Run workflow，使用云端 Chromium 检查原域名，无需生产凭据。
- 浏览器测试读取刚构建的 `dist`，在 43173 和 43101 端口启动隔离的前后端。已安装 Chrome 的 macOS 或 Linux 环境也可以跳过 Chromium 安装，运行 `PLAYWRIGHT_CHANNEL=chrome npm run test:browser`。
- 数据库集成测试默认跳过。使用单独的本机测试库 `omnivision_test`，初始化后把连接串放入 `OMNIVISION_TEST_DATABASE_URL` 再运行 `npm test`。完整流程见 [GitHub Actions](.github/workflows/check.yml)。
- 本地预览先停止开发服务，再执行 `npm run build` 和 `npm run preview`。预览命令会同时启动 Vite 和 API。若需变更 API 端口，可在启动时指定 `PORT`。
- Vercel 入口为 [api/index.ts](api/index.ts)，[vercel.json](vercel.json) 已配置 API 路由和单页应用回退。自托管需要同时提供 `dist` 静态资源及 Express API，转发 `/api` 时关闭 SSE 响应缓冲。默认使用同源请求，跨域时可通过 `CORS_ORIGINS` 设置允许的完整来源，多个来源用英文逗号分隔。
- **公网部署前**请为可调用模型的接口配置访问权限、频率和消费上限。账户开关管理知识库等云端数据，检索、研究、导入和音视频处理接口仍可供访客使用。

## 代码与素材

前端为 React、TypeScript、Vite 和 Zustand。首页和报告位于 [src/pages/Home.tsx](src/pages/Home.tsx) 与 [src/components](src/components)。服务端从 [src/server/app.ts](src/server/app.ts) 进入，检索适配器集中在 [services/sources](src/server/services/sources)。本地档案见 [mockEngine.ts](src/server/services/mockEngine.ts)。

[个人工作区](src/workbench) 使用 [Dexie](https://github.com/dexie/Dexie.js) 管理浏览器数据、[D3 Force](https://github.com/d3/d3-force) 布局图谱、[PDF.js](https://github.com/mozilla/pdf.js) 和 [Tesseract.js](https://github.com/naptha/tesseract.js) 处理本机资料，网页正文由 [Readability](https://github.com/mozilla/readability) 提取。

检索与流式响应设计参考 [Vane](https://github.com/ItzCrazyKns/Vane) 和 [SearXNG](https://github.com/searxng/searxng)，SSE 解析使用 [eventsource-parser](https://github.com/rexxars/eventsource-parser)。首页地球图基于 [world-atlas](https://github.com/topojson/world-atlas) 的地理数据绘制，许可信息保留在 [globe.svg](public/globe.svg) 中。

主题照片来自 Unsplash，适用 [Unsplash License](https://unsplash.com/license)。感谢 [SpaceX](https://unsplash.com/photos/rocket-ship-launching-during-daytime-Ptd-iTdrCJM)、[Dmytro Demidko](https://unsplash.com/photos/three-gold-colored-bitcoins-on-black-surface-OG3A-ilG8AY)、[Teo Zac](https://unsplash.com/photos/soccer-match-in-illuminated-stadium-t_FxGsyebD8)、[StorresJayrMx](https://unsplash.com/photos/close-up-of-a-smartphone-camera-lens-array-Uv5HnO93fPc)、[Lerone Pieters](https://unsplash.com/photos/wall-street-signage-qPDdAhz0NkQ) 和 [Laurenz Heymann](https://unsplash.com/photos/apple-logo-on-glass-window-wAygsCk20h8)。
