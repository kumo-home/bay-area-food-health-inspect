# 饭前查 · Bay Area ForkCheck

这里是饭前查的产品首页，包含地图、Skill 和 MCP 的交互示例。示例使用固定的公开检查快照，查最新记录请打开正式地图。

本机可直接打开 `public/index.html`。用本目录下的 `mobile.html` 切换预览尺寸与横竖屏。查看正式地图、仓库和公开报告需要联网。

[打开饭前查](https://food.cloud-kumo-home.com/) · [返回项目首页](../README.md)

## 在同一 Wi-Fi 下预览

在仓库根目录执行以下命令。macOS 上若 Wi-Fi 接口不是 en0，请替换为对应接口。

```sh
wifi_ip=$(ipconfig getifaddr en0) &&
  python3 -m http.server 8916 --bind "$wifi_ip" --directory forkcheck-home/public
```

用同一 Wi-Fi 下的手机打开终端显示的地址。地址末尾加 `#phone` 直达手机教程，加 `?area=seattle#phone` 查看西雅图示例。预览期间保持电脑唤醒，完成后按 Ctrl+C 停止。请只在可信的局域网使用，只提供 `public/` 目录。

改了 `style.css` 或任何一个脚本后，把 `index.html` 里所有的 `?v=` 数字一起加 1。`http.server` 不告诉浏览器缓存多久，浏览器可能把旧脚本和新页面混着用，表现为图变了、动效没反应。线上每次都会重新核对，没有这个问题。

本地 HTTP 预览用于验证布局和交互。测试真实的主屏幕快捷方式时，在教程里打开正式地图，再从浏览器的分享菜单添加。教程里的模拟手机不会操作你的设备。

## 交付与构建

`public/` 就是线上的首页，已包含浏览器可直接加载的脚本、地图底图、字体和许可证。构建地图时，`webapp/tools/landing.mjs` 把它原样复制到 `webapp/dist/` 根目录，两个地区的地图在各自的子目录。带 `?shop=` 或 `?county=` 的旧链接由 `theme.js` 跳到湾区地图。

首页默认西雅图地图同时上线。如果首页要先上线，把 `public/home.js` 里的 `seattleReady` 改成 `false`，页面会改回「尚未上线」的说明。

只有修改 React 组件时才需要从本目录进入 `components/` 运行 `npm ci` 和 `npm run build`，重新生成 `public/assets/progress.js`。

## 中英文

`public/lang.js` 在首屏前决定语言，规则和保存位置都和地图相同（`webapp/src/lib/lang.ts`）：浏览器语言里有中文就显示中文，否则显示英文。手动选过的语言存在 localStorage 的 `lang`，首页和两张地图共用。切换按钮在电脑的右上角、手机的菜单里，页脚也有一个。切换后页面重新载入，停在原来的位置。

改文案时两种语言一起改：

- `index.html`：正文写成相邻的 `class="zh"` 和 `class="en"`，属性写成 `aria-label="中文" data-en-aria-label="English"`。没有脚本时显示中文。
- `home.js` 和 `records.js`：写成 `tr('中文', 'English')`。英文里要标重点的短语加到 `home.js` 的 `phrases`。

标题的梗没有直译。中文是「是啊，吃什么？」，英文是 “Dunno, where do you wanna eat?”。检查员的原文一直保留英文，中文界面不翻译地址和店名。

## 可以试的操作

- 右上角日月按钮立即切换明暗主题。城市水彩和三格漫画都有单独的夜间配色，违规原文中的重点使用粗体、暖色和划线。旁边的菜单可以恢复跟随系统，选择保存在浏览器里，和地图共用同一个设置。
- 在首页搜索「鼎泰丰」「UME Tea」「Great Mall」或「Marufuku」，选中建议、点地图气泡打开详情。可使用方向键和回车。输入未命中样本的店名时，可跳转到完整地图继续搜索。
- 点奶茶漫画的任一格，切换 UME Tea 分店、地图定位、检查记录和讲解。评分面是三幅奶茶街景，事件面是三幅检查示意图。点「翻面看事件」、地图标记、检查卡或左右拖动卡片，三格漫画会与检查卡同步翻转。切换分店时会保留当前视角。打开 Great Mall 的 UME Tea，点按或左右拖动检查卡。事件面会联动改变标记。切换不同检查日期，展开英文节选或查看官方报告。手机上，详情面板可以从任意位置上下拖，按松手速度停在低、中、全屏三档。拉到全屏后滑动滚动内容，从顶部下拉收回。点把手切换档位，返回关闭详情。
- 全页共用一个评分/事件视图，默认评分。在首屏地图、近期问题的开关上切换，或者翻任意一张检查卡，其他演示都会跟着换（`home.js` 里的 `setMode`）。
- 近期问题可切换评分和事件。点筛选，按黄牌、红牌、后续通过情况和问题类型筛选。点列表与地图可相互定位，再点店名或气泡看报告。手机上可以左右滑动下方列表。地图为南湾局部离线底图，支持按钮缩放和拖动，手机上保留竖向滚动。
- 事件红光遵循地图的 90 天规则，以快照日期为准。仅在最新检查发现问题、未见后续通过记录时显示。已经通过复查的事件用虚线表示。切换评分和事件时，图标依次翻面；点选时事件卡片在地图和列表里都完全展开；筛选时留下的店滑到新位置。系统开启减少动态效果后，红光保持静态，其余直接显示结果。
- 模拟对话可选收藏、单店、分店比较、近期红牌和西雅图。收藏场景会模拟助手连接已授权的小红书、整理最近 200 条收藏、匹配 3 家分店和查询检查记录。收藏和连接过程均为虚构，全程不读取真实账号。点「已查看 200 条收藏」可以重新核对分店地址。点回答里的店名只打开报告摘要，点「报告」可查看官方 PDF。西雅图场景提供 King County 原始记录链接。
- 助手先逐条显示查询和结果，再收成一行，点开可以回看，然后逐字写出回答。对话支持暂停、继续、显示全部和重播，滚出视野或隐藏页面时暂停。开启减少动态效果后直接显示摘要。
- 手机教程中只分 iPhone 和 Android，iPhone 的 Safari 与 Chrome 共用一套步骤。点步骤跳到对应画面，点手机里的分享或菜单、添加到主屏幕、确认名称、打开图标，也会同步显示当前步骤。仅是交互示意，实际步骤取决于手机和浏览器版本。切换湾区或西雅图时，手绘城市、手机内底图、分店、教程第一步和地址同步切换。湾区可以扫码或点链接。西雅图同样可以扫码或点链接打开 `https://food.cloud-kumo-home.com/seattle/`。可用 `index.html?area=seattle#phone` 直接预览。
- 接入说明在页面末尾。Skill 气泡可复制消息。MCP 先选地区，再复制克隆、切换到仓库根目录和安装依赖的命令。已克隆过的用户只需在根目录执行最后一行。具体客户端配置见项目文档。网页不会执行这些命令。

## 数据边界

快照采集于湾区当地时间 2026 年 12 月 26 日。样本含 Santa Clara 县 15 家店，每家最多保留 3 次公开检查。本周演示固定在 12 月 20 至 26 日，11 家店、12 次黄牌或红牌检查。Deccan Morsels 与 Burma Roots 在 12 月 21 日被要求关停，次日复查通过。未见后续通过只代表快照中缺少这类记录。

西雅图的手机演示使用 U Village 鼎泰丰的 3 次公开检查。门口评级 Good、检查合格和扣 0 分是不同字段。图钉的 100 是由 100 减去扣分换算。

摘要是对公开记录的人工摘述。英文节选仅展示部分观察，完整结论见对应报告。同一周有两次检查时，列表把问题分别写在各自的日期下。牌色、官方分数、复查、历史问题分开处理。事件展示黄牌和红牌的主要类别，绿牌报告也可能记录违规。

数据来自 [Santa Clara 县](https://data.sccgov.org/d/2u2d-8jej)、[项目地图](https://food.cloud-kumo-home.com/sf-bay-area/) 与 [King County](https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa/explore/query/SELECT%20%60inspection_date%60%2C%60inspection_result%60%2C%60inspection_score%60%2C%60violation_type%60%2C%60violation_description%60%2C%60violation_points%60%2C%60inspection_type%60%2C%60name%60%20WHERE%20%60business_id%60%20%3D%20%22PFE-PR-3142760%22%20ORDER%20BY%20%60inspection_date%60%20DESC/page/filter)。未请求个人位置、聊天或收藏，未加载 Google Places 或 AI 服务。

## 动效与手机教程

- `public/motion.js` 是自写的动效，没有依赖，手感对照正式地图：详情面板、分段滑块（对应 `webapp/src/components/Segmented.tsx`）、图标翻面、列表移动、数字滚动、逐字回答和检查卡的倾斜。
- [React Bits Stepper](https://reactbits.dev/components/stepper) 负责分享、添加和打开三个步骤。保留官方受控步骤和过渡逻辑，中文标签、配色、勾选图标及焦点按本页调整。示例地图和检查单保持挂载。步骤仅为演示，网页不会替用户操作系统。
- [Motion springValue](https://motion.dev/docs/spring-value) 控制分店标签和手机教程里 iPhone、Android 选中标记的横向位置与宽度。连续点击时直接修改目标，改变窗口尺寸时立即对齐。系统选择减少动态效果时，直接切换。
- [React Bits CountUp](https://reactbits.dev/text-animations/count-up) 依旧用于模拟读取 200 条收藏。靠近交互区域才加载共用的本地 assets/progress.js，约 98 KiB gzip。加载失败会保留可操作的文字步骤、数字和原生选中样式。第三方许可见 assets/progress-LICENSE.txt。
- 内含的 React Bits 组件随本网站使用，请保留许可声明。
- [Google 的 iPhone 和 iPad 说明](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DiOS&hl=zh-Hans)指出，如果没有可用的网页应用，快捷方式会在默认浏览器中打开。模拟器展示其中一种结果，不保证每台手机都能全屏运行。

## 界面参考

- [mapcn Store Locator](https://mapcn.vercel.app/blocks/store-locator) 和 [Mapbox Store Locator](https://docs.mapbox.com/help/demo-apps/store-locator-web-app/) 的门店列表、选择状态和地图定位。
- [Motion Tab Select](https://motion.dev/examples/js-tab-select) 的选中标记移动。选项切换时由 Motion 控制横向移动，普通淡入继续使用 Web Animations。
- [Magic UI iPhone](https://magicui.design/docs/components/iphone) 的实机比例演示和 [Animated List](https://magicui.design/docs/components/animated-list) 的顺序展示。演示内容支持真实点按、跳过与重播。
- 手机教程按 [iPhone 15 Pro 屏幕规格](https://support.apple.com/en-us/111829) 等比缩放可视区域，边框单独计算。Android 演示采用 412 × 915 的参考比例。菜单为简化示意。

## 资源和文件

地图使用 [OpenFreeMap](https://openfreemap.org/) 提供的 [OpenMapTiles](https://openmaptiles.org/) 矢量瓦片和 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 的地图资料。用 Web Mercator 在本地渲染两套灰色 WebP 底图。按样本坐标投影，密集位置使用偏移标记。离线原型没有完整的全湾区数据和正式地图的连续瓦片缩放。

assets 下的 bay-waterfront.svg、sound-waterfront.svg 是两张城市风景，tea-milpitas.svg、tea-castro.svg 和 tea-stanford.svg 为评分面街景，tea-clock.svg、tea-probe.svg 和 tea-report.svg 为事件面插图。橘色帽子上的徽章呼应短片里的小笼包。街景采用地标组合，表现的是周边特色。检查漫画仅作示意，具体发现和复查结论以文字及报告为准。

首屏的「是啊，」用站酷快乐体（SIL OFL，许可见 assets/kuaile-LICENSE.txt），「吃什么？」沿用页面标题字体。`index.html` 中的小海豹会抬头，依次想到小笼包、奶茶和拉面，呼应下方的鼎泰丰、UME Tea 和 Marufuku 示例。首次打开时播放，移入标题、轻点海豹或用键盘激活可重播。开启减少动态效果后，标题和海豹保持静止。

`assets/kuaile.woff2` 只含「是啊，」和英文标题的 “Dunno,”。如果手写部分需要新字，请用 [ZCOOL KuaiLe](https://github.com/google/fonts/tree/main/ofl/zcoolkuaile) 原字体重新裁剪。示例命令为 `pyftsubset ZCOOLKuaiLe-Regular.ttf --text='是啊，Duno,' --flavor=woff2 --layout-features='*' --output-file=public/assets/kuaile.woff2`。

保留原项目的绿色餐叉放大镜、事件符号和主题色。Instrument Sans 和 Tabler 图标的许可见 assets。index.html 定义页面顺序，style.css 负责主题与布局，lang.js 在首屏前确定语言，theme.js 在首屏前确定主题，records.js 为公开样本，motion.js 是共用动效，home.js 管理演示状态，mobile.html 仅作设计预览。
