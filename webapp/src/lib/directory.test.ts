import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { otherUnit, setWords, signs, street, suggest, type Tip, toEntry } from './directory';
import type { Shop } from './types';

let n = 0;
const shop = (name: string, address: string, city: string, at = 0, last = ''): Shop => ({ id: `scc:${++n}`, county: 'santa_clara', name, address, city, zip: '', lat: 37 + at, lng: -122, last });
const ALL = [
  shop('HAI DI LAO', '19409 STEVENS CREEK BL STE 100', 'CUPERTINO'),
  shop('KAJIKEN USA', '112 S B ST', 'SAN MATEO', 0.2),
  shop('TOWADA SUSHI', '112 S B ST', 'SAN MATEO', 0.2),
  shop('EXAMPLE CAFE', '112 S BAYSHORE BL', 'SAN MATEO', 0.3),
  shop("MC DONALD'S-1060", '1060 RENGSTORFF AV', 'MOUNTAIN VIEW', 0.05),
  shop("MCDONALD'S #7413", '345 BAY SHORE BLVD', 'SAN FRANCISCO', 0.7),
  shop("MCDONALD'S", '1150 S DE ANZA BL', 'SAN JOSE', 0.01),
  shop("MCDONALD'S", '1365 BLOSSOM HILL RD', 'SAN JOSE', 0.02, '2024-01'),
  shop("MCDONALD'S", '1365 BLOSSOM HILL RD', 'SAN JOSE', 0.02, '2026-01'),
  shop('7 LEAVES CAFE', '1743 BERRYESSA RD', 'SAN JOSE'),
  ...['A', 'B', 'C', 'D', 'E'].map((x) => shop(`${x} FOOD`, `10123 N WOLFE RD ${x}1`, 'CUPERTINO')),
].map((x) => toEntry(x));
const show = (tips: Tip[]) => tips.map((t) => (t.kind === 'shop' ? `${t.shop.name} @ ${t.shop.address}` : `[${t.title} ×${t.shops.length}]`));
const ask = (text: string) => show(suggest(ALL, text, [-122, 37]));

describe('店名提示地址', () => {
  it('空格、标点和分店号不影响，近的在前，其余收成一行', () => {
    expect(ask('haidilao')).toEqual(['HAI DI LAO @ 19409 STEVENS CREEK BL STE 100']);
    expect(ask('mcdonalds')).toEqual(["MCDONALD'S @ 1150 S DE ANZA BL", "MCDONALD'S @ 1365 BLOSSOM HILL RD", "MC DONALD'S-1060 @ 1060 RENGSTORFF AV", "[MCDONALD'S ×4]"]);
  });
  it('再打街名或城市就缩小范围', () => {
    expect(ask('mcdonalds rengstorff')).toEqual(["MC DONALD'S-1060 @ 1060 RENGSTORFF AV"]);
    expect(ask('mcdonalds blossom')).toEqual(["MCDONALD'S @ 1365 BLOSSOM HILL RD"]);
    expect(ask('mcdonalds san fran')).toEqual(["MCDONALD'S #7413 @ 345 BAY SHORE BLVD"]);
  });
  it('同一地址的同名登记留最近检查过的', () => {
    const [tip] = suggest(ALL, 'mcdonalds blossom', null);
    expect(tip!.kind === 'shop' && tip!.shop.last).toBe('2026-01');
  });
  it('错一个字母也能找到，中文和单个字母不提示', () => {
    expect(ask('kajikan')).toEqual(['KAJIKEN USA @ 112 S B ST']);
    expect(ask('海底捞')).toEqual([]);
    expect(ask('k')).toEqual([]);
  });
  it('数字开头的店名', () => expect(ask('7 leaves')).toEqual(['7 LEAVES CAFE @ 1743 BERRYESSA RD']));
});

