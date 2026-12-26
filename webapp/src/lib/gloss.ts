/**
 * Combine common restaurant terms and pinyin to infer English names when sign data is missing. Keep
 * business-specific aliases separate.
 */
const WORDS = `
北京 BEIJING PEKING|上海 SHANGHAI|台北 TAIPEI|台湾 TAIWAN TAIWANESE|香港 HONGKONG HK|澳门 MACAU MACAO|广州 GUANGZHOU CANTON|广东 GUANGDONG CANTON
四川 SICHUAN SZECHUAN SZECHWAN|成都 CHENGDU|重庆 CHONGQING CHUNGKING|湖南 HUNAN|湖北 HUBEI|武汉 WUHAN|西安 XIAN|兰州 LANZHOU|天津 TIANJIN|东北 DONGBEI NORTHEAST
云南 YUNNAN|贵州 GUIZHOU|桂林 GUILIN|新疆 XINJIANG|山西 SHANXI|陕西 SHAANXI|山东 SHANDONG|江南 JIANGNAN|江西 JIANGXI|杭州 HANGZHOU|苏州 SUZHOU|南京 NANJING NANKING
潮州 CHAOZHOU CHIUCHOW TEOCHEW|客家 HAKKA|福建 FUJIAN FUKIEN|海南 HAINAN|长沙 CHANGSHA|敦煌 DUNHUANG|东京 TOKYO|大阪 OSAKA|越南 VIETNAM|新加坡 SINGAPORE
中华 CHINA CHUNGHWA|中国 CHINA|亚洲 ASIA ASIAN|东方 ORIENTAL ORIENT EAST|金山 GOLDENGATE GOLDEN|加州 CALIFORNIA|唐人街 CHINATOWN|长城 GREATWALL
小 LITTLE SMALL MINI XIAO|大 BIG GREAT GRAND DA|新 NEW XIN|老 OLD LAO|金 GOLDEN GOLD KAM JIN|银 SILVER|红 RED|黑 BLACK|白 WHITE|绿 GREEN|龙 DRAGON LONG LOONG|凤 PHOENIX|虎 TIGER|熊猫 PANDA
牛 OX COW NIU|羊 LAMB SHEEP|鸭 DUCK|鸡 CHICKEN|鱼 FISH|虾 SHRIMP PRAWN|蟹 CRAB|鹅 GOOSE|猪 PIG PORK|花 FLOWER|莲 LOTUS|竹 BAMBOO|梅 PLUM MEI|桃 PEACH|茶 TEA CHA|月 MOON|星 STAR|山 MOUNTAIN SHAN|海 OCEAN SEA HAI
一 ONE 1|二 TWO 2|三 THREE 3|四 FOUR 4|五 FIVE 5|六 SIX 6|七 SEVEN 7|八 EIGHT 8|九 NINE 9|十 TEN 10|百 HUNDRED|千 THOUSAND
皇 IMPERIAL EMPEROR KING ROYAL|王 KING WANG WONG|皇后 EMPRESS QUEEN|宫 PALACE|皇宫 PALACE|城 CITY CHENG|园 GARDEN|花园 GARDEN|楼 HOUSE TOWER|胡同 ALLEY HUTONG|小巷 ALLEY|家 HOME HOUSE JIA|妈妈 MAMA MOM|奶奶 GRANDMA|外婆 GRANDMA|幸福 HAPPY HAPPINESS XINGFU|快乐 HAPPY|好 GOOD HAO|美 MEI BEAUTIFUL|香 FRAGRANT AROMA XIANG|味 TASTE FLAVOR WEI|辣 SPICY|麻辣 MALA SPICY|永和 YONGHE YUNGHO|豆腐 TOFU|豆浆 SOY|厨房 KITCHEN
水饺 DUMPLING|饺子 DUMPLING|包子 BAO BUN BUNS|火锅 HOTPOT|面馆 NOODLE|拉面 NOODLE RAMEN|牛肉面 BEEFNOODLE|米线 NOODLE|烧烤 BBQ BARBECUE|点心 DIMSUM
`;
/** Words in restaurant names indicating type often appear on one side but not the other; matching them
 * works better, but mismatches don't count as errors. */
