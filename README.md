# 号機カルテ（框架）

按机器编号（号機）记录每一台出货机器现在装着什么零件，并据此计算：升级要换哪些、缺哪些、哪天能齐。界面是日语，使用说明有日语和中文。

这个仓库只有框架：程序、界面、测试，以及少量用脚本生成的虚构占位数据（5 台机器、27 种零件）。不含任何真实的公司、机型、客户或库存资料。

## 功能

- 号機：每台机器现在的配置、任意日期的配置、换件履历、和出货时的差异
- 升级计算：要换的零件、已经满足的零件、缺件、最早能齐的日期
- 案件、在库、发注和入货、部品表（BOM，按机型／单元／零件三层）
- 三种权限（閲覧、業務、管理者）、CSV 导入导出、每日自动备份
- 给其他系统用的接口，例如 [故障診断ナビ](https://github.com/zhufu0801-sudo/shindan-navi-framework)

## 启动

需要 [Node.js](https://nodejs.org/) 22.16 以上，没有其他依赖。

    node server.js --demo --open    # 试用：虚构占位数据，自动以管理员登录，只能在本机打开
    node server.js --open           # 正式：第一次打开时建管理员，可以从空白开始

Windows 也可以双击 `start-demo.bat` 或 `start.bat`。地址是 http://localhost:8701/ 。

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

## 许可证

[GPL-3.0](LICENSE)。可以使用、修改和商用；把修改版发给别人时，要同样按 GPL-3.0 公开源代码。

字体 Noto Sans JP 和 Inter 按 SIL OFL 1.1，见 `public/*-LICENSE.txt`。