describe('地址提示餐厅', () => {
  it('一个地址有几家就列几家', () => {
    expect(ask('112 S B St')).toEqual(['KAJIKEN USA @ 112 S B ST', 'TOWADA SUSHI @ 112 S B ST']);
    expect(ask('10123 North Wolfe')).toEqual(['[10123 N WOLFE RD A1 ×5]']);
  });
  it('同一栋楼登记成两个城市时合在一起，别的城市的同名地址不合', () => {
    const list = [shop('X ONE', '2855 STEVENS CREEK BL', 'SANTA CLARA'), shop('Y TWO', '2855 STEVENS CREEK BL', 'SAN JOSE', 0.001), shop('Z THREE', '2855 STEVENS CREEK BL', 'CUPERTINO', 0.1)].map((x) => toEntry(x));
    expect(show(suggest(list, '2855 stevens', [-122, 37]))).toEqual(['[2855 STEVENS CREEK BL ×2]', 'Z THREE @ 2855 STEVENS CREEK BL']);
  });
  it('没打完的街名、后缀和城市', () => {
    expect(ask('112 S')).toHaveLength(2);
    expect(ask('19409 Stevens Creek Boulev')).toHaveLength(1);
    expect(ask('19409 Stevens Creek Blvd Cuper')).toHaveLength(1);
    expect(ask('19409 Stevens Creek Blvd, Cuper')).toHaveLength(1);
    expect(ask('19409 Stevens Creek Blvd, San')).toEqual([]);
    expect(ask('112 N B St')).toEqual([]);
  });
});

it('地址写法和服务器一致', () => {
  expect(street("60 Third Ave")).toMatchObject({ number: '60', core: '3RD', suffix: 'AV' });
  expect(street('10123 N WOLFE RD 2074')).toMatchObject({ way: 'N', core: 'WOLFE', suffix: 'RD' });
  expect(street('1 THE EMBARCADERO')).toMatchObject({ core: 'EMBARCADERO' });
  expect(street("517 O'Farrell St")).toEqual(expect.objectContaining({ core: 'OFARRELL' }));
  expect(street('Pier 39')).toBeNull();
});

