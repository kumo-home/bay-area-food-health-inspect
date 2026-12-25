/**
 * 常见连锁品牌的中文名，和县里登记的英文名。places.json 里的 aliases 是从中英文都写的招牌学来的，
 * 招牌只写英文的品牌（HEYTEA、MIXUE）学不到，在这里手工补。只收品牌通用的中文名，不收单独的店。
 * 英文名只留大写字母和数字，按开头比对。
 */
const NAMES = `
喜茶 HEYTEA|蜜雪冰城 MIXUE|霸王茶姬 CHAGEE|沪上阿姨 AUNTEAJENNY|茶话弄 CHAHALO|奈雪的茶 NAISNOW|茉莉奶白 MOLLYTEA|瑞幸咖啡 LUCKINCOFFEE|库迪咖啡 COTTICOFFEE
鹿角巷 THEALLEY|日出茶太 CHATIME|麻古茶坊 MACUTEA|迷客夏 MILKSHA|万波岛屿红茶 WANPO|八方云集 BAFANGDUMPLING|刘一手 LIUYISHOU|杨国福麻辣烫 YGFMALATANG
藏寿司 KURASUSHI KURAREVOLVINGSUSHI|一风堂 IPPUDO|丸龟制面 MARUGAME|味千拉面 AJISEN|吉野家 YOSHINOYA|巴黎贝甜 PARISBAGUETTE|多乐之日 TOUSLESJOURS|快乐蜂 JOLLIBEE
星巴克 STARBUCKS|蓝瓶咖啡 BLUEBOTTLE|皮爷咖啡 PEETS|麦当劳 MCDONALDS|肯德基 KFC|必胜客 PIZZAHUT|汉堡王 BURGERKING|赛百味 SUBWAY|达美乐 DOMINOS|塔可贝尔 TACOBELL|塔可钟 TACOBELL
温蒂汉堡 WENDYS|福来鸡 CHICKFILA|五兄弟汉堡 FIVEGUYS|芝乐坊 CHEESECAKEFACTORY|熊猫快餐 PANDAEXPRESS|酷圣石 COLDSTONE|哈根达斯 HAAGENDAZS|开市客 COSTCO|大华超市 99RANCH
`;
export const BRANDS = NAMES.trim().split(/[|\n]/).map((x) => x.trim().split(' ') as [zh: string, ...en: string[]]);

/**
 * 整个品牌改了名，县里还是旧名。搜新名字时也列出旧名的登记，并写明可能是改名前的。
 * Matcha Toko：whatnow.com 2026 年 11 月报道 Matcha Cafe Maiko 全部门店改名。
 */
export const RENAMED: { now: string; was: string }[] = [{ now: 'Matcha Toko', was: 'MATCHACAFEMAIKO' }];
