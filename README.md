# FlowRead

Chrome / Edge 扩展（Manifest V3）：按你的词汇量给英文新闻和视频网站上的生词加中文注释、美式音标和发音，点词可调用大模型结合上下文解释。原生 JS，无构建步骤。

开源协议：[MIT](LICENSE) · 隐私政策：[PRIVACY.md](PRIVACY.md)

## 安装

**手动安装**（Chrome / Edge 通用）
1. 下载并解压源码，或克隆本仓库。也可以解压 `dist/flowread-1.2.0.zip`，在第 3 步直接选择解压后包含 `manifest.json` 的目录。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启「开发者模式」。
3. 点「加载已解压的扩展程序」，选择项目中的 `extension/` 目录。
4. 首次安装会自动打开设置页。

**查词与隐私**　基础注释在本机完成。配置 AI 后，划选短语或词典未收录的词再点「注」，会直接把选文和上下文发给已选模型。开启「AI 优化注释」后，阅读附近的段落也会自动发送。接口切换时多个服务商可能收到相同文字。详见[隐私政策](PRIVACY.md)，也可在设置的「AI 模型」或「关于」中查看。

## 词表同步与迁移

FlowRead 会把**词汇水平、熟词本和生词本**写入 `chrome.storage.sync`，本机另存一份供离线使用。其他设置、网站列表、API Key 和登录信息均不参与同步。两台电脑需要安装同一扩展 ID 的版本，使用同一个 Chrome 账号并开启扩展同步。开发者模式下须分别加载扩展。未启用浏览器同步时，数据只保留在本机。

