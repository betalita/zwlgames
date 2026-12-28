# 美高赛程与赛后采集

## 12 月 28 日比赛身份和补缺

11 月 23 日 Veritas 对 Iowa United 与次日对 Faith Family 分别使用 Nike 原生编号。MaxPreps 曾复用 Iowa 的旧存储编号。只有 11 月 24 日的 OCFFA 行与 Nike 赛果、对手和来源都相符且没有独立统计时，才收拢到 Faith Family。已做过的赛后检查随同场记录保留，避免再次请求。

11 月 20 日 Baylor 使用校历编号，Peddie 使用有明确时间的 NEPrep 终场编号。两组编号与后端共用 [对照表](scripts/high-school-lib/high-school-reviewed-identities.js)。[历史凭据](scripts/high-school-collector-evidence.json) 保留来源地址、时间和提交号，仅在本轮已确认同场的情况下补缺，涉及 Iowa 的球员统计、Baylor 的主场、1 月 18 日 Prince George’s 的时间和地点。当新校历只列出近期比赛时，已经发布的 Baylor 终场仍可按上述凭据补回主场和城市。Prince George’s 保留原始链接，滚动校历没有再次给出时间和地点时仍保留已核信息，遇到替代、取消或已到开球时间则停止沿用。新旧快照均没有对应场次时不建档。有矛盾时保留原数据并记录冲突，不据此合并其他同日或相邻日期比赛。

采集和通知使用原有任务及预算。更新共享文件后校验清单的 26 项摘要。回退时先停用新版采集，再切后端，防止旧版本接收新格式。

## 12 月 28 日来源和采集范围

按缺比分、缺球员记录、缺部分统计、完整或明确未出场分别处理。同场多校按一次推进检查次数。先执行到期的比分任务，快照继续按固定名单排序。Nike 返回完整技术表或明确未出场时，停止当轮不必要的详情和媒体请求。资料缺失、失败或冲突时保留备用来源。已核完整的 Nike 技术表保留当天首次检查、来源版本变化和有效期内跨日订正。现有时刻表、全量发现和单轮学校上限不变。

三项公开来源在本地采集器和 `betalita/zwlgames` 工作流中默认开启，无需新建变量。设置任一对应变量为 `false` 可单独暂停，删除变量或设为 `true` 即可恢复。其他仓库的工作流继续关闭。采集器已直接读取并解析四个公开页面，无需登录和 API 密钥。本次没有修改线上变量。

