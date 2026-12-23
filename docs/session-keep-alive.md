# 保持登录（Keep me signed in）

2026-12-09 新增，覆盖 Amex 和 Chase。

## 为什么要加

查完 Amex 或 Chase 再去别的标签页搜索，回来时经常已被登出。银行的空闲超时通常只把带登录凭证的请求算作活动，在已加载的页面上阅读、滚动不发请求，也会被算成空闲。所以想保持登录，只能真的发请求。

## 行为

- 面板底部有一个按钮 **Keep me signed in for 1 hour**。点一次开始，按钮变成 **Stop keeping me signed in**，再点一次就停。
- 开始后立刻检查一次，之后每 4 分钟一次，从点击起满 60 分钟自动停止。一小时最多 15 个请求。
- 每次检查只发一个只读请求，用的都是已有的接口合约，没有新增接口：
  - Amex：卡片检测用的同源 `GET https://global.americanexpress.com/api/servicing/v1/member`。不走 functions 网关，所以不会碰到网关不带 CORS 头的 429。
  - Chase：页面自己最近一次 Offers 请求所对应那张卡的优惠列表 `GET`，复用页面捕获的请求头。响应只用来确认仍在登录，不会改动已保存的优惠、卡片选择或扫描时间。页面还没加载过 Chase Offers 时没有可用会话，第一次检查就停止，并提示先等 Offers 加载完。
- 检查和其他请求共用同一个标签锁和串行请求槽。以下情况本次检查跳过、不发请求，按原计划等下一次：本页正在扫描或添加、另一个标签页持有锁、处于 429 冷却期。
- 任何失败都会结束保持登录，在按钮下面显示原因，不自动重试：HTTP 401/403（多半已登出）、其他 HTTP 错误、网络故障（Chase 的登录跳转会表现为网络错误）、非 JSON、429、存储故障、用户点了 Stop。要继续就再点一次按钮。
- 状态只在当前页面内存里。刷新、关闭标签页、或者跳到另一个整页地址都会结束保持登录，页面加载后不会自动恢复。这样「页面加载后不自己发请求」这条仍然成立。

## 规则边界

CLAUDE.md 的「不自动跑」要求每个请求都能追溯到一次点击。保持登录的起点是用户的显式点击，时长有上限（60 分钟）、可以随时停、到点自动停、失败即停，是这条规则下明确允许的唯一定时请求。不要把它扩展成页面加载即开始、无上限、或跨刷新恢复。

## 代码位置

- `shared/runtime/session-keep-alive.js`：计时与生命周期（`createHubSessionKeepAlive`）。
- `shared/ui/session-keep-alive-control.js`：面板底部的按钮和状态行。
- `issuers/amex/amex-offer-lite/src/workflows/session-keep-alive.js`、`issuers/chase/chase-offer-lite/src/workflows/session-keep-alive.js`：各银行的单次检查。

## 离线验证

- `tests/build/session-keep-alive.test.cjs`：创建时不起计时器；立即检查一次后每 4 分钟一次，60 分钟后自动停止（共 15 次）；跳过不更新最后检查时间；失败即停且不重试；Stop 后到达的响应被忽略。
- `tests/amex/session-keep-alive.test.cjs`、`tests/chase/session-keep-alive.test.cjs`：请求的地址、方法和凭据模式；401、网络错误、429 都会停止；忙碌、其他标签页持锁、冷却期都会跳过；Chase 的检查不改动已保存优惠。
- `tests/amex/browser-session-keep-alive.cjs`：Chromium + `page.clock` 虚拟时间，按 role + name 点击按钮，验证页面加载不发请求、Stop 取消后续检查、一小时后自动结束。

这些都是合成数据回归，不代表银行网站的当前行为已经验证。

## 待现场验证

- 这两个只读请求能不能真的刷新银行的登录会话。如果银行另有专门的续期接口，或会话 cookie 只在某些请求上续期，这里的检查可能不起作用。
- 银行页面会不会在浏览器端自己计时，按鼠标和键盘的空闲时间直接登出。如果会，脚本的请求挡不住这种登出。
- Amex 和 Chase 的空闲超时具体是几分钟；4 分钟间隔是否够短。
- 银行的绝对会话时长（不管活不活跃，到点就登出）。保持登录绕不过这个时长。
- Chrome 后台标签页：定时器节流不影响 4 分钟间隔，但内存节省程序丢弃（discard）标签页后，保持登录会随页面一起结束。
- Amex Travel 等其他子域名的会话是否跟 `global.americanexpress.com` 共用。保持登录只在 `global.americanexpress.com` 的标签页里运行。