- **查看用量**　打开「设置 → 我的词本」。容量条显示 Chrome 同步区实际占用，无法据此确认另一台设备是否已经收到数据。总限额 100 KB，单项 8 KB。长词表按 UTF-8 字节数分片，不压缩。超限后修改仍保存在本机，可以先导出备份，再精简词表并保存。
- **合并与删除**　首次遇到两份词表时取并集，冲突词归生词本。后续根据上次同步结果合并已知的新增、删除和分类变化。同一词在两端同时修改时本机尚未同步的改动优先。同步也会传播删除操作，建议定期「导出 JSON」另存备份。浏览器分批送达的数据会在完整性校验通过后生效。
- **从旧版迁移**　首次添加公钥会改变原来按目录路径生成的 ID。请在重载前用旧版「我的词本 → 导出 JSON」，记下词汇水平，保留旧版。加载新版后在「我的词本 → 导入 JSON」合并词表，另行设置词汇水平。JSON 格式不变，只包含两个词本、应用名称与导出时间。其他本地设置和登录信息不会随 ID 迁移。若已切换 ID，可把旧代码放回原目录，使用同一浏览器配置文件加载原先未设置 `key` 的版本，尝试读取仍保留的本地数据。
- **开发版 ID**　[manifest.json](extension/manifest.json) 的 `key` 是公开的开发公钥，解压版 ID 为 `gannlepdeldpedkgflgilonobmhmekac`。不要随意重新生成。商店版 ID 可能不同，发布前请按 [Chrome 公钥说明](https://developer.chrome.com/docs/extensions/reference/manifest/key) 核对并提前导出词表。

## 界面语言与释义语言

- **界面语言**：简体中文、繁體中文、English、日本語、한국어。默认跟随浏览器，也可以在设置页右上角「界面语言」手动切换，已打开的网页不用刷新就会生效。
- **释义语言**（设置页「注释样式」→「释义语言」）　中文、日语、韩语词典随扩展安装和更新，可随时离线切换。首次安装时，浏览器界面为日语或韩语会默认使用对应释义，其余默认中文。更新不会覆盖已选语言。旧版下载的词典缓存不再使用。
- 判断哪些词是生词，始终用英文词频；释义包只决定显示什么释义。包里没有的词照样加下划线，词卡提示可以用 AI 解释。AI 解释和 AI 释义跟随释义语言输出。界面为繁体、释义为中文时，AI 输出繁體中文。

| 释义包 | 大小 | 词数 | 覆盖率（词频前 2 万） |
|---|---|---|---|
| 日语 `extension/glosspacks/ja/` | 0.68 MB | 16,591 | 71% |
| 韩语 `extension/glosspacks/ko/` | 0.46 MB | 12,626 | 56% |

释义包由英文维基词典里日语、韩语词条的英文释义**反查**生成（例如 関税 的释义是 "tariff; customs duty"，于是 tariff → 関税），许可为 CC BY-SA 4.0，见 [extension/glosspacks/LICENSE.md](extension/glosspacks/LICENSE.md)。重新生成：

```bash
mkdir -p /tmp/wikt && cd /tmp/wikt
curl -LO https://kaikki.org/dictionary/Japanese/kaikki.org-dictionary-Japanese.jsonl   # 385 MB，只在构建时下载
curl -LO https://kaikki.org/dictionary/Korean/kaikki.org-dictionary-Korean.jsonl       # 205 MB
cd - && python3 -I tools/build_gloss_pack.py ja /tmp/wikt/kaikki.org-dictionary-Japanese.jsonl
python3 -I tools/build_gloss_pack.py ko /tmp/wikt/kaikki.org-dictionary-Korean.jsonl
```

脚本会更新 `extension/glosspacks/index.json` 中的版本、大小、SHA-256、词条数和覆盖率。发布新版扩展时一并分发词典。常用词的反查结果可能包含少见义项，词卡最多列出三个候选。

- 文案总表：[tools/i18n_table.py](tools/i18n_table.py)，key 对应（简体, 繁體, English），日语、韩语在同一文件的 `JA` / `KO` 里；生成时校验五种语言 key 和占位符一致。改完后运行 `python3 -I tools/i18n_table.py`，生成 `extension/_locales/*/messages.json`。
- 运行时：[extension/lib/i18n.js](extension/lib/i18n.js) 直接读取 messages.json，以支持手动切换（`chrome.i18n` 只能跟随浏览器）。页面用 `data-i18n` / `data-i18n-title` / `data-i18n-aria` 标注；content script 从后台取当前语言的文案。
- manifest 的名称、说明使用 `__MSG_appName__` / `__MSG_appDesc__`，两个商店会按语言显示。各语言的商店详细说明见 [store/listing-i18n.md](store/listing-i18n.md)。
- 测试会校验五种语言的 key 完全一致、占位符数量一致（`tests/i18n.spec.js`）。

## 支持的网站与权限

默认只在指定的英文新闻和视频网站上运行，列表见 [extension/lib/sites.js](extension/lib/sites.js)：CNN、NBC News、CNBC、Reuters、BBC、Google 新闻、WSJ、YouTube、NYT、Guardian、AP、Bloomberg 等，共 28 个站点。这个列表与 `manifest.json` 的 `content_scripts.matches` 和 `host_permissions` 一致，测试会校验三者没有分叉。安装时不申请 `<all_urls>`。扩展通过 `optional_host_permissions` 按需申请以下权限。
- **所有网站**：在工具栏弹窗或设置页「支持的网站」点「在所有网站启用」，Chrome 询问一次后，后台用 `chrome.scripting.registerContentScripts` 注册覆盖 `http(s)://*/*` 的内容脚本（排除已由 manifest 注入的默认网站），并立即注入当前标签页。设置页里关掉开关会注销脚本并撤销授权。
- **单个网站**：点击工具栏图标时，扩展用 `activeTab` 临时读取当前网页的地址。点「只在此网站启用」后，浏览器只为该网站请求授权。已启用的网站可在设置页「支持的网站」里移除。
- **自定义 API 地址**：在设置页保存配置、获取模型列表或测试连接时申请。没授权就直接调用的话，会给出明确的中文提示。

YouTube：页面文字和视频字幕都会注释。字幕用浅色释义，不做 AI 优化，点击字幕里的词不会触发播放器。被 `-webkit-line-clamp` 截断行数的标题（YouTube 侧栏、Google 新闻卡片等）只加下划线、不加释义，以免撑高行距把末行挤掉。

## 目录

```
extension/            ← 扩展本体（加载这个目录）
  manifest.json
  background.js       service worker（module）：消息路由、AI 流式解释、OAuth 回调兜底
  lib/
    settings.js       默认值、档位、滑杆刻度（options / popup / background 共用）
    dict.js           离线词典懒加载为 Map、词形还原、示例词、40 词小测
    ai.js             提示词、语境解释、段落注释、失败切换与 IndexedDB 缓存
    api-profiles.js   API Key 预设、模型思考参数与功能列表
    api-options.js    配置库编辑器、功能页签与拖动排序
    api-queue.js      跨页面并发、优先级与单接口限流
    openai-compat.js  A. API Key：OpenAI 兼容 Chat Completions（SSE）
    chatgpt.js        B. Sign in with ChatGPT：PKCE、JWKS 验签、串行刷新、撤销、Responses API
    sse.js            SSE 解析与错误对象
  content.js/.css     扫描正文、注释、词卡（Shadow DOM）、划词、复制去注释
  options.* popup.* callback.* ui.css
  data/dict.tsv       56,743 词，4.4 MB（ECDICT 精简 + CMUdict 美式 IPA）
  data/forms.tsv      37,891 个变形 → 原形（含变形本身的美式 IPA）
tools/
  build_dict.py       从 ecdict.csv 重新生成 data/
  make_icons.py       生成图标
  smoke-real-sites.js 真实新闻站点冒烟检查（需联网）
tests/                Playwright 端到端测试 + 本地 mock 服务器
```

## 重新生成词典

```bash
curl -L -o /tmp/ecdict.csv https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv
curl -L -o /tmp/cmudict.dict https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict
python3 -I tools/build_dict.py /tmp/ecdict.csv /tmp/cmudict.dict
```

规则：只收纯字母词，且有词频（`frq`，没有则用 `bnc`）、考试标签或柯林斯星级；都没有排名的按考试标签/星级估算。释义最多 4 行，有通用释义时丢掉 `[计]`、`[网络]` 等专业释义。

格式在需求文档的基础上各加了一列：
- `dict.tsv`：`词 \t 音标(ECDICT) \t 释义 \t 词频排名 \t 考试标签 \t 美式IPA`
- `forms.tsv`：`变形 \t 原形 \t 变形的美式IPA`

美式 IPA 由 CMUdict 的 ARPAbet 转换而来，词频前 2 万的词覆盖 95%。重音符号按最大首音原则放在音节开头；按学习词典的惯例，主重音之后的次重音不标（tomato → /təˈmeɪtoʊ/）。ECDICT 自带的音标是老式写法、多偏英式，只在没有美式 IPA 时作为后备显示在词卡里。

## 测试

```bash
npm install
npm test                                  # 在临时浏览器配置中运行端到端测试
HEADED=1 npm test                         # 有界面运行
node tools/smoke-real-sites.js /tmp/out   # 真实站点检查，输出截图和 report.json
```

测试用 Playwright 加载 `extension/`，通过 `chrome.storage.local.devConfig` 把 OAuth 和 API 端点指向 `tests/mock-server.js`（127.0.0.1:18080）。mock 服务器只用于测试，扩展运行时直接调用 LLM API，不需要任何服务器。

可覆盖的开发配置（写到 `storage.local` 的 `devConfig`）：`authBase`、`issuer`、`apiBase`、`resource`、`port`（回调端口，默认 14551），以及单独的 `authorizeUrl` / `tokenUrl` / `jwksUrl` / `discoveryUrl`。

## API Key 模式下配置多个模型

1. 在「设置 → 大模型 → 使用 API Key」打开「配置库」。选择预设或自定义 OpenAI 兼容接口，填写基础地址、API Key、模型和并发上限。基础地址请省略 `/chat/completions`，建议使用 HTTPS。点击「获取模型列表」后，从「模型」下拉菜单中选择。若接口不提供列表或没有所需模型，可选择「手动输入模型 ID」。测试连接只请求当前编辑的接口，点击「保存」才写入本机。
2. 分别在「AI 注释」和「AI 解释」中添加配置。拖动左侧手柄或按上下箭头调整顺序，第一项是首选。移除列表项仅影响当前功能。编辑共享配置会影响使用它的两个列表。旧版单接口设置不会导入或参与请求。
3. 在支持的模型旁选择思考模式。两份列表分别保存，适合让注释关闭思考、让解释开启思考。「模型默认」省略思考参数。自定义地址和未识别的模型使用服务商默认值。
4. 想自动优化页面注释时，再打开「AI 优化注释」。只调整解释列表时，已打开网页的注释保持不变。

| 预设 | 模型 ID | 思考参数 |
| --- | --- | --- |
| [智谱](https://docs.bigmodel.cn/cn/guide/capabilities/thinking-mode) | `glm-4.7-flash` | `thinking.type` |
| [豆包](https://docs.volcengine.com/docs/ark/deep-thinking?lang=zh) | `doubao-seed-2-0-mini-260428` | `thinking.type` |
| [DeepSeek](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/) | `deepseek-flash` | `thinking.type` |
| [硅基流动](https://docs.siliconflow.cn/docs/api/chat-completions-post) | `Qwen/Qwen3.5-4B` | `enable_thinking`，具体版本的开关效果尚未实测 |

每个配置的**并发上限**为 1–16，同一配置在所有标签页和两个功能间共享。满额时排队，手动解释排在等待中的注释前面，已开始的请求继续执行。收到 HTTP 429 后仅暂停该配置，优先采用 `Retry-After`，否则从 15 秒开始逐次翻倍，最长 240 秒。冷却结束后，新请求恢复原顺序。

遇到网络故障、超时、接口错误、空回复、流中断或无效注释时，扩展会**按顺序切换**，每次请求每项最多尝试一次。备用接口满额时也排队。同一段文字可能发送给多个已选服务商并分别计费。解释中途切换会清空旧回答，关闭词卡会取消请求。如果全部失败，页面保留词典注释，词卡允许重试。

### 用 ChatGPT 账号作为最后的备用

登录 ChatGPT 并授权套餐用量、选好模型后，重新勾选「使用 API Key」。在 API Key 卡片底部打开「API Key 接口全部失败时，使用 ChatGPT 账号」。开关默认关闭，退出账号后会重置。

开启后，只有当前功能列表中的接口全部失败或限流时，才会把相关文字发送给 OpenAI，消耗 ChatGPT 套餐用量。注释和解释沿用各自在 ChatGPT 区域配置的模型和思考等级。接下来的请求仍从 API Key 列表开始。列表为空、并发排队、主动取消或测试连接时均不会触发回退。直接选择「使用 ChatGPT 账号」时，此开关不生效。

## 选择 ChatGPT 模型和思考等级

在「设置 → AI 模型 → 使用 ChatGPT 账号」完成授权后，可以给「AI 语境解释」和「AI 优化注释」分别选择模型和思考等级。即使用同一个模型，也可以给词卡选择「高」，给批量注释选择「低」。每行的「测试连接」都会使用该行的设置。选择后自动保存。

「模型默认」会省略 `reasoning.effort`。所有模型都可手动选择「即时」「最低」「低」「中」「高」「超高」「最高」，其中「即时」会显式发送 `none`。切换模型或刷新列表会保留已选档位。

账号接口列出的档位会标注「Api 显示支持」。未标注的档位也可以选择，点击该行的「测试连接」并成功后，会显示「实测支持」。扩展按模型 ID 和档位在本机记录测试结果，语境解释与优化注释共用。若接口后来列出这个档位，优先显示「Api 显示支持」。

修改解释设置后，下次请求词卡解释时生效。开启 AI 优化注释时，切换注释模型或思考等级会让已打开的网页重新获取附近段落的注释，未命中缓存时会消耗套餐用量。

## AI 优化注释（语境释义 + 难度分级）

接入大模型后，可在设置页或工具栏弹窗打开（默认关闭，用量会明显增加）。流程：

1. 词典照常先注释，即时显示；
2. 段落进入视口附近（约 1 屏）时，把段落原文、词典初筛的候选生词和读者水平一起发给模型，例如「词汇量约 4500 词，约四级水平，相当于 CEFR B1–B2」。相邻的短段落会合并，每次最多 4 段、2400 字符；
3. 模型返回 `{"items":[{p, text, gloss, level, kind}]}`，该段改按 AI 结果重新注释：
   - **去掉**：人名、地名、机构名，以及这个水平大概率认识或能猜出的词；
   - **保留**：确实超纲的候选，释义换成本句语境下的意思；
   - **补充**：熟词僻义（`kind: sense`，如 markets *brace* for → 准备应对）和短语动词、习语（`kind: phrase`，如 rule out、in the wake of），短语整体注释；
4. 词卡显示「语境义」、CEFR 等级（A1–C2）和类型（生词 / 熟词僻义 / 短语）。点开已有语境义的短语不会再自动请求；「我认识这个短语」会把短语加入熟词本。

规则：生词本里的词总会注释，即使模型没有选中；熟词本里的词和短语永不注释。模型返回的条目必须在原段落里原样出现，否则丢弃；同一表达重复返回时，保留更具体的类型。结果按「接入方式 + 实际返回结果的接口配置及地址 + 注释模型 + 思考设置 + 释义语言 + 词汇量档位（每 500 词一档）+ 段落原文」缓存在 IndexedDB。候选生词仅在未命中缓存时随段落发给模型，列表变化不影响缓存命中。关闭开关后回到纯词典注释。词卡里「AI 语境解释」的提示词也会带上读者水平。

## 注释样式

在弹窗的「注释方式」或设置页的「注释样式」中，可选择词上方小字、词下方小字、词后括注或只加下划线。设置页提供实时预览，可按当前模式的默认字号缩放注释（70%–180%）、调整不透明度（0%–100%），也可单独选择下划线颜色。「恢复默认样式」重置位置、字号、不透明度和颜色。

设置页「注释样式」→「释义颜色」：默认黑色，提供 7 个预设色和自定义取色器，附实时预览。颜色作用于所有中文释义，包括「AI 优化注释」生成的释义；美式音标保留自己的颜色，便于区分。改动后已打开的页面立即生效。在深色背景的网页上，如果所选颜色与背景的对比度低于 3:1（比如默认的黑色），会自动改用浅灰 `#e8e8e8`；反过来，在浅色网页上选了很浅的颜色，会改用深灰。

## 音标与发音设置

设置页「音标与发音」：
- **在注释中显示美式音标**（默认关）：注释显示为 `/ˈtɛrəfs/ 关税`，按页面上实际出现的词形注音，比如 tariffs 而不是 tariff。词卡里总会显示音标，标着「美」。
- **打开词卡时自动朗读**（默认关），以及**声音**（列出本机的英语声音，默认自动优先美式英语）、**语速**（0.5–1.5×）和「试听」。

「词上方小字」模式开启音标后注释会变宽。为了不把原文字距撑开，注释左对齐、可以向右溢出；同一行两个注释可能重叠时，才把后一个词往右推开，刚好够用为止。

## 设计说明

**谁来判断"生词"**：默认由本地词频排名 + 阈值 N + 熟词本/生词本判断，不经过大模型。这样即时、免费、离线可用、结果稳定，滑杆拖动立即生效。开启「AI 优化注释」后，词典结果作为初筛和兜底，最终取舍按模型的语境判断（见上文）。

**懒处理**：保留。词典注释很快，但长页面、无限滚动页面一次性改整页 DOM 没有必要，所以用 IntersectionObserver，上下各预取约 1.5 屏。AI 优化注释必须懒处理，否则一开页面就把整篇文章发给模型；它提前约 1 屏触发，用来掩盖模型延迟。动态内容用 MutationObserver 补扫。

**专有名词**：以下情况不注释：
- 词典里只有大写词条（London），或释义是人名、姓氏；
- 句中大写，且同时满足以下任一：词典里有同名大写词条（Turkey、Reeves）、词频超过 2 万、全页从未以小写出现；
- 和相邻的大写词连在一起（Matt Spivey、Mr. Trump）；
- 句首大写，且页面上多次以大写出现、从未以小写出现。

另外，Title Case 标题（NYT 风格）里的词按普通词判断。少量新闻高频、又恰好是普通英文词的人名（trump、pence、barr、xi）写死在 `NAME_HINTS` 里。

**OAuth 回调拦截**：用 declarativeNetRequest 动态规则把 `http://127.0.0.1:14551/auth/callback?…` 重定向到 `callback.html`。处理完最后一个待处理的授权回调后，扩展会尝试移除规则。若直接关闭授权页而未收到回调，规则可能保留。另外用 webNavigation 的 `onBeforeNavigate` 和 `onErrorOccurred` 兜底，按 `state` 去重。两条路径都有单独的测试。

## 与需求文档不同的地方

- `agent_name_hint` 用 **FlowRead**，没有沿用文档里的 `LexiNote`（看起来是旧名字）。
- 按 OpenAI 官方文档补充了以下处理：
  - 授权回调 `error=access_denied` 时提示"未开启套餐用量共享"；
  - 再次登录时，如果回调返回的 `client_id` 与已保存的不一致，就拒绝；
  - 再次登录时校验账号 `sub` 一致；需要换账号时用「使用其他账号登录」重新注册；
  - 退出登录后不再发送 `id_token_hint`（只发 `login_hint`）；令牌失效后重新登录时，会带上 `id_token_hint`；
  - 对 503 类错误（`usage_unavailable` / `user_unavailable`）有限次退避重试。
- 推理返回 401 时，先强制刷新一次令牌再重试；仍然 401（含 `subscription_sharing_invalid_user`）才清除令牌、要求重新登录。官方文档要求"确认失效后才要求重新登录"，这样做兼顾了两边。
- ChatGPT 账号模式用量超限后，AI 优化注释暂停 15 分钟；手动点「AI 语境解释」不受影响。

## 已知限制

- **AI 优化注释的效果没有用真实模型验证过**：测试里由 mock 返回固定结果，只验证了请求格式、取舍、渲染和缓存逻辑。提示词对真实模型的取舍效果（漏注 / 多注）需要接上你的 Key 后实际看看。
- **ChatGPT 登录**已通过真实账号手动验证。自动化测试使用本地模拟服务，不使用真实凭据。
- **YouTube 真实字幕**：YouTube 会给自动化浏览器返回空字幕文件（0 字节），所以真实字幕只能手动验证。字幕逻辑已用仿 YouTube 字幕结构的本地页面测过；真实播放器里确实有代码依赖的 `ytp-caption-window-container`。
- **NYT 和 Reuters**：它们对自动化浏览器显示"Verifying the device"人机验证，所以只用仿照它们 DOM 结构的本地页面做了测试，真实页面需要你手动验证。BBC 和 The Guardian 的真实文章页已检查：导航、页脚、代码块零注释，词卡正常，点链接里的词不会跳转。
- 「词上方小字」模式会增大有注释那几行的行高，这是 `<ruby>` 本身的特性；介意的话可以选「词后括注」或「只加下划线」。
- API Key 和令牌按需求存放在 `chrome.storage.local`。Chrome 默认允许 content script 读取这块存储，不过 content script 只读取设置相关的 key。
- 朗读效果取决于系统里有没有 en-US 语音。
- 少数生僻词 CMUdict 没有收录，这些词在注释里不显示音标，词卡里显示 ECDICT 的音标。

## 打包与上架

隐私政策以 [PRIVACY.md](PRIVACY.md) 为准。修改后运行 `python3 -I tools/build_privacy.py`，生成 [extension/privacy.html](extension/privacy.html)。扩展直接在「关于」中显示这份本地页面的正文。它也可单独部署到公开的 HTTPS 网址，供商店隐私政策字段使用。发布时保持两个版本同步。

打包需要 Python 3.9+ 和 Node.js 18+，无需安装第三方依赖。脚本直接读取当前 `extension/` 目录，包含尚未提交的改动和新增文件，跳过隐藏文件和隐藏目录。请先移走与发布无关的文件。

```bash
./tools/package.sh              # → dist/flowread-<version>.zip，manifest.json 位于根目录
python3 tests/test_package.py   # 在临时目录中运行打包回归测试
node store/make-assets.mjs      # 重新生成商店截图与宣传图（store/assets/）
```

脚本会检查文件保护头、JSON 和 JavaScript 语法、清单引用的资源、本地政策页、释义包许可及词典校验值，并回读 ZIP 逐文件比对。校验通过后才替换同版本的旧包。若打包失败，请修复报错后重新运行，避免误传旧包。

商店后台要填的各项内容（说明、权限理由、数据使用声明、隐私政策网址）：
- Chrome 应用商店：[store/listing.md](store/listing.md)
- Microsoft Edge Add-ons：[store/edge-listing.md](store/edge-listing.md)，用同一个 zip，另需 300×300 徽标 `store/assets/edge-logo-300.png`

在本机 Chrome 或 Edge 上运行测试时，用 `BROWSER_PATH` 指定浏览器。每项测试都使用独立的临时用户目录。正式版 Chrome 通过调试管道加载本地扩展。

```bash
BROWSER_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node node_modules/@playwright/test/cli.js test
BROWSER_PATH="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" npm test
```

## 第三方数据与许可

- [ECDICT](https://github.com/skywind3000/ECDICT)：英汉词典数据，MIT License，见 `extension/data/LICENSE-ECDICT.txt`
- [CMUdict](https://github.com/cmusphinx/cmudict)：美式发音数据，BSD-style License，见 `extension/data/LICENSE-CMUdict.txt`
