'use strict';
// 号機カルテと故障診断ナビで同じものを使う（両方の public/ に同じファイルを置く）：アイコンと機械の図
// 画面の明るさ。いつもは明るい画面で、利用者メニューから切り替えられる
const theme = v => { document.documentElement.dataset.theme = v; for (const b of document.querySelectorAll('[data-theme-switch]')) b.textContent = v === 'dark' ? '画面を明るくする' : '画面を暗くする'; };
const themeNow = () => { try { return localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } };
theme(themeNow());
document.addEventListener('click', e => { if (!e.target.closest('[data-theme-switch]')) return; const v = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('theme', v); } catch { /* 保存できなくても切り替える */ } theme(v); });
const themeButton = () => `<button type="button" data-theme-switch>${document.documentElement.dataset.theme === 'dark' ? '画面を明るくする' : '画面を暗くする'}</button>`;
// 知筑の画面から開いたとき（?zhizhu=知筑のポート）は、上に細い帯を出して、知筑ともう一方のシステムへ同じタブで行き来できるようにする。直接開いたときは出さない
const LOCAL = /^(localhost|127\.0\.0\.1)$/;
// サーバーに置いて HTTPS で開くとき（知筑と同じホスト名、ポートだけ違う）も、同じように行き来できる。知筑は ?zhizhu=443 を付けて開く
const HOSTED = location.protocol === 'https:';
const zhizhuPort = (() => {
  const u = new URL(location.href), v = u.searchParams.get('zhizhu');
  try {
    if (/^\d{2,5}$/.test(v || '')) sessionStorage.setItem('zhizhu', v);
    if (v !== null) { u.searchParams.delete('zhizhu'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
    return (LOCAL.test(location.hostname) || HOSTED) && sessionStorage.getItem('zhizhu') || '';
  } catch { return ''; }
})();
const zhizhuPage = (name, hash = '') => `${HOSTED ? 'https' : 'http'}://${location.hostname}${HOSTED && zhizhuPort === '443' ? '' : ':' + zhizhuPort}/plugins/machinery/${name}.html${hash}`;
if (zhizhuPort) {
  const here = document.title.includes('故障診断') ? 'shindan' : 'karte', bar = document.createElement('nav');
  bar.className = 'inz'; bar.setAttribute('aria-label', '知筑');
  bar.innerHTML = `<a class="back" href="${zhizhuPage('index')}">知筑に戻る</a>${[['karte', '号機カルテ'], ['shindan', '故障診断ナビ']].map(([k, t]) => k === here ? `<b aria-current="page">${t}</b>` : `<a href="${zhizhuPage(k)}">${t}</a>`).join('')}`;
  document.body.prepend(bar); document.body.classList.add('has-inz');
}
// 3つのシステムの間のリンク：このパソコンの中では、いま開いているのと同じホスト名にそろえる（ログインが別々にならない）。知筑から開いたときは同じタブで移る
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[target]'), near = h => HOSTED ? h === location.hostname : LOCAL.test(h);
  if (!a || !near(a.hostname) || !near(location.hostname) || a.host === location.host) return;
  if (!HOSTED) a.hostname = location.hostname;
  if (!zhizhuPort) return;
  const page = { 8701: 'karte', 8702: 'shindan' }[a.port];
  a.removeAttribute('target'); if (page) a.href = zhizhuPage(page, a.hash);
}, true);
const ICONS = {
  machine: 'M3 20h18M4 20V8l3-3h13v15M8 9h8v5H8zM12 9v3', swap: 'M4 8h13l-3-3M20 16H7l3 3', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4', plus: 'M12 5v14M5 12h14', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11', table: 'M4 5h16v14H4zM4 10h16M10 10v9', chart: 'M4 20h16M7 20v-7M12 20V6M17 20v-10', link: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.500 9.500a2.500 2.500 0 1 1 3.600 2.200c-.8.400-1.100.900-1.100 1.800M12 16.800h.01',
  pulse: 'M3 12h4l3-7 4 14 3-7h4', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4 3.500-6 8-6s8 2 8 6',
};
const icon = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
// data-pos は部位コード、data-z は診断で光らせる場所。net は社内LANの線を描くかどうか
const machineSvg = ({ zone = '', net = false, label = '加工機の模式図' } = {}) => `<svg class="mc" viewBox="0 0 860 396" role="img" aria-label="${label}">
<defs><linearGradient id="g-body" x2="0" y2="1"><stop stop-color="var(--m1)"/><stop offset="1" stop-color="var(--m2)"/></linearGradient><linearGradient id="g-side" x2="1"><stop stop-color="var(--m2)"/><stop offset=".3" stop-color="var(--m1)"/><stop offset="1" stop-color="var(--m3)"/></linearGradient><linearGradient id="g-cav" x2="0" y2="1"><stop stop-color="#0d2026"/><stop offset="1" stop-color="#24454e"/></linearGradient><linearGradient id="g-rail" x2="0" y2="1"><stop stop-color="#c9d4d6"/><stop offset="1" stop-color="#7d8f94"/></linearGradient><radialGradient id="g-hot"><stop stop-color="#ffb066" stop-opacity=".85"/><stop offset="1" stop-color="#ff7a2e" stop-opacity="0"/></radialGradient></defs>
<path d="M0 372H860V396H0z" class="floor"/><path d="M8 372h844l-14 8H22z" class="shade"/>
<g data-z="chiller"><path class="pipe" d="M124 326H160M124 342H160"/><g data-pos="CHL-UNIT"><rect class="p cyl" x="16" y="186" width="108" height="186" rx="7"/></g><circle class="hole" cx="70" cy="238" r="35"/><path class="blade" d="M70 238c-4-14 0-26 9-30 5 10 2 22-9 30zM70 238c14-3 26 2 29 12-11 4-22 0-29-12zM70 238c-9 10-22 13-30 6 6-10 18-13 30-6z"/><circle class="hub" cx="70" cy="238" r="6"/>
<g data-pos="CHL-TEMP"><rect class="p" x="27" y="292" width="25" height="20" rx="3"/></g><g data-pos="CHL-FLOW"><rect class="p" x="58" y="292" width="25" height="20" rx="3"/></g><g data-pos="CHL-FLT"><rect class="p" x="89" y="292" width="25" height="20" rx="3"/></g><path class="slit" d="M32 332h76M32 342h76M32 352h76"/><text x="70" y="174" text-anchor="middle">チラー</text></g>
<g data-z="gas"><path class="pipe" d="M748 130H829"/><path class="pipe" d="M791 156V130M829 156V130"/><path class="p cyl" d="M774 372V176q0-14 11-18v-8h12v8q11 4 11 18V372zM812 372V176q0-14 11-18v-8h12v8q11 4 11 18V372z"/><path class="band" d="M774 212h34v12h-34zM812 212h34v12h-34z"/><g data-pos="GAS-REG"><circle class="p" cx="791" cy="130" r="13"/></g><path class="thin" d="M791 130l5-6"/><g data-pos="GAS-PRS"><rect class="p" x="819" y="119" width="21" height="21" rx="3"/></g><text x="811" y="104" text-anchor="middle">ガス</text></g>
<path class="p" d="M190 40V14q0-4 4-4h6q4 0 4 4V40z"/><path d="M190 20h14v7h-14z" fill="#e8590c"/><path d="M190 30h14v7h-14z" fill="#37b26c"/>
<rect class="cab" x="152" y="40" width="596" height="332" rx="10"/><path class="trim" d="M152 62V50q0-10 10-10H738q10 0 10 10V62z"/><path class="slit" d="M152 240H748M572 62V372"/><path class="foot" d="M168 372v7h40v-7zM692 372v7h40v-7z"/>
<g data-z="door"><rect class="p frame" x="170" y="76" width="384" height="156" rx="8"/></g><rect x="178" y="84" width="368" height="140" rx="4" fill="url(#g-cav)"/><path d="M178 84h90l-52 140h-38z" fill="#fff" opacity=".05"/>
<g data-z="axis"><rect x="200" y="106" width="324" height="17" rx="2" class="p rail"/><path d="M200 112H524" stroke="#fff" stroke-opacity=".5"/><g data-pos="SRV-MTR-Y"><rect class="p dk" x="186" y="98" width="22" height="33" rx="3"/></g><g data-pos="SRV-MTR-X"><rect class="p dk" x="516" y="98" width="22" height="33" rx="3"/></g></g><g data-pos="SRV-MTR-Z"><rect class="p dk" x="348" y="87" width="28" height="19" rx="3"/></g>
<path d="M186 214h352v10H186z" fill="#0a181c"/><path d="M196 214v8M218 214v8M240 214v8M262 214v8M284 214v8M306 214v8M328 214v8M350 214v8M372 214v8M394 214v8M416 214v8M438 214v8M460 214v8M482 214v8M504 214v8M526 214v8" stroke="#6f858b" stroke-width="2"/><rect x="222" y="208" width="280" height="6" fill="url(#g-rail)"/>
<circle cx="362" cy="208" r="30" fill="url(#g-hot)"/><path d="M362 208l-19-9M362 208l22-7M362 208l-11-14M362 208l14-13" stroke="#ffd08a" stroke-width="1.500"/><path d="M362 196v13" stroke="#fff3e0" stroke-width="3"/>
<g data-z="head"><g data-pos="HEAD-SNS-CBL"><path class="p" d="M394 112h7v30h-7z"/></g><g data-pos="HEAD"><path class="p" d="M340 106h44v46l-7 13h-30l-7-13z"/></g><path class="thin" d="M348 116h28M348 122h28"/><g data-pos="HEAD-SNS"><rect class="p" x="390" y="142" width="16" height="25" rx="2"/></g><g data-pos="HEAD-LENS-L"><rect class="p" x="342" y="168" width="40" height="9" rx="2"/></g><g data-pos="NOZ"><path class="p" d="M351 180h22l-7 16h-8z"/></g></g>
<g class="in"><text x="214" y="101">駆動</text><text x="330" y="148" text-anchor="end">切断ヘッド</text><text x="332" y="180" text-anchor="end">レンズ</text><text x="416" y="160">センサー</text></g>
<g data-pos="SAF-DOOR"><rect class="p" x="557" y="132" width="11" height="44" rx="2"/></g>
<rect class="bay" x="170" y="252" width="234" height="106" rx="6"/><rect class="bay" x="414" y="252" width="144" height="106" rx="6"/><rect class="bay" x="586" y="252" width="148" height="106" rx="6"/>
<g data-z="dust"><text x="182" y="272">集塵機</text><g data-pos="DST-FLT">${[184, 214, 244, 274].map(x => `<rect class="p" x="${x}" y="282" width="24" height="64" rx="3"/><path class="slit" d="M${x + 6} 290v48M${x + 12} 290v48M${x + 18} 290v48"/>`).join('')}</g><g data-pos="DST-FAN"><circle class="p" cx="352" cy="313" r="33"/></g><path class="blade" d="M352 313c-4-13 0-24 8-28 5 9 2 21-8 28zM352 313c13-3 24 2 27 11-10 4-20 0-27-11zM352 313c-8 9-20 12-28 6 6-10 17-12 28-6z"/></g>
<path class="fiber" d="M536 288V244H578V70H362V87"/>
<g data-z="laser"><text x="426" y="272">発振器</text><g data-pos="LSR-SRC"><rect class="p" x="426" y="282" width="120" height="64" rx="4"/></g><path class="slit" d="M438 298h60M438 308h60M438 318h60"/><circle cx="526" cy="332" r="4" fill="#37b26c"/></g>
<text x="592" y="272">ブレーカ</text><text x="668" y="272">アンプ</text><g data-pos="PWR-MCB"><rect class="p" x="596" y="282" width="32" height="64" rx="3"/></g><path class="thin" d="M612 298v22"/>${['X', 'Y', 'Z'].map((a, i) => `<g data-pos="SRV-AMP-${a}"><rect class="p" x="${648 + i * 28}" y="282" width="23" height="64" rx="3"/></g><path class="slit" d="M${653 + i * 28} 294h13M${653 + i * 28} 300h13M${653 + i * 28} 306h13"/>`).join('')}
<g data-z="pc"><g data-pos="CTL-PC"><rect class="p" x="590" y="80" width="140" height="92" rx="6"/></g><rect x="598" y="88" width="124" height="76" rx="3" fill="#10272e"/><path d="M608 102h44M608 114h64M608 126h34" stroke="#8fd0da" stroke-width="3" stroke-linecap="round"/><path d="M606 152l22-9 18 5 24-18 18 8 24-14" stroke="#ff9d57" stroke-width="2.500" fill="none"/><text x="660" y="194" text-anchor="middle">制御PC</text></g><path class="p" d="M596 206h82v22h-82z"/><path class="slit" d="M604 212h66M604 217h66M604 222h50"/><circle cx="708" cy="217" r="13" fill="#f2c230"/><circle cx="708" cy="217" r="8" fill="#d6330f"/>
${net ? '<g data-z="net"><path class="pipe dash" d="M660 80V20H712"/><rect class="p" x="712" y="8" width="42" height="25" rx="4"/><path class="slit" d="M720 20h6M731 20h6M742 20h6"/><text x="762" y="27">社内LAN</text></g>' : ''}
</svg>`.replace(zone ? `data-z="${zone}"` : /$^/, m => `${m} class="on"`);
// 機械の図の枠。この版は平面図を出す。window.Machine3D を用意すれば、同じ枠に立体の図を入れられる
const machineBox = (o = {}) => { // 立体の機械を入れる枠。model 機種、kw 出力、opt 選配 {グループ: 値}、marks {部位: rep|inc|chg|chk}、pick 最初に光らせる部位
  const a = (k, v) => v ? ` data-${k}="${String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)}"` : '';
  return `<div class="m3"${o.plain ? ' data-plain' : ''}${a('key', o.key)}${a('model', o.model)}${a('kw', o.kw)}${a('opt', o.opt && JSON.stringify(o.opt))}${a('pick', o.pick)}${a('marks', o.marks && JSON.stringify(o.marks))}>${machineSvg(o)}</div>`;
};
