"""Draw the architecture and workflow diagrams used by the skill and MCP READMEs.

GitHub shows an SVG as a static image (no scripts, no web fonts), so everything is plain
shapes and system fonts, with one file per GitHub theme. Edit the text or coordinates here,
then run from anywhere:

    python3 docs/diagrams/build.py            # writes into both folders
    python3 docs/diagrams/build.py some/dir   # writes all files into one folder (preview)
"""
import sys
from html import escape
from pathlib import Path

SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK SC','WenQuanYi Zen Hei',sans-serif"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'DejaVu Sans Mono','PingFang SC','Microsoft YaHei','Noto Sans CJK SC','WenQuanYi Zen Hei',monospace"
THEMES = {
    "light": dict(ink="#1f2328", mute="#59636e", line="#818b98", edge="#d1d9e0", panel="#f6f8fa", card="#ffffff",
                  acc="#0b6e63", accbg="#e6f5f1", accedge="#8accc0", chip="#d3ede7", solid="#1f2328", onsolid="#ffffff"),
    "dark": dict(ink="#f0f6fc", mute="#9ea7b3", line="#7d8590", edge="#3d444d", panel="#151b23", card="#212830",
                 acc="#6fd6c5", accbg="#10292a", accedge="#2c6c66", chip="#1c4544", solid="#f0f6fc", onsolid="#0d1117"),
}


class Canvas:
    def __init__(self, theme, height):
        self.t, self.h, self.o = theme, height, []

    def raw(self, s):
        self.o.append(s)

    def box(self, x, y, w, h, fill, stroke, r=8, dash=False):
        d = ' stroke-dasharray="5 4"' if dash else ""
        self.raw(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}"{d}/>')

    def text(self, x, y, s, size=13, fill=None, bold=False, mono=False, mid=False):
        extra = (' font-weight="600"' if bold else "") + (' text-anchor="middle"' if mid else "")
        self.raw(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill or self.t["ink"]}" '
                 f'font-family="{MONO if mono else SANS}"{extra}>{escape(s)}</text>')

    def card(self, x, y, w, h, name, *desc, mono=True, fill=None, stroke=None):
        """A box with a bold first line and muted lines below, vertically centred."""
        self.box(x, y, w, h, fill or self.t["card"], stroke or self.t["edge"], 6)
        top = y + (h - 17 - 21 * len(desc)) / 2 + 13
        self.text(x + 14, top, name, 14, bold=True, mono=mono)
        for i, line in enumerate(desc, 1):
            self.text(x + 14, top + 21 * i, line, 13, self.t["mute"])

    def chips(self, x, y, widths, gap, items, fill, ink, mono=False):
        for w, s in zip(widths, items):
            self.raw(f'<rect x="{x}" y="{y}" width="{w}" height="26" rx="5" fill="{fill}"/>')
            self.text(x + w / 2, y + 17.5, s, 12, ink, mono=mono, mid=True)
            x += w + gap

    def ask(self, x, y, w, h, s):
        """A question: the point where the workflow branches."""
        k = h / 2
        self.raw(f'<path d="M{x + k} {y}H{x + w - k}L{x + w} {y + k}L{x + w - k} {y + h}H{x + k}L{x} {y + k}Z" '
                 f'fill="{self.t["accbg"]}" stroke="{self.t["accedge"]}" stroke-linejoin="round"/>')
        self.text(x + w / 2, y + k + 5, s, 14, self.t["acc"], bold=True, mid=True)

    def path(self, d, color=None, dash=False, both=False, w=1.6):
        m = "a" if color else "l"
        extra = (' stroke-dasharray="5 4"' if dash else "") + (f' marker-start="url(#{m})"' if both else "")
        self.raw(f'<path d="{d}" fill="none" stroke="{color or self.t["line"]}" stroke-width="{w}" '
                 f'stroke-linejoin="round" marker-end="url(#{m})"{extra}/>')

    def svg(self, title):
        marks = "".join(
            f'<marker id="{i}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" '
            f'orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="{c}"/></marker>'
            for i, c in (("l", self.t["line"]), ("a", self.t["acc"])))
        body = "\n".join(self.o)
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 {self.h}" width="960" height="{self.h}" '
                f'role="img" aria-labelledby="title"><title id="title">{escape(title)}</title>'
                f'<defs>{marks}</defs>\n{body}</svg>\n')