| 变量 | 核验范围 |
|---|---|
| `HS_BELLA_VISTA_SCHOOL_APPROVED` | [校方赛程](https://www.bellavistaathletics.com/basketball-schedules) 的 2026–27 男篮 EYBL 和已登记展示赛。过滤女队、其他组别、训练、待定对手及同日歧义。 |
| `HS_GRIND_SESSION_APPROVED` | 两场 Daytona 赛事。先匹配独立终场，再校验双方技术表和张宇辰姓名、号码。缺少已核终场时跳过，已采齐该来源可提供的统计后停止读取。 |
| `HS_OPPONENT_SCHEDULE_APPROVED` | [St. Paul VI](https://www.paulvi.net/team-page?Team=223869&fromId=304717) 男篮 Varsity 对 Wasatch 的指定场次。只在发现缺项和临近比赛、赛后未结时查，不为对手建档。 |

三项来源与 LegitGM 共用单校四个详情请求位置，给原有技术表至少保留一个。相同 URL 共用响应，403、429 沿用退避。首次使用可能占用此前空闲的请求位置。主来源不可用时，补充成功不代表其他待赛已取消。纽约圣母两页未核全但取得个人统计时，检查记录带 `partialSchedule:true`，不可用来撤赛。

校级回调只附摘要和检查状态，正式比赛内容仍由后端读取指定 Git 提交。日志出现 `checkpoint:true` 表示后端已验证无变化并省去下载。用 `HS_CHECKPOINT_DISABLED=true` 可恢复旧通知格式。后端旧版本无法识别新对手来源及部分赛程标记，应先更新后端。本地运行 `node --test .github/scripts/*.test.cjs`，本轮复测 276 项通过。

## 采集周期与核验

`collect-high-school.yml` 的 full 模式保留北京时间 05:20、19:20 全量赛程发现；postgame 模式每小时 UTC 07、27、47 分启动，但无到期比赛时不请求任何来源，也不改写快照。GitHub 计划任务可能延迟。

所有 `HIGH_SCHOOL_PLAYERS` 关注关系共用 `high-school-postgame.js`。已知开赛后 120、140、160、180、240、360、480、720、1440、2880、4320、5760、7200、8640、10080 分钟补查，169 小时截止；未知时间按原始美国日期次日低频查。取消／延期停止；完整统计或明确 DNP 停止高频追踪。时间不是终场证据，缺失不等于未出场或零统计。

每轮最多 3 所到期学校，优先最多两所缺比分的学校，其余按上次检查时间轮转，其他学校保留原抓取时间。同 URL 共享请求；媒体列表只读取一次，赛后每校最多 2 篇、全轮最多 6 篇详情，持久尝试次数使旧链接轮换。完整扫描时媒体每校最多 1 篇。单次请求超时 12 秒、响应上限 3 MiB。`postgameChecks` 只记录检查进度；来源失败不延长 `schools[].fetchedAt`。checkpoint-only 发布必须显式开启且有本轮检查，不能绕过过期来源校验。

只从校方及登记统计平台读取已知对阵；直播吧补充必须从规范列表链接取得正文，在已知场次中唯一匹配赛季、队别、日期、双方和关注球员。比分必须绑定实际主语，统计必须绑定球员，不接受段落中出现名字就归属；预告、半场、回顾、推荐区及队友统计不能导入。保存规范原文 URL、发布时间、正文事实段落及哈希，后端再次验证证据与字段。

官方可升级已有媒体结果；同等来源冲突保留旧数据并报告，媒体不得改写官方字段。不会从文章自动发明赛程，也不保证没有公开源的学校拥有技术统计。

本地测试：`node --test .github/scripts/*.test.cjs`。`node .github/scripts/high-school-collector.cjs --postgame` 执行定向补查；不传参数执行完整扫描。

**发布顺序：先部署 cnhoops 后端的新证据契约和稀疏调度，再推送本采集器。** 老后端只允许逐篇登记的新闻 URL，会拒绝新的通用证据快照。两种模式共享 `high-school-publication` 并发锁和发布前 rebase，不能并发覆盖快照。`high-school-lib/manifest.json` 记录受控同步文件的 SHA-256；不从同级仓库运行时加载依赖。

2026-11-15 修复 Notre Dame Prep NY 的 NEPrep 重复未来对阵：非终场卡片按美国日期和对手分组核对数量，保留各条原生赛程 ID，不将重复安排配上比分；唯一匹配的明确 Final 继续采集。缺卡、多卡、未知对阵、错校/错季、终场比分不符，以及无法唯一对应原生比赛的 Final 仍拒绝刷新，保留上次有效数据。该修复仅涉及海外采集器，不改后端、个人统计规则和检查频率。

## 2026-12-27 Liga U 穆尔西亚

复用美高工作流的定时检查和并发锁。北京时间 06:00、18:00 到期后才在 GitHub runner 打开公开球队页，其他时间只在已知比赛开赛 150、210 分钟后或终场复核到期时查。每次最多读 3 场相关详情，保留单队赛程、吴嘉浩的赛季数据和相关比赛的必要统计。已归档比赛不回扫。连续失败时由双数 UTC 小时首个时段和原全量时段补查。赛季截止后仅保留有限复核。

只在本仓运行，可用变量 `LIGAU_SITE_DISABLED=true` 暂停。首次发布提交标题加入 `[ligau-check]` 会验证一次官网，平常推送无需加。成功后仅提交 `data/ligau-2026-27.json`，失败保留旧快照。后端按需求读取，沿用单独的展示开关。美高回调与 Liga U 浏览器步骤分离。

## 2026-12-27 Palos Verdes 男篮校队

### 跟踪范围

两仓 `high-school-roster.js` 中的崔世一（Max Cui，`cuishiyi`）绑定 `palos-verdes-varsity`，限 2026–27 赛季。按 [Prep Hoops](https://prephoops.com/player/max-cui/)、[Hudl](https://www.hudl.com/profile/20803985/Max-Cui) 和[虎扑](https://bbs.hupu.com/644223210.html)核对，出生日期为 2008-10-12，位置 PF，2027 届，身高采用 203 cm（6′8″）。MaxPreps 另列 6′9″，不自动改写。33 号由四场主办方统计确认，仅用于当前赛季和对应场次的身份核验。

[校队赛程](https://www.maxpreps.com/ca/palos-verdes-estates/palos-verdes-sea-kings/basketball/schedule/)共 26 场，14 场有终场，5 场有个人统计。结合[赛事时间表](https://www.calhisports.com/2026/11/17/boys-bb-major-showcase-schedules-13/)、[NFHS 校队页](https://www.nfhsnetwork.com/schools/palos-verdes-high-school-palos-verdes-estates-ca/basketball/boys/varsity)与 [On3](https://www.on3.com/high-school/palos-verdes-palos-verdes-peninsula-ca-9825/basketball/schedule/)等来源，已确认 15 场开赛时间，其余 11 场保留当地日期。11 月 30 日对 Beverly Hills 为当地 19:30。12 月 10 日对 Long Beach Poly 的比分以校队与 [SI 近期赛果列表](https://www.si.com/high-school/stats/california/basketball/games/7198619-warren-vs-palos-verdes)一致的 57–46 为准，On3 另列 56–46。12 月 12 日对 Etiwanda 的 17:30 与 19:30 仍有冲突。12 月 26 日对 Warren 尚无终场证据。

### 证据与快照

- 11 月 25 日对 Rolling Hills Prep 63–60，[虎扑](https://bbs.hupu.com/644223210.html)与[直播吧](https://honor-h5.zhibo8.cc/news/web/nba/2026-11-26/6b083d78aee6cnative.htm)共同确认 32 分钟、投篮 19 中 10、27 分、7 篮板、4 助攻、1 盖帽。三分命中数冲突，罚球缺少独立印证，两项均留空。12 月 19 日再战该队 45–42，不能套用前一场数据。包括 12 月 19 日在内的 9 场只有赛果，不补零或 DNP。
- [Pac Shores](https://www.gamebookstats.com/ryse-williams-pac-shores-2026)（11 月 30 日、12 月 2、3 日）和 [Take Flight](https://www.gamebookstats.com/take-flight-challenge-2026-stats)（12 月 5 日）均在 Redondo Union High School 举办。两站的官方场号会重复，`high-school-palos-verdes.js` 用赛事、日期、天次、场地号和场号中已明确的部分组成 `sourceNativeId`，保留原比赛 ID。
- `high-school-gamebook.js` 仅解析登记页中的比赛 JSON，不运行页面脚本或遍历球员目录。`high-school-gamebook-detail.js` 核对分节总和、每队 160 分钟、五名首发、个人投篮与得分、篮板拆分和全队合计。`TEAM` 行的篮板与失误单独核算。四场均确认崔世一首发。技术犯规口径不统一，暂不输出。
- 两仓本地保留同一份已核定的比赛表。四场共 68 条实际出场记录，每队 19 项统计，只有崔世一绑定正式球员 ID。其他球员仅在当场详情使用局部编号，不进入快照、球员档案或任务队列。后端只按有记录的五场计算样本均值，三分命中率覆盖四场。

### 请求与复验

沿用全量和到期补查，复用共享媒体索引，不增加计划任务或个人轮询。初始记录的时间固定。来源失败时保留核定数据，不刷新来源时间。2026-12-27 已确认两项自动读取授权，工作流仅在 `betalita/zwlgames` 开启。对应变量设为 `false` 可独立停用。本地脚本未传授权时仍关闭。小程序展示由后端另行控制。

- `PALOS_VERDES_MAXPREPS_APPROVED` 只读取登记校队 URL，校验男篮 Varsity 身份、赛季和明确赛果。比分、身份冲突保留原值。
- `PALOS_VERDES_GAMEBOOK_APPROVED` 仅在全量任务缺少已登记场次的个人表时读取对应比赛页。同一 URL 每轮只读一次。已核齐的四场不持续轮询。新增赛事须在两仓同步登记。

在采集仓库根目录运行 `node --test .github/scripts/high-school-collector-palos-verdes.test.cjs`，离线覆盖默认关闭、精确对阵、名单与分节变动、重复运行及请求去重。运行 `node --test .github/scripts/*.test.cjs` 验证其他学校。更新共享模块后核对 `.github/scripts/high-school-lib/manifest.json` 的 SHA-256。经批准发布时先部署 cnhoops 后端契约，再运行一次全量采集。仅运行到期补查无法初始化新学校。

## 2026-12-23 媒体归档与 Nashville

- 保留原全量和赛后时段、选校、URL 去重、正文额度和失败退避。全量任务有待补的已知时间比赛时共享一份直播吧分类索引，按北京时间比赛日和次日筛选。旧日报同轮只读一个归档页，全量在留洋球员区第 2～5 页轮换，定向补查保留原夏威夷第 2 页入口。每份索引独立记 403/429 冷却。
- 日报标题没有关注球员姓名时，按登记作者、板块和创建日选文。正文仍须核实相邻的球员、对手、赛果、统计四行，拒绝半场、队友、重复字段和歧义。保留已证实的分钟、篮板等部分统计，未列项目不补零。显式投篮拆分须算术一致。等值文章不切换凭据，单篇不能证明全部既有媒体字段时保留旧记录。
- [四场已核对的段落](scripts/high-school-lib/tournament-2026-reports.json)覆盖 Wasatch 的 Southridge、Father Judge 及 Veritas 的 Dynamic Prep、Iowa United Black。只在原主办方的唯一终场上重验，不用静态证据单独刷新失败来源。旧比赛无需新增回查周期。
- [Battle for Nashville](https://battle-for-nashville.com/boys)仅核对 Providence 校队。2026-12-23 至 2027-01-08（UTC，结束日不含）在全量或该赛事原比赛到期时读同一页。首轮复用学校占位 ID，晋级和安慰赛按已完成比分确定双方。只读页面数据字面量，不执行网页脚本。终场需双方明确且开赛已满两小时，个人数据须通过姓名、10 号球衣和全队得分核对。页面当前只公布赛程，终场和箱分用合成数据验收。相同场地的 EYBL 表演赛继续走 Nike。

## 2026-12-20 赛程覆盖（本地）

全量任务在 2026 年 12 月共享读取一次 ʻIolani 男子签表。首轮沿用手工 ID，后续按赛事场号标识，校验首轮队名、当地日期和完整场号。只接收已明确双方的比赛，赛后到期时也检查新轮次。比分要求开赛已过两小时且双方均有有效非平局数字。若官网未发布，保持赛前状态。针对单场的补查保留此前未被本轮覆盖的赛程。

NEPrep 的 Phelps National（261681）、Peddie（261677）从 2026-12-01 起用 schedule 和 games 双页补校历缺失日期，沿用逐校赛果补查。赛季、梯队、场数和对阵均须符合，排除重复同日同对手和待定对手。不要用 Phelps Prep 关联 National。测试见 high-school-coverage.test.cjs。
