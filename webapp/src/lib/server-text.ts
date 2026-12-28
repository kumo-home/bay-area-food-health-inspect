import { lang } from './lang';

/** Server only speaks Chinese; English version here for reference. server-text.test.ts checks for any
 * missing entries. */
const EXACT: Record<string, string> = {
  // County descriptions
  '唯一有百分制分数的县。牌色只看严重违规，和分数是两回事。只保留最近两年。': 'The only county with a 100-point score. Placard color depends on major violations only, not on the score. Covers the last two years.',
  '没有官方分数，只有通过 / 有条件通过 / 关停；≈ 是估算分。2025 年 7 月后公开记录明显变少，近期名单可能不全。': 'No official score, only pass / conditional pass / closure; ≈ marks an estimate. Far fewer records have been published since July 2025, so the recent list may be incomplete.',
  '没有官方分数；≈ 是估算分。只能列出“最新结果仍是黄/红牌”的店，已复查通过的不会出现。': 'No official score; ≈ marks an estimate. Only places whose latest result is still yellow or red can be listed, so places that have since passed do not appear.',
  '没有官方分数；≈ 是按严重违规标记算的估算分。常缺现场描述。': 'No official score; ≈ is an estimate based on the major-violation flags. Inspector findings are often missing.',
  '没有分数，信息太少也不估算。只收录有违规的检查，所以查不到不代表没检查过。不含 Berkeley。': 'No score, and too little detail to estimate one. Only inspections with violations are published, so no record does not mean no inspection. Berkeley is not included.',
  '没有分数。县网站不允许批量查询，所以不列名单，只能在搜索栏或店的明细里一家一家查。': 'No score. The county site does not allow bulk lookups, so there is no list here. Look places up one at a time in their details or in the search bar.',
  '只收录 King County（西雅图、Bellevue、Redmond 等），不含 Everett、Tacoma 和 Bremerton 所在的县。颜色是门口贴的评级，由县里按最近几次例行检查评定；超市、学校等没有评级。县里只公开扣了多少分，不公开检查员写的内容。公开数据还会漏掉一些关门，原因要到县里的关门名单看。': 'Covers King County only (Seattle, Bellevue, Redmond and others), not the counties of Everett, Tacoma and Bremerton. The color is the rating posted at the door, which the county bases on the last few routine inspections. Grocery stores and schools are not rated. The county publishes penalty points but not what the inspector wrote. The data also leaves out some closures; the county’s list of closures gives the reasons.',
  // Reason for not scoring
  '红牌/关停不估分': 'red placards and closures are not estimated',
  '没有牌色结果': 'no placard result',
  '违规明细不完整': 'violation details are incomplete',
  '有多条违规对不上检查项目': 'several violations do not match an inspection item',
  '没写明哪条是严重违规': 'the record does not say which violation was major',
  '列出的违规和黄牌对不上': 'the listed violations do not fit a yellow placard',
  '不是例行检查，不估分': 'not a routine inspection',
  '可能是复查或其他检查，不估分': 'this may be a re-inspection or another kind of visit',
  '没写检查类型，也没有违规明细，不估分': 'no inspection type and no violation details',
  // Check visited restaurants
  '这是你选的登记门店': 'This is the registered place you chose',
  '这个地址没有同名的登记，可能换过店名或用公司名登记': 'No registration with this name at this address. It may have been renamed or registered under a company name',
  'Contra Costa 不批量查询，请单独问或打开官方查询页': 'Contra Costa does not allow bulk lookups. Please use the official search page',
  'Contra Costa 不批量查询，请打开官方查询页': 'Contra Costa does not allow bulk lookups. Please use the official search page',
  '缺少城市，请补齐 city 后再批量查询': 'The city is missing, so this place cannot be looked up',
  // Error
  '请写门牌号、街名和城市。': 'Please enter the street number, street and city.',
  '这个县不能按日期列出名单。': 'This county cannot be listed by date.',
  '今天查 Contra Costa 的次数用完了，请到官方网站查。': 'Today’s Contra Costa lookups are used up. Please use the official site.',
  '请写店名，或者门牌号和街名。': 'Enter a name, or a street number and street.',
  'Contra Costa 只能到官方网站查。': 'Contra Costa can only be looked up on the official site.',
  '地点编号的格式不对。': 'The place IDs are not valid.',
  '没有找到 GOOGLE_MAPS_API_KEY，请先写进仓库根目录的 .env。': 'GOOGLE_MAPS_API_KEY was not found. Add it to .env in the repository root first.',
  '没有找到 data/timeline_restaurants.csv。': 'data/timeline_restaurants.csv was not found.',
  '缺少店名。': 'The restaurant name is missing.',
  '门店编号不对。': 'The place ID is not valid.',
  '格式不对。': 'The request format is not valid.',
  '参数不对。': 'The request parameters are not valid.',
  '演示模式不读取真实时间线，请去掉 --demo 再导入。': 'Demo mode does not read real timelines. Restart without --demo to import yours.',
  '演示模式不联网查地址。': 'Demo mode does not look up addresses.',
  '县里的网站暂时没有回应，请稍后再试。': 'The county site is not responding. Please try again later.',
  '操作太频繁，请过十分钟再试。': 'Too many requests. Please try again in ten minutes.',
  '没有这个地址。': 'Not found.',
  '没有这个文件。': 'File not found.',
  '只能从本机打开。': 'This page can only be opened on this computer.',
  '请用电脑终端里显示的完整地址打开（带 ?k= 的那个）。': 'Please open the full address shown in the terminal on the computer (the one with ?k=).',
  '访问码不对，请用电脑终端里显示的完整地址重新打开。': 'Wrong access code. Please open the full address shown in the terminal on the computer.',
  '网页还没有构建：在 webapp/ 里运行 npm install && npm run build。': 'The page has not been built. Run npm install && npm run build in webapp/.',
  '内部错误，详情见终端。': 'Internal error. See the terminal for details.',
  '服务器出错了，请稍后再试。': 'Server error. Please try again later.',
  '请从本页面操作。': 'Please use this page to do that.',
  '请求太大或是空的。': 'The request is empty or too large.',
};
const PATTERNS: [RegExp, string][] = [
  [/^地点太多了，一次最多 (\d+) 个。$/, 'Too many places. The limit is $1 at a time.'],
  [/^这个地址有 (\d+) 个名字相近的许可证，只列了一个$/, 'This address has $1 permits with similar names; only one is shown'],
  [/^门牌号没对上，县里登记的地址是 (.*)，请核对$/, 'The street number does not match. The county lists $1, please check'],
  [/^找到 (\d+) 家同名门店，门牌号都没对上$/, 'Found $1 places with this name, but none has this street number'],
];
export const REDACTED = '[邮箱已隐藏]';

/** Return raw data without comparison rather than show nothing. */
export function serverText(zh: string): string {
  if (lang() === 'zh') return zh;
  const hit = EXACT[zh];
  if (hit) return hit;
  for (const [re, en] of PATTERNS) if (re.test(zh)) return zh.replace(re, en);
  return zh.replaceAll(REDACTED, '[email hidden]');
}
