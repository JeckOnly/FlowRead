# FlowRead 隐私政策 / Privacy Policy

更新日期 2026-12-30 · [English](#english)

**查词和基础注释在设备上完成，无需账号或 AI。** FlowRead 开发者不运营接收你浏览内容的服务器，不出售用户数据，不投放广告，也不做行为追踪。使用同步、朗读或 AI 时，下列服务可能直接收到数据。

## 阅读与词本

- **网页和网站权限**　FlowRead 在默认支持的网站和你另行授权的网站上读取文字，识别生词并显示注释。点击工具栏图标时，扩展读取当前标签页的网址，以显示域名和管理网站授权。网站偏好保存在本机。你可以在设置中停用网站，或在浏览器的扩展程序管理页调整网站访问权限。
- **词本同步**　词汇水平、熟词本、生词本及同步校验信息保存在本机，并写入浏览器的扩展同步存储。开启扩展同步后，浏览器通过你的账号在设备之间同步这些数据。其他设置、网站列表、API Key 和登录信息不参与同步。你可以在「我的词本」中编辑或删除词条并保存，删除操作也会同步。JSON 导入和导出在本机完成，导入的词条按同样的规则同步。
- **内置词典**　中文、日语、韩语释义数据随扩展安装和更新。首次安装时会根据浏览器界面语言选择默认释义语言。你可以在「注释样式」中离线切换，扩展不会为查词或切换语言请求外部词典服务。
- **朗读**　浏览器或操作系统的语音服务会处理要朗读的词语。使用在线声音时，服务商可能收到这些文字。你可以选择本地声音，并关闭打开词卡时自动朗读的选项。

## AI 何时会收到网页文字

AI 需要先配置接口或登录并授权 ChatGPT。请求直接发往你为相应功能选定的服务商，不经过 FlowRead 开发者。请求包含词汇水平和释义语言等生成提示所需的信息。

- **在词卡点击「AI 语境解释」或「重新解释」**　发送词语、所在句子及相邻上下文。
- **划选短语或词典未收录的词，点击「注」**　会直接请求 AI 解释，发送选中文字及上下文，无需再点词卡里的 AI 按钮。仅划选文字不会触发这次请求。
- **打开「AI 优化注释」（默认关闭）**　阅读或滚动时自动发送视口附近需要注释的段落和候选生词。已命中缓存的段落可直接复用结果。

**关闭自动注释后，手动查词仍可能触发上述 AI 解释。** 在包含敏感信息的页面上，请先停用该网站的扩展功能或避免使用 AI。

- **API Key**　保存配置、获取模型列表或测试连接时，扩展可能请求相应主机的访问权限。保存配置本身不向接口发送网页文字。获取列表和测试连接会使用该接口的密钥，不附带网页内容。只有加入相应功能列表的配置才会接收该功能的网页文字。请使用可信的 HTTPS 接口。自定义 HTTP 接口不加密传输，可能暴露密钥和文字。
- **失败切换**　如果接口失败或限流，扩展会按你为该功能排列的顺序尝试其他接口。**多个已选服务商可能收到同一段文字并分别计费**。每个请求只使用对应接口的密钥。限流恢复时间保存在本次浏览器会话中。
- **ChatGPT**　使用 ChatGPT 账号时，相关文字发送给 OpenAI（`api.openai.com`），计入套餐用量。在 API Key 模式下，只有主动开启 ChatGPT 回退，并且该功能列表中的接口全部失败或限流时，才会尝试通过 ChatGPT 处理这次请求。回退默认关闭。

## ChatGPT 登录与退出

登录和授权在 OpenAI 页面完成，FlowRead 看不到你的密码。扩展使用 OAuth 和 PKCE，通过本地回调地址 `http://127.0.0.1:14551/auth/callback` 处理授权结果。扩展会为该回调路径设置重定向规则，处理完最后一个待处理的回调后尝试移除。直接关闭授权页时，规则可能保留。登录时会向 OpenAI 提供为当前安装随机生成的标识。再次使用原账号登录时，扩展会复用客户端标识，可能向 OpenAI 发送上次的邮箱和仍保留的 ID 令牌作为登录提示。

扩展在本机保存账号标识、姓名、邮箱和令牌，用于显示账号、验证身份和访问已授权的服务。退出时会尝试撤销刷新令牌，并清除本机的访问令牌、刷新令牌和 ID 令牌。**退出后仍保留安装标识、账号与客户端标识和邮箱**，方便再次登录。你也可以在 ChatGPT 设置中撤销授权。

## 保存期限与删除

- 设置、API Key 和登录信息保存在本机的 `chrome.storage.local`，扩展没有额外加密这些值。删除「配置库」中的配置可以移除对应的已保存密钥。仅从某个功能列表移除配置会保留密钥。
- AI 段落注释结果保存在本机 IndexedDB，以段落及相关配置的摘要作为索引。缓存达到 4,000 条时会清理最早的 1,000 条。关闭 AI 不会清空缓存。
- 未单独删除或自动清理的本地数据会保留到清除扩展数据或卸载时。已导出的文件需要自行删除。卸载不会代你删除第三方服务已收到的数据。同步副本、AI 请求和在线朗读记录的处理与保留期限由相应服务商决定。

如有疑问，请写信至扩展商店详情页列出的开发者邮箱。请勿附上密钥、令牌或敏感网页内容。

---

## English

Last updated December 30, 2026

**Basic word lookup and annotation work on your device without an account or AI.** The developer does not operate a backend that receives your browsing content, sell user data, serve ads or track your activity.

### Reading, dictionaries and sync

- FlowRead reads text on supported sites and sites you authorize to identify and annotate words. Opening the toolbar popup reads the active tab URL to display the domain and manage permissions. Site preferences stay on your device. Disable individual sites in settings or adjust site access in your browser.
- Your vocabulary level, known and learning lists, and sync checksums are stored locally and in browser extension sync storage. If extension sync is enabled, your browser syncs them through your account. Other settings, site lists, API keys and sign-in data are excluded. Edit or remove entries and save your lists to sync the changes. JSON imports and exports happen locally. Imported words follow the same sync rules.
- Chinese, Japanese and Korean dictionaries are included and updated with the extension. On first install, the default gloss language depends on the browser interface language. Lookups and language changes work offline without contacting an external dictionary service.
- Your browser or operating system handles pronunciation. Online voices may send the spoken text to a speech provider. You can choose a local voice or disable automatic playback.

### When AI receives text

After you configure an API or authorize ChatGPT, requests go directly to the providers you select for each feature. They include your vocabulary level and gloss language.

- Clicking the AI explanation or retry button sends the term and surrounding sentences.
- **Clicking 注 after selecting a phrase or a word missing from the dictionary starts an AI explanation immediately.** It sends the selection and its context without a second click. Selecting text alone does not trigger this request.
- AI-optimized glosses are off by default. When enabled, they automatically send nearby paragraphs and candidate words as you read or scroll, unless cached results are available. Turning this off still allows the two lookup actions above. Disable FlowRead on sensitive sites or avoid AI there.

Saving a profile, listing models or testing a connection may prompt for host access. These actions do not send page text. Model lists and connection tests use the selected endpoint’s key. Only profiles assigned to a feature receive its page text. Use trusted HTTPS endpoints. Custom HTTP endpoints can expose keys and text in transit.

If an endpoint fails or is rate limited, FlowRead tries the next selected endpoint in order. **Multiple providers may receive the same text and charge separately.** Each request uses only the destination profile’s key. Rate-limit timers are stored for the browser session. ChatGPT requests go to OpenAI (`api.openai.com`) and count toward your plan. Optional ChatGPT fallback is off by default and applies only after all endpoints for that feature fail or are rate limited.

### ChatGPT sign-in and storage

OpenAI handles sign-in and consent. FlowRead never sees your password. It uses OAuth with PKCE and a local callback at `http://127.0.0.1:14551/auth/callback`. FlowRead sets a redirect rule for this callback path and tries to remove it after the last pending callback. Closing the sign-in tab before the callback can leave the rule in place. OpenAI receives a random installation identifier. Returning sign-ins reuse a client ID and may send the previous email and a retained ID token to OpenAI as sign-in hints.

FlowRead stores account identifiers, name, email and tokens locally to display your account, verify identity and access authorized services. Signing out attempts to revoke the refresh token and clears local access, refresh and ID tokens. **Installation, account and client identifiers and email remain for later sign-in.** You can also disconnect FlowRead in ChatGPT settings.

### Retention and controls

Settings, API keys and sign-in data are stored in `chrome.storage.local` without additional encryption by FlowRead. Delete a profile from the library to remove its saved key. Removing it from a feature list keeps the key. AI paragraph annotations are cached locally in IndexedDB under a hash of the paragraph and relevant settings. At 4,000 entries FlowRead removes the oldest 1,000. Turning off AI does not clear this cache.

Other local data remains until removed, cleared or uninstalled. Delete exported files separately. Uninstalling does not erase data already received by third parties. Your browser sync, AI and speech providers govern their own processing and retention.

For questions, use the support email listed on the extension’s store page. Please omit credentials and sensitive page content.