def sources(c, x, y, w):
    """The county data sources panel shared by both architecture diagrams."""
    t, cw = c.t, (w - 48) / 2
    c.box(x, y, w, 190, t["panel"], t["edge"], 10)
    c.text(x + 18, y + 26, "各县官方数据源", 14, bold=True)
    for i, (n, d) in enumerate([("Socrata 开放数据", "Santa Clara、SF、Marin"), ("ArcGIS 图层", "Alameda"),
                                ("县门户接口", "San Mateo"), ("县网站表单", "Contra Costa，只做单店查询")]):
        c.card(x + 18 + (i % 2) * (cw + 12), y + 40 + (i // 2) * 68, cw, 60, n, d, mono=False)


COUNTIES = ["Santa Clara", "Alameda", "SF", "San Mateo", "Marin", "Contra Costa"]


def skill_architecture(t):
    c = Canvas(t, 972)
    # who calls it
    c.box(48, 24, 130, 60, t["card"], t["edge"], 30)
    c.text(113, 59, "用户", 15, bold=True, mid=True)
    c.box(340, 24, 200, 60, t["solid"], t["solid"])
    c.text(440, 59, "AI agent", 16, t["onsolid"], bold=True, mid=True)
    c.box(660, 24, 252, 60, t["card"], t["accedge"], dash=True)
    c.text(786, 49, "MCP 服务器", 14, bold=True, mid=True)
    c.text(786, 70, "引用同一份查询核心", 13, t["acc"], mid=True)
    c.path("M184 54H334", both=True)
    c.text(259, 44, "提问 / 回答", 13, t["mute"], mid=True)

    # skill folder
    c.box(24, 148, 912, 562, t["panel"], t["edge"], 12)
    c.text(586, 178, "skills/restaurant-health-inspection/", 14, bold=True, mono=True)

    # instructions
    c.text(48, 214, "说明文档：告诉 agent 怎么查、怎么写", 13, t["mute"])
    c.card(48, 228, 260, 76, "SKILL.md", "触发条件、查询步骤、状态含义")
    c.text(48, 338, "references/", 13, t["ink"], bold=True, mono=True)
    c.text(140, 338, "用到时再读", 13, t["mute"])
    for i, (n, d) in enumerate([("counties/", "六个县各自的规则和数据缺陷"), ("interpreting.md", "怎么解读检查结果"),
                                ("answer-style.md", "回答的结构和语气"), ("detailed-report.md", "怎么读官方 PDF 报告"),
                                ("company-cafeterias.md", "怎么查公司食堂")]):
        c.card(48, 352 + i * 67, 260, 58, n, d)

    # scripts
    c.text(340, 214, "scripts/", 13, t["ink"], bold=True, mono=True)
    c.text(408, 214, "负责取数据", 13, t["mute"])
    c.box(340, 228, 540, 98, t["card"], t["edge"], 6)
    c.text(354, 253, "health_lookup.py", 14, bold=True, mono=True)
    c.text(498, 253, "命令行入口，输出 JSON，只用 Python 标准库", 13, t["mute"])
    c.chips(354, 278, [80] * 6, 6.4, ["route", "lookup", "search", "health", "report", "recent"], t["panel"], t["ink"], True)

    # shared core
    c.box(340, 362, 540, 324, t["accbg"], t["accedge"], 10)
    c.text(358, 391, "bayarea_health/", 14, t["acc"], bold=True, mono=True)
    c.text(490, 391, "与 MCP 共用的查询核心", 13, t["acc"])
    c.card(358, 406, 504, 62, "service.py", "统一入口：城市对应到县、搜索门店、取检查历史", stroke=t["accedge"])
    c.box(358, 492, 504, 90, t["card"], t["accedge"], 6)
    c.text(372, 516, "adapters/", 14, bold=True, mono=True)
    c.text(460, 516, "六个县各一个适配器", 13, t["mute"])
    c.chips(372, 538, [84, 70, 48, 82, 60, 96], 7.2, COUNTIES, t["chip"], t["ink"])
    c.card(358, 606, 244, 62, "calcode.py", "加州食品法规条款对照", stroke=t["accedge"])
    c.card(618, 606, 244, 62, "common.py", "网络请求、缓存、统一格式", stroke=t["accedge"])

    # outside: cache and county sources
    c.box(48, 758, 260, 190, t["panel"], t["edge"], 10)
    c.text(66, 784, "本地缓存", 14, bold=True)
    for i, (n, d) in enumerate([("查询结果", "一小时内直接复用"), ("官方 PDF", "下载过的不再重复下载"),
                                ("已报告的检查", "定期监听时不重复提醒")]):
        c.text(66, 814 + i * 46, n, 13)
        c.text(66, 833 + i * 46, d, 13, t["mute"])
    sources(c, 340, 758, 540)

    # arrows
    c.path("M380 84V116H296V222")
    c.text(292, 108, "① 先读说明", 13, t["mute"])
    c.path("M510 90V222", both=True)
    c.text(522, 120, "② 运行命令，拿回 JSON", 13, t["mute"])
    c.path("M610 326V356")
    c.path("M610 468V486", t["acc"])
    c.path("M480 582V600", t["acc"])
    c.path("M740 582V600", t["acc"])
    c.path("M786 84V124H908V437H868", t["acc"], dash=True)
    c.path("M380 692V734H178V752", both=True)
    c.path("M610 686V752")
    return c.svg("Skill 架构图：AI agent 读说明文档，运行脚本查询六个县的官方数据")


def skill_workflow(t):
    c = Canvas(t, 966)
    mid = 480
    c.box(340, 24, 280, 48, t["solid"], t["solid"], 24)
    c.text(mid, 53, "用户问餐厅卫生情况", 14, t["onsolid"], bold=True, mid=True)
    # three kinds of question
    c.card(24, 140, 256, 84, "lookup --name", "按店名搜六个县", "适合问连锁店")
    c.card(340, 140, 280, 84, "route", "按城市找到负责检查的县")
    c.card(680, 140, 256, 84, "recent", "按县列出近期有问题的检查", "不含 Contra Costa")
    c.path("M480 72V134")
    c.path("M400 72V96H152V134")
    c.path("M560 72V96H808V134")
    c.text(162, 122, "没给城市", 13, t["mute"])
    c.text(490, 122, "给了城市", 13, t["mute"])
    c.text(818, 122, "问近期黄牌、关停", 13, t["mute"])
    # county
    c.path("M480 224V254")
    c.ask(340, 260, 280, 46, "属于支持的县吗？")
    c.card(84, 252, 206, 62, "不认识这个城市", "问用户在哪个城市或县", mono=False)
    c.card(680, 252, 256, 62, "不支持", "说明情况，给出查询渠道", mono=False)
    c.path("M340 283H296")
    c.path("M620 283H674")
    c.path("M310 252V182H334")
    c.raw(f'<path d="M290 268H310V252" fill="none" stroke="{t["line"]}" stroke-width="1.6"/>')
    c.path("M480 306V346")
    c.text(490, 331, "支持", 13, t["mute"])
    c.card(340, 352, 280, 62, "references/counties/", "读这个县的规则和数据缺陷")
    c.path("M480 414V440")
    c.card(340, 446, 280, 62, "lookup", "用店名或地址查门店和检查历史")
    # result
    c.path("M480 508V538")
    c.ask(340, 544, 280, 46, "查到了吗？")
    c.card(84, 524, 206, 86, "没查到", "换英文名、少几个词或用地址", "还没有就说明试过什么", mono=False)
    c.card(680, 536, 256, 62, "县网站连不上", "如实说明，不编造结果", mono=False)
    c.path("M340 567H296")
    c.path("M620 567H674")
    c.path("M187 524V477H334")
    c.text(197, 467, "再查一次", 13, t["mute"])
    c.path("M480 590V630")
    c.text(490, 615, "查到了", 13, t["mute"])
    # answer
    c.card(340, 636, 280, 84, "写回答", "按 answer-style.md 组织内容", "按 interpreting.md 解读结果",
           mono=False, fill=t["accbg"], stroke=t["accedge"])
    c.path("M52 224V678H334")
    c.path("M480 720V746")
    c.box(320, 752, 320, 48, t["solid"], t["solid"], 24)
    c.text(mid, 781, "结论、具体发现、官方链接", 14, t["onsolid"], bold=True, mid=True)
    c.path("M480 800V826")
    c.ask(340, 832, 280, 46, "用户还要完整报告？")
    c.card(24, 824, 266, 84, "report", "下载官方 PDF，逐条说明", "Santa Clara、Contra Costa")
    c.card(680, 824, 256, 84, "其他县", "San Mateo：用检查员原文", "其余：给官网链接或电话", mono=False)
    c.path("M340 855H296")
    c.path("M620 855H674")
    c.text(mid, 902, "不需要就到此结束", 13, t["mute"], mid=True)
    return c.svg("Skill 工作流图：从用户提问到写出回答")


def mcp_architecture(t):
    c = Canvas(t, 1206)
    # who calls it
    c.box(48, 24, 130, 60, t["card"], t["edge"], 30)
    c.text(113, 59, "用户", 15, bold=True, mid=True)
    c.box(340, 24, 200, 60, t["solid"], t["solid"])
    c.text(440, 59, "AI agent", 16, t["onsolid"], bold=True, mid=True)
    c.card(660, 24, 252, 60, "终端", "不经过 AI，直接调试", mono=False)
    c.path("M184 54H334", both=True)
    c.text(259, 44, "提问 / 回答", 13, t["mute"], mid=True)
    # MCP package
    c.box(24, 148, 912, 390, t["panel"], t["edge"], 12)
    c.text(48, 180, "bay-area-food-health-inspect-mcp/", 14, bold=True, mono=True)
    c.box(48, 200, 540, 118, t["card"], t["edge"], 6)
    c.text(62, 225, "server.py", 14, bold=True, mono=True)
    c.text(152, 225, "MCP 服务，提供 5 个只读工具", 13, t["mute"])
    c.chips(62, 242, [146, 154, 178], 8, ["lookup_restaurant", "search_restaurants", "get_restaurant_health"],
            t["panel"], t["ink"], True)
    c.chips(62, 276, [146, 248], 8, ["get_data_coverage", "list_recent_problem_inspections"], t["panel"], t["ink"], True)
    c.card(612, 200, 300, 118, "cli.py", "命令行入口", "返回和 MCP 工具一样的结果")
    c.card(48, 352, 864, 62, "service.py", "HealthService：检查参数，调用查询核心，把结果转成固定格式")
    c.card(48, 448, 408, 62, "models.py", "定义每个工具的输出格式")
    c.card(504, 448, 408, 62, "config.py", "从环境变量读取缓存位置、有效期和超时")
    # shared core
    c.box(24, 600, 912, 336, t["accbg"], t["accedge"], 12)
    c.text(48, 630, "skills/restaurant-health-inspection/scripts/bayarea_health/", 14, t["acc"], bold=True, mono=True)
    c.text(776, 630, "与 skill 共用的查询核心", 13, t["acc"])
    c.card(48, 648, 864, 62, "service.py", "统一入口：城市对应到县、搜索门店、取检查历史", stroke=t["accedge"])
    c.box(48, 738, 864, 88, t["card"], t["accedge"], 6)
    c.text(62, 763, "adapters/", 14, bold=True, mono=True)
    c.text(150, 763, "六个县各一个适配器", 13, t["mute"])
    c.chips(62, 784, [132.6] * 6, 8, COUNTIES, t["chip"], t["ink"])
    c.card(48, 854, 420, 62, "calcode.py", "加州食品法规条款对照", stroke=t["accedge"])
    c.card(492, 854, 420, 62, "common.py", "网络请求、缓存、统一格式", stroke=t["accedge"])
    # outside
    c.box(24, 992, 280, 190, t["panel"], t["edge"], 10)
    c.text(42, 1018, "本地缓存", 14, bold=True)
    for i, (n, d) in enumerate([("一小时内", "直接复用，不再联网"), ("超过一小时", "重新向官网取数据"),
                                ("官网连不上", "最多用七天内的旧数据")]):
        c.text(42, 1048 + i * 46, n, 13)
        c.text(42, 1067 + i * 46, d, 13, t["mute"])
    sources(c, 336, 992, 600)
    # arrows
    c.path("M440 90V194", both=True)
    c.text(452, 121, "stdio，在本机通信", 13, t["mute"])
    c.path("M786 84V194")
    c.path("M318 318V346")
    c.path("M762 318V346")
    c.path("M252 414V442")
    c.path("M708 414V442")
    c.path("M480 414V594")
    c.text(492, 574, "开发时直接引用，打 wheel 时复制进包", 13, t["mute"])
    c.path("M480 710V732", t["acc"])
    c.path("M258 826V848", t["acc"])
    c.path("M702 826V848", t["acc"])
    c.path("M164 942V986", both=True)
    c.path("M636 936V986")
    return c.svg("MCP 架构图：AI agent 通过本机 MCP 服务调用共享核心，查询六个县的官方数据")


def mcp_workflow(t):
    c = Canvas(t, 962)
    X = [72, 236, 400, 564, 728, 888]
    U, A, M, K, D, S = X
    for x in X:
        c.raw(f'<path d="M{x} 76V938" stroke="{t["edge"]}" stroke-width="1.4"/>')
    for x, s in zip(X, ["用户", "AI agent", "MCP 服务", "查询核心", "本地缓存", "县官网"]):
        solid, core = x == A, x == K
        c.box(x - 56, 24, 112, 48, t["solid"] if solid else t["accbg"] if core else t["card"],
              t["solid"] if solid else t["accedge"] if core else t["edge"], 24 if x == U else 8)
        c.text(x, 53, s, 14, t["onsolid"] if solid else t["acc"] if core else t["ink"], bold=True, mid=True)

    def send(a, b, y, s, mono=False, back=False, at=None, below=()):
        """An arrow between two lifelines; answers are dashed."""
        d = 1 if b > a else -1
        c.path(f"M{a + 2 * d} {y}H{b - 5 * d}", dash=back)
        x = at or (a + b) / 2
        c.text(x, y - 9, s, 12 if mono else 13, mono=mono, mid=True)
        for i, line in enumerate(below):
            c.text(x, y + 18 + 17 * i, line, 12, t["mute"], mono=True, mid=True)

    def step(x, y, s):
        c.box(x - 70, y, 140, 34, t["card"], t["edge"], 6)
        c.text(x, y + 22, s, 13, mid=True)

    send(U, A, 118, "这家店卫生怎么样？")
    send(A, M, 158, "lookup_restaurant", mono=True)
    step(M, 178, "检查参数")
    send(M, A, 246, "参数不对就返回", back=True, below=["invalid_argument"])
    send(M, K, 296, "lookup_place", mono=True)
    step(K, 316, "城市对应到县")
    send(K, M, 384, "不支持就返回", back=True, below=["unsupported_county", "unknown_city"])

    c.box(476, 446, 460, 308, t["accbg"], t["accedge"], 10)
    for x in (K, D, S):
        c.raw(f'<path d="M{x} 486V676" stroke="{t["accedge"]}" stroke-width="1.4"/>')
    c.text(494, 472, "先搜门店，再逐家取检查历史，每次取数据都这样做", 13, t["acc"], bold=True)
    send(K, D, 518, "查缓存")
    send(D, K, 556, "一小时内的直接用", back=True)
    send(K, S, 594, "没有或过期就请求", at=(K + D) / 2)
    send(S, K, 632, "最新数据", back=True, at=(D + S) / 2)
    send(K, D, 668, "写入缓存")
    c.box(494, 686, 424, 54, t["card"], t["accedge"], 6)
    c.text(508, 708, "官网连不上：改用七天内的旧数据，并标明不是最新", 13)
    c.text(508, 728, "旧数据也没有：返回 source_unavailable", 13, t["mute"])

    send(K, M, 790, "门店、历史、链接", back=True)
    step(M, 808, "转成固定格式")
    send(M, A, 876, "结构化结果", back=True)
    send(A, U, 916, "回答，附官方链接", back=True)
    return c.svg("MCP 工作流图：一次 lookup_restaurant 查询的完整过程")


ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "restaurant-health-inspection" / "assets"
MCP = ROOT / "bay-area-food-health-inspect-mcp" / "assets"
DIAGRAMS = [(SKILL, "skill", "architecture", skill_architecture), (SKILL, "skill", "workflow", skill_workflow),
            (MCP, "mcp", "architecture", mcp_architecture), (MCP, "mcp", "workflow", mcp_workflow)]

if __name__ == "__main__":
    preview = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    for folder, owner, kind, draw in DIAGRAMS:
        for name, theme in THEMES.items():
            out = preview / f"{owner}-{kind}-{name}.svg" if preview else folder / f"{kind}-{name}.svg"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(draw(theme), encoding="utf-8")
