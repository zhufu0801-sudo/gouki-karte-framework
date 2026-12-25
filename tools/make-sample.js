// 起動とテストに必要な最小限の占位データを作る。すべて架空で、実在の製品・会社・部品とは関係ない。
//   node tools/make-sample.js
// 自分の会社で使うときは、この raw を書き換えるか、空の状態から始めて画面か CSV で登録する。
const fs = require('node:fs'), path = require('node:path'), { convert } = require('../lib/zhizhu.js');
const asOf = '2026-12-16', SITES = [{ code: 'SITE-A', name: '拠点A' }, { code: 'SITE-B', name: '拠点B' }];
// 品番, 品名, 区分, 調達日数, 補充の目安, ユニット（部品表の2けた）, 条件
const PARTS = [
  ['P-BOLT', 'ボルト', 'buy', 5, 0, '01', ''], ['P-GUIDE', 'リニアガイド', 'buy', 30, 0, '02', ''], ['P-MOTOR', 'ACサーボモーター', 'buy', 40, 0, '02', ''], ['P-AMP', 'サーボアンプ', 'buy', 40, 0, '02', ''],
  ['P-NOZZLE', 'ノズル', 'buy', 7, 5, '05', ''], ['P-LENS', '下部保護レンズ', 'buy', 7, 5, '05', ''], ['P-RING', 'セラミックリング', 'buy', 14, 0, '05', ''],
  ['P-HEAD-2K', '切断ヘッド 2kW対応', 'buy', 60, 0, '05', '出力=2kW'], ['P-HEAD-6K', '切断ヘッド 6kW対応', 'buy', 90, 0, '05', '出力=6kW'], ['P-HEAD-6KJ', '切断ヘッド 6kW対応（代替品）', 'buy', 30, 0, '', ''],
  ['P-LASER-2K', '発振器 2kW', 'buy', 60, 0, '06', '出力=2kW'], ['P-LASER-6K', '発振器 6kW', 'buy', 75, 0, '06', '出力=6kW'], ['P-FIBER', '伝送ファイバー', 'buy', 30, 0, '06', ''],
  ['P-CHILLER-2K', 'チラー 2kW用', 'buy', 45, 0, '06', '出力=2kW'], ['P-CHILLER-6K', 'チラー 6kW用', 'buy', 60, 0, '06', '出力=6kW'], ['P-WFILTER', '冷却水フィルター', 'buy', 10, 3, '06', ''],
  ['P-HEIGHT', '高さ制御アンプ', 'buy', 30, 0, '07', ''], ['P-CABLE', '中継ケーブル', 'buy', 10, 0, '07', ''], ['P-BREAKER', 'ブレーカー', 'buy', 10, 0, '07', ''], ['P-SWITCH', 'リミットスイッチ', 'buy', 10, 0, '07', ''], ['P-CNC', 'CNC制御装置', 'buy', 60, 0, '07', ''], ['P-FAN', 'ファン', 'buy', 10, 0, '07', ''],
  ['P-FLOW', '流量計', 'buy', 14, 0, '08', ''], ['P-REG', 'レギュレーター', 'buy', 14, 0, '08', ''], ['P-PRESS', '圧力スイッチ', 'buy', 14, 0, '08', ''], ['P-AFILTER', 'エアフィルター', 'buy', 10, 3, '08', ''],
  ['P-KIT-AIR', 'ガスキット エアー', 'buy', 20, 0, '08', 'アシストガス=エアー対応+全ガス対応'], ['P-KIT-N2', 'ガスキット 窒素', 'buy', 20, 0, '08', 'アシストガス=全ガス対応'],
  ['P-DFILTER', 'エアフィルター 集塵機用', 'buy', 10, 3, '10', ''], ['P-DFAN', 'ファン 集塵機用', 'buy', 20, 0, '10', ''],
];
const UNITS = [['01', 'フレーム'], ['02', '駆動'], ['05', 'ヘッド'], ['06', '発振器・冷却'], ['07', '制御盤'], ['08', 'ガス'], ['10', '集塵機']];
const MODELS = [['MODEL-A', 'MA', '見本の加工機 A'], ['MODEL-B', 'MB', '見本の加工機 B']];
const part = (part_no, name, kind, lead_days, safety) => ({ part_no, name, kind, category: '見本', unit: '個', origin: '国内', lead_days, wear: safety ? 1 : 0, spec: '', safety, drawing: '' });
const line = (parent, child, option = '') => ({ parent, child, qty: 1, option, note: '' });
const parts = PARTS.map(p => part(...p.slice(0, 5))), boms = MODELS.map(([model, short]) => {
  const lines = UNITS.flatMap(([no, name]) => {
    const id = `AS-${short}-${no}`; parts.push(part(id, `${model} ${name}`, 'assy', 0, 0));
    return [line(model, id), ...PARTS.filter(p => p[5] === no && p[0] !== 'P-GUIDE').map(p => line(id, p[0], p[6]))];
  });
  const sub = `AS-${short}-02-1`; parts.push(part(sub, `${model} 走行部`, 'assy', 0, 0)); lines.push(line(`AS-${short}-02`, sub), line(sub, 'P-GUIDE')); // 階層の例
  return { model, version: 'A', lines };
});
const options = [{ group: '出力', choices: ['2kW', '6kW'], default: '2kW' }, { group: 'アシストガス', choices: ['なし', 'エアー対応', '全ガス対応'], default: 'なし' }];
const machine = (serial, model, power, shipped, customer) => ({ serial, model, options: { 出力: power, アシストガス: 'なし' }, shipped, customer: customer + '（架空）', area: '' });
const service = (id, serial, date, name) => ({ id, serial, date, kind: '点検', engineer: '見本 太郎', hours: 1000, unit: '', parts: [{ part: name, qty: 1 }] });
const stock = (name, a, b) => [{ part: name, site: 'SITE-A', qty: a }, { part: name, site: 'SITE-B', qty: b }];
const order = (po_no, name, qty, due) => ({ po_no, part: name, site: 'SITE-A', qty, due, supplier: '見本の仕入先（架空）' });
const raw = {
  sites: SITES, parts, models: MODELS.map(([code, , name]) => ({ code, name, type: 'laser', options })), boms, orders: [{ site: 'SITE-B', due: '2027-02-01', start: '2027-01-20', needs: [['P-NOZZLE', 10]] }],
  machines: [machine('MA-24-0001', 'MODEL-A', '2kW', '2024-08-06', '甲野製作所'), machine('MA-25-0002', 'MODEL-A', '6kW', '2025-02-17', '丙田金属'), machine('MB-22-0003', 'MODEL-B', '2kW', '2022-11-25', '乙川工業'), machine('MB-24-0004', 'MODEL-B', '2kW', '2024-03-15', '丁原産業'), machine('MB-25-0005', 'MODEL-B', '6kW', '2025-06-10', '戊井工作所')],
  services: [service('s1', 'MA-25-0002', '2026-05-12', 'P-LENS'), service('s2', 'MB-22-0003', '2025-11-20', 'P-NOZZLE')],
  stock: [...stock('P-NOZZLE', 20, 30), ...stock('P-LENS', 20, 30), ...stock('P-WFILTER', 5, 5), ...stock('P-AFILTER', 5, 5), ...stock('P-DFILTER', 5, 5), ...stock('P-LASER-6K', 0, 2), ...stock('P-HEAD-2K', 0, 1), ...stock('P-CABLE', 2, 2), ...stock('P-PRESS', 1, 1)],
  pos: [order('PO-260001', 'P-LASER-2K', 2, '2027-01-15'), order('PO-260002', 'P-HEAD-2K', 2, '2027-01-11'), order('PO-260003', 'P-CHILLER-6K', 2, '2027-01-25')],
};
const c = convert(raw), changed = (serial, date, type, title, to) => ({ serial, date, type, title, source: '見本（架空）', note: '', changes: [{ position: 'HEAD', to, qty: 1 }] });
const events = [...c.events.map(({ id, ...e }) => e), changed('MA-24-0001', '2025-10-10', 'replace', '切断ヘッドを交換', 'P-HEAD-6KJ'), changed('MB-24-0004', '2025-09-01', 'unknown', '切断ヘッドが別品に替わっていることを確認', null)].sort((a, b) => a.date.localeCompare(b.date));
const day = (date, name) => ({ date, name }), closedDays = [...['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04'].map(d => day(d, '年末年始')), day('2027-01-11', '祝日'), day('2027-02-11', '祝日'), day('2027-02-23', '祝日')];
const sample = { schemaVersion: 1, notice: '架空の占位データが入っています。機種・品番・部品構成・履歴・在庫・納期・お客様名はすべて架空です。', asOf, policy: { shipFrom: 'SITE-B', transferDays: 2 },
  heroes: { upgrade: 'MA-24-0001', plain: 'MB-22-0003', unknown: 'MB-24-0004', repeat: 'MA-25-0002' }, sites: SITES, positions: c.positions, models: c.models, parts: c.parts, configs: c.configs, machines: c.machines, events, inventory: c.inventory, inbound: c.inbound.map(({ key, ...o }) => o), closedDays };
const rows = o => '{\n' + Object.entries(o).map(([k, v]) => JSON.stringify(k) + ': ' + (Array.isArray(v) ? '[\n' + v.map(x => JSON.stringify(x)).join(',\n') + '\n]' : JSON.stringify(v))).join(',\n') + '\n}\n';
const seed = path.join(__dirname, '../seed'), shindan = path.join(__dirname, '../../shindan-navi/seed');
fs.writeFileSync(path.join(seed, 'sample.json'), rows(sample)); fs.writeFileSync(path.join(seed, 'bom.json'), rows(c.bom));
if (fs.existsSync(shindan)) { // 故障診断ナビが隣にあれば、同じ中身の控えも作る
  const { makeStore } = require('../lib/store.js'), s = makeStore(require('../lib/db.js').open(':memory:'), { today: () => asOf }); s.seed('見本', sample, true);
  const d = s.snapshot(); fs.writeFileSync(path.join(shindan, 'machine-data.json'), rows({ ...d, cast: sample.heroes })); fs.writeFileSync(path.join(shindan, 'installed-now.json'), rows(s.installedView(d)));
}
console.log({ machines: sample.machines.length, parts: sample.parts.length, bomLines: c.bom.lines.length });
