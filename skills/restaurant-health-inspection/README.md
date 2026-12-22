# 湾区餐厅卫生检查 Skill

让 AI agent 查湾区餐厅的官方卫生检查记录，并讲清楚检查员发现了什么、后来有没有整改。支持 **Santa Clara、Alameda（不含 Berkeley 市）、San Francisco、San Mateo、Marin、Contra Costa** 六个县，不需要 API Key。

## 能做什么

装好后直接提问，AI 会自己判断什么时候用它：

| 你可以问 | AI 会做什么 |
|---|---|
| Milpitas 的 Koi Palace 卫生怎么样？ | 找到门店，总结最近几次检查的牌色、具体问题和复查结果，附官方链接 |
| Ume Tea 哪家分店最干净？ | 按店名搜六个县，逐家比较 |
| 把 6 月那次检查的完整报告讲给我听 | 下载官方 PDF 逐条说明（仅 Santa Clara 和 Contra Costa） |
| San Jose 最近两周哪些店被黄牌或关停？ | 列出近期有问题的检查（不含 Contra Costa） |
| Nvidia 食堂卫生怎么样？ | 按园区地址找出食堂的许可证，逐栋说明 |

使用时请注意：

- 只有 Santa Clara 公布百分制分数，其他县只有牌色或违规记录。
- 记录只反映检查当时的情况。查不到记录，不代表没有违规。
- Contra Costa 只能一次查一家店，不做批量查询。

各县能查到什么，见[数据来源与查询范围](../../README.md#各县数据来源与查询范围)。

## 怎么接入

这个 skill 用的是开放的 [SKILL.md 格式](https://agentskills.io)，没有绑定某一家的 AI。运行环境需要能执行 Python 3.9+，并能访问各县的数据网站。不用安装第三方包。

### Claude

**Claude Code，在本仓库里用**：不用安装，`.claude/skills/` 已经链接到这里。

**Claude Code，在其他项目里也用**：在仓库根目录运行，把它链接到个人目录：

```bash
mkdir -p ~/.claude/skills
ln -s "$PWD/skills/restaurant-health-inspection" ~/.claude/skills/restaurant-health-inspection
```

**claude.ai 或 Claude 桌面版**：在仓库根目录打包，然后在 Settings → Capabilities → Skills 上传生成的 ZIP。

```bash
(cd skills && zip -r ../restaurant-health-inspection.zip restaurant-health-inspection -x '*/__pycache__/*')
```

如果提示县网站连不上，多半是运行环境限制了网络访问，请改在自己电脑上的 Claude Code 里用。

### 其他 AI agent

如果你的 agent 支持 SKILL.md，把整个 `restaurant-health-inspection` 文件夹放进它的 skills 目录，具体位置请看它的文档。目前只写了 Claude 的接入步骤，其他平台还没有实测。

### 不用 AI，直接运行脚本

在仓库根目录运行，输出是 JSON。

```bash
python3 skills/restaurant-health-inspection/scripts/health_lookup.py lookup --name "KOI PALACE" --city Milpitas
```

其他命令和结果的读法见[命令行用法](../../README.md#命令行用法)。如果你的 AI 应用支持 MCP，也可以改用 [MCP 版](../../bay-area-food-health-inspect-mcp/README.md)，两者的查询代码是同一份。

## 工作原理

AI agent 先读 `SKILL.md` 了解步骤，再运行 `scripts/health_lookup.py` 取数据，最后按 `references/` 里的规则解读并写成回答。

### 架构图

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg">
  <img alt="Skill 架构图：AI agent 读说明文档，运行脚本，由共享的查询核心访问六个县的官方数据" src="assets/architecture-light.svg">
</picture>

### 工作流图

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/workflow-dark.svg">
  <img alt="Skill 工作流图：找到负责的县，查门店和检查历史，写回答，需要时再取完整报告" src="assets/workflow-light.svg">
</picture>

公司食堂和批量名单也用 `lookup`，改为优先按地址查。批量时跳过 Contra Costa。

## 维护

查询代码在 `scripts/bayarea_health/`，与 MCP 共用。图由 [docs/diagrams/build.py](../../docs/diagrams/build.py) 生成，要改图就改这个脚本再运行。加县的步骤见 [SKILL.md](SKILL.md) 最后一节。改完后运行离线测试（在仓库根目录），并同时跑 [MCP 的测试](../../bay-area-food-health-inspect-mcp/README.md#开发与测试)：

```bash
python3 -m unittest discover -s skills/restaurant-health-inspection/tests
```
