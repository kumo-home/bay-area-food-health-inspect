/**
 * Add Chinese chain names for brands with English-only signs, which places.json cannot infer. Match
 * prefixes of uppercase alphanumeric registered names. Keep individual locations out of this list.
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
 * Show older registrations for renamed chains and flag the possible name change. In November 2026
 * whatnow.com reported that Matcha Cafe Maiko had rebranded as Matcha Toko.
 */
export const RENAMED: { now: string; was: string }[] = [{ now: 'Matcha Toko', was: 'MATCHACAFEMAIKO' }];
