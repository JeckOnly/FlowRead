# FlowRead 隐私政策 / Privacy Policy

最后更新：2026-12-29

FlowRead 是一个开源浏览器扩展（[源代码](https://github.com/JeckOnly/FlowRead)）。开发者**不运营任何服务器**，不收集、不接收、不出售任何用户数据，也没有统计、广告或追踪代码。

## 在你的设备上处理和保存的数据

- **网页内容**：扩展在本机读取你浏览的网页文字，用离线词典判断并注释生词。这一步不联网。
- **设置与词表**：扩展在本机保存设置和词表，并将词汇水平、熟词本、生词本及分片校验信息写入 `chrome.storage.sync`。如果你在 Chrome 中启用了扩展同步，Chrome 会通过 Google 账号将这些数据同步到其他设备。关闭浏览器的扩展同步后，新增修改只在本机保存。其他偏好、网站列表、API Key 与登录信息不参与同步。开发者不会接收同步内容。导入和导出 JSON 在本机完成，导入后的词条按相同规则同步。
- **API Key 与登录令牌**：你填写的 API Key，以及用 ChatGPT 登录后得到的访问令牌、刷新令牌和账号信息（姓名、邮箱，仅用于在设置页显示当前账号），只保存在本机的 `chrome.storage.local`。
- **AI 结果缓存**：AI 返回的注释结果缓存在本机的 IndexedDB 中，用来避免重复请求。

## 释义包下载

在设置中把释义语言选为日语或韩语时，扩展会从 GitHub（`raw.githubusercontent.com`）下载对应的释义包，下载完成后存放在本机。这只是普通的文件下载，请求里不含任何个人数据或浏览内容。和访问任何网站一样，GitHub 会看到请求来源的 IP 地址。

## 只在你使用 AI 功能时才会发送的数据

AI 功能默认不启用。只有在你配置了大模型，并主动点击「AI 语境解释」或开启「AI 优化注释」后，扩展才会把以下内容**直接**发给**你自己选择的服务**，中间不经过开发者：

- 你点选或划选的词语、它所在的句子和前后各一句，以及你设定的词汇水平；
- 开启「AI 优化注释」时：当前阅读附近段落的文字、词典初筛出的候选生词，以及你设定的词汇水平。

使用 **API Key** 时，扩展按当前功能的列表请求你选中的接口。接口失败或限流时，扩展会按该功能的顺序尝试后续接口，同一段文字可能发送给多个已选服务商并分别计费。每个请求只携带目标配置的密钥。仅保存到配置库的接口不会收到网页文字。获取模型列表和测试连接只访问当前填写的接口，不附带网页文字。限流恢复时间保存在本机的 `chrome.storage.session` 中。

使用 **ChatGPT 账号** 时，数据发往 OpenAI（`api.openai.com`），计入你的 ChatGPT 套餐用量。API Key 模式下，如果你主动开启 ChatGPT 回退，当前功能列表中的接口全部失败或限流后，相关文字也会发送给 OpenAI 并计入套餐用量。该选项默认关闭。

这些数据的处理受相应服务商的隐私政策约束。

## Sign in with ChatGPT

登录通过 OpenAI 的 OAuth（PKCE）流程完成，你的密码只在 OpenAI 页面输入，扩展看不到。退出登录时，扩展会先请求 OpenAI 撤销刷新令牌，再清除本机保存的令牌。你也可以随时在 ChatGPT 设置中断开 FlowRead。

## 朗读

朗读使用浏览器自带的语音合成（Web Speech API）。所用声音由浏览器和操作系统提供，具体是否联网取决于你选择的声音。

## 联系

问题和建议请提交到 [GitHub Issues](https://github.com/JeckOnly/FlowRead/issues)。

---

**English summary.** FlowRead has no backend and collects no data. Chrome can sync your vocabulary level and both word lists across devices through your Google Account when extension sync is enabled. Other preferences, site lists, API keys and OAuth tokens stay local. The developer receives no synced data. Page text is processed locally with an offline dictionary. AI features are off by default. When you use them, the selected word with nearby sentences, or nearby paragraph text if "AI-optimized annotation" is on, is sent with your vocabulary level to the providers you select for that feature or to OpenAI when you use ChatGPT. A failure or rate limit may cause the same text to be sent to the next selected provider, which may charge separately. Each API key request uses only the destination profile’s key. If you enable ChatGPT fallback, the text may also be sent to OpenAI and count toward your ChatGPT plan after all selected endpoints fail or are rate limited. This option is off by default. Browsing text is never sent to unassigned profiles or included in connection tests or model listing requests. Choosing Japanese or Korean glosses downloads that gloss pack from GitHub (raw.githubusercontent.com); the request carries no personal data or browsing content. Nothing is sent to the developer. Nothing is sold or used for advertising or tracking.
