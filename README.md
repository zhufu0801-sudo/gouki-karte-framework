# 号機カルテ

**简体中文** ｜ [日本語](README.ja.md) ｜ [English](README.en.md)

给每一台卖出去的机器建一份「病历」：现在装着什么零件、什么时候换过，升级要换哪些、缺哪些、哪天能齐。界面是日语，使用说明有日语和中文。

![号機カルテ的机器页面（虚构数据）](docs/screenshot.png)

## 先在网页里试试

**[打开试用版](https://app.zhizhuai.top:8716/?lang=zh)**：不用注册，也不用安装。里面的公司和数据都是虚构的，每个人用自己的一份，AI 每人每天 5 次。请不要填写真实的公司名和个人信息。

试用版是另外做的，功能和内容比这个仓库多。介绍和设备要求见[这一页](https://try.zhizhuai.top/products/zh/karte.html)。

## 下载就能用（Windows）

1. 下载 **[gouki-karte-windows.zip](https://github.com/zhufu0801-sudo/gouki-karte-framework/releases/latest/download/gouki-karte-windows.zip)**，右键点它，选「全部解压缩」。
2. 打开解压出来的文件夹，双击 `start-demo.bat`。不用另外装软件。
3. 浏览器会自动打开，已经登录好了。里面是编好的 5 台机器，随便点，不会影响别的东西。

第一次双击时，Windows 可能弹出蓝色的提示：点「更多信息」，再点「仍要运行」。公司电脑不让运行的，请找管电脑的人。不用了就关掉那个黑色的窗口。

旧版本在 [Releases](https://github.com/zhufu0801-sudo/gouki-karte-framework/releases)。那里的 Source code 是给写程序的人看的，只想用的话不用下。

**Mac、Linux，或想从源代码启动**：看下面的「从源代码启动」。

## 有什么用

同一型号的机器，出货后因为换件和升级，里面装的零件会慢慢变得不一样。只看出货时的部品表，就可能订错零件、寄错零件。这个系统给每台机器建一份「病历」：

- **不会弄错型号**：输入机器编号，就能看到它现在装着什么、什么时候换过、和出货时哪里不同。
- **升级报价和排期更快**：选好要升级的规格，自动列出要换的零件、缺的零件和最早能齐的日期。
- **换件和库存一起更新**：登记一次换件，履历和库存同时变，不用抄两遍。

**给谁用**：生产或销售设备，并负责售后、改造和备件的公司。

## 里面有什么、没有什么

这个仓库是框架：程序、界面、测试，和用脚本生成的虚构数据（5 台机器、27 种零件）。不含任何真实的公司、机型、客户或库存资料。

## 功能

- 号機：每台机器现在的配置、任意日期的配置、换件履历、和出货时的差异
- 升级计算：要换的零件、已经满足的零件、缺件、最早能齐的日期
- 案件、在库、发注和入货、部品表（BOM，按机型／单元／零件三层）
- 三种权限（閲覧、業務、管理者）、CSV 导入导出、每日自动备份
- 给其他系统用的接口，例如 [故障診断ナビ](https://github.com/zhufu0801-sudo/shindan-navi-framework)

## 从源代码启动

需要 [Node.js](https://nodejs.org/) 22.16 以上，没有其他依赖。

    git clone https://github.com/zhufu0801-sudo/gouki-karte-framework
    cd gouki-karte-framework
    node server.js --demo --open    # 试用：虚构占位数据，自动以管理员登录，只能在本机打开
    node server.js --open           # 正式：第一次打开时建管理员，可以从空白开始

Windows 也可以双击 `start-demo.bat`（试用）或 `start.bat`（正式），Mac 用 `start.command`。地址是 http://localhost:8701/ 。

试用时想换权限：退出登录后用 `staff` 或 `viewer`，密码都是 `demo-pass-2027`。

## 换成自己的数据

从空白开始，按这个顺序登记（都可以用 CSV）：

1. マスター：零件，再建「機種＋出力」的标准配置
2. 設定：公司休息日、据点、用户
3. 号機：已出货的机器
4. 在庫：用棚卸登记现有数量

机型、据点和单元的名称是占位的（MODEL-A、拠点A 等），要改时看 `tools/make-sample.js`；改完运行 `node tools/make-sample.js` 重新生成占位数据。

## 接口

在「設定」里发行令牌，请求头写 `Authorization: Bearer 令牌`。

| 接口 | 内容 |
| --- | --- |
| `GET /api/v1/installed` | 每台机器现在的配置 |
| `GET /api/v1/master` | 部位、零件、标准配置、机器、履历、库存、入货预定、休息日 |
| `POST /api/v1/events` | 登记换件。首次 201，同一 `externalId` 重发 200，和现状或库存不符 409，内容有误 400 |
| `GET /api/v1/events/:externalId` | 登记的状态 |

## 数据和密钥

- 正式数据在 `userdata/`，试用数据在 `userdata-demo-日期/`，都不进 git。恢复备份：先停止，再运行 `node tools/restore.js userdata/backup/文件名.db`。
- 可选设定见 `.env.example`（端口、局域网、AI 读取维修报告）。`.env` 不进 git，不要提交密钥。
- 给本机以外的人用时，请放在 HTTPS 后面。

## 目录

`lib/logic.js` 计算，`lib/store.js` 登记处理，`lib/app.js` 接口，`public/` 界面，`seed/` 占位数据，`test/` 测试（`npm test`）。

## 限制

- 发注只是记录，不会向供应商下单；没有价格和作业天数的计算。
- 每台机器的每个部位只记一种型番和数量，不记零件的序列号。

## 出了问题

先在 [Issues](https://github.com/zhufu0801-sudo/gouki-karte-framework/issues?q=is%3Aissue) 里搜一下有没有一样的；没有就新建一条，按里面的格子写：发生了什么、怎么做会出现、用的什么电脑。请不要写客户名、电话和密钥。

## 常见问题

### 和普通的零件表（BOM）有什么不同？

零件表写的是这个机型出厂时应该有什么；号機カルテ记的是每一台机器现在实际装着什么、什么时候换过。同一个机型用久了，每台里面会变得不一样。

### 会自动向供应商下单吗？

不会。发注只是记录，用来算零件哪天能到齐。

### 数据存在哪里？要联网吗？

存在你自己的电脑或服务器上的一个 SQLite 文件里，每天自动备份。不用 AI 读取维修报告的话，不需要联网。

### 收费吗？能商用吗？

免费，可以商用，许可证是 GPL-3.0：把修改版发给别人时，要同样公开源代码。

## 许可证

[GPL-3.0](LICENSE)。可以使用、修改和商用；把修改版发给别人时，要同样按 GPL-3.0 公开源代码。

字体 Noto Sans JP 和 Inter 按 SIL OFL 1.1，见 `public/*-LICENSE.txt`。