const KINDS = '烧腊小馆 烧腊面家 烧腊店 烧腊 水果茶 茶铺 茶饮店 海鲜酒家 鱼翅酒家 海鲜餐馆 食品 自助火锅 老火锅 火锅 餐厅 餐馆 酒家 酒楼 饭店 饭馆 小馆 小吃 小厨 小炒 面馆 面家 面庄 拉面 刀削面 牛肉面 米线 米粉 粉面 面 粥 粥铺 清粥 粥粉面 饺子馆 饺子 水饺 包子 生煎包 小笼包 点心 烧烤 烤串 串串 烤鱼 酸菜鱼 麻辣烫 麻辣香锅 香锅 煲仔饭 饭团 快餐 简餐 美食 料理 海鲜 茶餐厅 茶室 茶饮 奶茶 甜品 糖水 冰室 饼家 饼屋 面包 蛋糕 川菜 川菜馆 湘菜 湘菜馆 粤菜 川湘 私房菜 家常菜 菜馆 食堂 食府 超市 超级市场 市场 总店 分店 专卖店 店 馆 轩 坊 阁 记'.split(' ').sort((a, b) => b.length - a.length);

const GLOSS = new Map(WORDS.trim().split(/[|\n]/).map((x) => x.trim().split(' ')).map(([zh, ...en]) => [zh!, en]));
export const isWord = (han: string) => GLOSS.has(han);
const LONGEST = Math.max(...[...GLOSS.keys()].map((k) => k.length));

/** Remove descriptor types: Zhang Fei Old Hot Pot -> Zhang Fei. Return unchanged if all are types. */
export function core(han: string): string {
  let out = han;
  for (let again = true; again;) {
    const kind = KINDS.find((k) => out.endsWith(k) && out.length - k.length >= 2);
    again = !!kind;
    if (kind) out = out.slice(0, -kind.length);
  }
  return out;
}

/** Try each English variant and transliterate consecutive unknown characters together. */
export function spell(han: string, pinyin: Map<string, string>): string[][] {
  const out: string[][] = [];
  let run = '';
  const flush = () => { if (run) out.push([run]); run = ''; };
  for (let i = 0; i < han.length;) {
    let n = Math.min(LONGEST, han.length - i);
    while (n && !GLOSS.has(han.slice(i, i + n))) n--;
    if (n) {
      flush();
      const word = han.slice(i, i + n);
      out.push([...GLOSS.get(word)!, sound(word, pinyin)].filter(Boolean));
      i += n;
    } else {
      const s = pinyin.get(han[i]!);
      if (!s) return [];
      run += s;
      i++;
    }
  }
  flush();
  return out;
}

export const sound = (han: string, pinyin: Map<string, string>) => [...han].map((c) => pinyin.get(c) ?? '').join('');

const ENGLISH = new Set('RESTAURANT CAFE KITCHEN HOUSE CUISINE BISTRO FOOD FOODS BAR GRILL EATERY SHOP HOT POT HOTPOT NOODLE NOODLES DUMPLING DUMPLINGS CHINESE INC LLC'.split(' '));
const LEADING = new Set('THE RESTAURANT CAFE IZAKAYA TRATTORIA OSTERIA TAQUERIA BRASSERIE PIZZERIA'.split(' '));
/** Strip descriptive prefixes and suffixes, e.g. Izakaya Rintaro becomes RINTARO. */
export function coreWords(words: string[]): string[] {
  let end = words.length;
  while (end > 1 && (ENGLISH.has(words[end - 1]!) || LEADING.has(words[end - 1]!))) end--;
  let start = 0;
  while (start < end - 1 && LEADING.has(words[start]!)) start++;
  return words.slice(start, end);
}