describe('招牌名、中文名和登记名不同', () => {
  const sign = (name: string, address: string, city: string, kind: number, also: string[] = []) => toEntry({ ...shop(name, address, city), id: '', sign: kind }, also);
  const list = [
    toEntry(shop('MEI GARDEN', '1706 N MILPITAS BL', 'MILPITAS')),
    toEntry(shop('TAIWAN PORRIDGE KINGDOM RESTAURANT', '20956 HOMESTEAD RD STE A1', 'CUPERTINO')),
    toEntry(shop('QUICKLY #12', '1 MAIN ST', 'SAN JOSE')),
    toEntry(shop('SHANG YU LIN', '20956 HOMESTEAD RD # D', 'CUPERTINO')),
    sign('Shang Yu Lin 上宇林', '20956 Homestead Rd', 'Cupertino', 1),
    sign('The Porridge 小劉清粥', '1706 N Milpitas Blvd', 'Milpitas', 2, ['Taiwan Porridge']),
    sign('Taiwan Porridge - Fremont', '34137 Fremont Blvd', 'Fremont', 3),
  ];
  const names = (text: string) => suggest(list, text, null).flatMap((x) => (x.kind === 'shop' ? [x.shop.name] : [])).sort();
  beforeAll(() => setWords('劉刘', [['小刘清粥', 'TAIWANPORRIDGE', 'THEPORRIDGE'], ['快可立', 'QUICKLY']]));
  afterAll(() => setWords('', []));
  const all = ['TAIWAN PORRIDGE KINGDOM RESTAURANT', 'Taiwan Porridge - Fremont', 'The Porridge 小劉清粥'].sort();

  it('中文简繁都能搜，英文名也带出登记名不同的分店', () => {
    for (const text of ['小刘清粥', '小劉清粥', '清粥', 'taiwan porridge']) expect(names(text)).toEqual(all);
    expect(names('小刘清粥 fremont')).toEqual(['Taiwan Porridge - Fremont']);
    expect(names('快可立')).toEqual(['QUICKLY #12']);
    expect(names('粥')).toEqual([]);
  });
  it('只来补中文名的，平时不重复出现', () => {
    expect(names('shang yu lin')).toEqual(['SHANG YU LIN']);
    expect(names('上宇林')).toEqual(['Shang Yu Lin 上宇林']);
  });
  it('按地址查时以县里的登记为准，县里没有才列招牌名', () => {
    expect(names('1706 N Milpitas')).toEqual(['MEI GARDEN']);
    expect(names('34137 Fremont')).toEqual(['Taiwan Porridge - Fremont']);
  });
  it('现查时另外列出地图上的店', () => {
    expect(signs(list, 'taiwan porridge', null).map((s) => s.name).sort()).toEqual(['Taiwan Porridge - Fremont', 'The Porridge 小劉清粥']);
  });

  it('没有招牌数据时，用拼音和常见字词猜英文名', () => {
    setWords('', [], { SHAN: '山', CHENG: '城', LA: '辣', MEI: '妹', ZI: '子', XIAO: '小', TAI: '台', BEI: '北', WAN: '湾', HUANG: '皇', HOU: '后' });
    const more = [toEntry(shop('SHANCHENG LAMEIZI HOT POT', '286 BARBER CT', 'MILPITAS')), toEntry(shop('LITTLE TAIPEI CAFE', '1 A ST', 'FREMONT')), toEntry(shop('BOBA QUEEN', '2 A ST', 'FREMONT')), toEntry(shop('TAIWAN BENTO', '3 A ST', 'OAKLAND'))];
    const guess = (text: string) => show(suggest(more, text, null));
    expect(guess('山城辣妹子火锅')).toEqual(['SHANCHENG LAMEIZI HOT POT @ 286 BARBER CT']);
    expect(guess('小台北')).toEqual(['LITTLE TAIPEI CAFE @ 1 A ST']);
    expect(guess('皇后酒楼')).toEqual([]);
    expect(guess('台湾小吃')).toEqual([]);
    expect(show(suggest([...more, toEntry(shop('TIAN JIN DUMPLINGS', '4 A ST', 'OAKLAND')), toEntry(shop('TIANJIN BAKERY', '5 A ST', 'OAKLAND'))], '天津水饺', null))).toEqual(['TIAN JIN DUMPLINGS @ 4 A ST']);
  });
  it('没有确认还在营业的名字，比别的都更像时才列', () => {
    const old = [sign('Yuexiang', '2832 San Bruno Ave', 'San Francisco', 4), sign('Sergeant Ma', '185 Berry St Ste 1500', 'San Francisco', 4), toEntry(shop('SERGEANT MARKET', '1 A ST', 'OAKLAND'))];
    expect(show(suggest(old, 'yuexiang', null))).toEqual(['Yuexiang @ 2832 San Bruno Ave']);
    expect(show(suggest(old, 'sergeant ma', null))).toEqual(['Sergeant Ma @ 185 Berry St Ste 1500', 'SERGEANT MARKET @ 1 A ST']);
    expect(show(suggest(old, 'sergeant', null))).toEqual(['SERGEANT MARKET @ 1 A ST']);
  });
  it('几个词连着写的店名排在前面', () => {
    const more = [toEntry(shop('BAGEL STREET CAFE', '6762 BERNAL AVE', 'PLEASANTON')), toEntry(shop('TS BAGEL CAFE', '927 MAIN ST B', 'PLEASANTON'))];
    expect(show(suggest(more, 'bagel cafe', null))[0]).toBe('TS BAGEL CAFE @ 927 MAIN ST B');
  });
  it('公路的几种写法算同一条', () => {
    const more = [toEntry(shop('BAR AUKLET LLC', '11180 STATE ROUTE 1', 'POINT REYES STATION')), toEntry(shop('OTHER', '11180 HIGHWAY 12', 'NOVATO'))];
    for (const text of ['11180 CA-1', '11180 Highway 1, Point Reyes Station', '11180 hwy 1,']) expect(show(suggest(more, text, null))[0]).toEqual('BAR AUKLET LLC @ 11180 STATE ROUTE 1');
  });
  it('开头说明种类的词可以没有登记', () => {
    const more = [toEntry(shop('RINTARO', '82 14TH ST', 'San Francisco')), toEntry(shop('IZAKAYA YOKI', '900 BUSH ST', 'San Francisco'))];
    expect(show(suggest(more, 'Izakaya Rintaro', null))).toEqual(['RINTARO @ 82 14TH ST']);
  });
  it('打错字也要从词头对上，短词不能只对上长词的开头', () => {
    const more = [toEntry(shop('BLU SEA INVESTMENTS LLC', '1 A ST', 'OAKLAND')), toEntry(shop('GOOD SAMARITAN CENTER', '2 A ST', 'OAKLAND')), toEntry(shop('STARBUCKS', '3 A ST', 'OAKLAND')), toEntry(shop("MISTER JIU'S", '28 WAVERLY PL', 'San Francisco'))];
    const find = (text: string) => show(suggest(more, text, null));
    expect(find('esme')).toEqual([]);
    expect(find('saam')).toEqual([]);
    expect(find('starbcks')).toEqual(['STARBUCKS @ 3 A ST']);
    expect(find('mister juis')).toEqual(["MISTER JIU'S @ 28 WAVERLY PL"]);
  });
  it('招牌只写英文的连锁品牌，用通用的中文名也能找到', () => {
    const more = [toEntry(shop('HEYTEA SUNNYVALE', '302 W EL CAMINO REAL', 'SUNNYVALE')), toEntry(shop('BLUE BOTTLE COFFEE', '1 A ST', 'OAKLAND')), toEntry(shop('KFC', '2 A ST', 'OAKLAND'))];
    expect(show(suggest(more, '喜茶', null))).toEqual(['HEYTEA SUNNYVALE @ 302 W EL CAMINO REAL']);
    expect(show(suggest(more, '肯德基', null))).toEqual(['KFC @ 2 A ST']);
    expect(suggest(more, '咖啡', null)).toEqual([]);
  });
  it('品牌改了名，用新名字找到旧名的登记，并标明', () => {
    const more = [toEntry(shop('MATCHA CAFE MAIKO - KIOSK', '2855 STEVENS CREEK BL # 9254', 'SANTA CLARA')), toEntry(shop('BONBON MATCHA', '439 WAVERLY ST', 'PALO ALTO'))];
    for (const text of ['Matcha Toko', 'matcha tok', 'matcha toko santa clara']) {
      expect(suggest(more, text, null)).toMatchObject([{ kind: 'shop', shop: { name: 'MATCHA CAFE MAIKO - KIOSK', now: 'Matcha Toko' } }]);
    }
    expect(signs(more, 'matcha toko', null).map((s) => s.now)).toEqual(['Matcha Toko']);
    expect(suggest(more, 'matcha toko oakland', null)).toEqual([]);
    expect(suggest(more, 'matcha cafe maiko', null)).not.toHaveProperty('0.shop.now');
    expect(show(suggest(more, 'matcha', null))[0]).not.toContain('undefined');
  });
  it('单元号两边都写了又不同，才算另一家', () => {
    expect(otherUnit('2709 Stoneridge Dr #102', '2709 STONERIDGE DR #101')).toBe(true);
    expect(otherUnit('185 Berry St Ste 1500', '185 BERRY ST')).toBe(false);
    expect(otherUnit('20956 Homestead Rd Ste A1', '20956 HOMESTEAD RD # A1')).toBe(false);
  });
});
