/* =====================================================================
   ДВИЖОК ТРЕНАЖЁРА ДИСПЕТЧЕРА ЭНЕРГОСИСТЕМЫ
   Модель уровня А: квазиустановившийся AC-режим (Ньютон–Рафсон)
   + упрощённая динамика частоты по островам.
   Все уставки — ТИПОВЫЕ. Уточнять по документам, указанным в комментариях.
   ===================================================================== */
'use strict';

/* ------------------------------ CONFIG ------------------------------ */
const CFG = {
  f0: 50,                 // номинальная частота, Гц
  Sb: 100,                // базисная мощность, МВА
  dt: 0.05,               // шаг интегрирования частоты, с
  lfInterval: 0.1,        // интервал расчёта режима, с модельного времени
  startHour: 10,          // исходное время суток
  Unom: { 500: 500, 220: 220, 110: 110, 35: 35, 10: 10 },
  // Наибольшее рабочее напряжение, кВ. Типовое: ГОСТ 721-77, ПУЭ РК гл.1.2 — уточнить
  Unr: { 500: 525, 220: 252, 110: 126, 35: 40.5, 10: 12 },
  Umin: 0.90,             // нижний допустимый уровень, о.е. Типовое: ЭСП РК — уточнить
  // Провода. Длительно допустимый ток — ПУЭ РК табл. 1.3.29 (типовое, +25 °C) — уточнить
  // Кабели: параметры по каталогам XLPE (типовые) — уточнить по каталогу завода
  wires: {
    '3×АС-400/51': { r0: 0.025, x0: 0.306, b0: 3.62e-6, Idop: 2475, kvs: [500] },
    '3×АС-500/64': { r0: 0.020, x0: 0.300, b0: 3.70e-6, Idop: 2835, kvs: [500] },
    '4×АС-500/64': { r0: 0.015, x0: 0.285, b0: 3.90e-6, Idop: 3780, kvs: [500] },
    '2×АС-500/64': { r0: 0.030, x0: 0.31, b0: 3.60e-6, Idop: 1890, kvs: [220] },
    '3×АС-400/51 (220)': { r0: 0.025, x0: 0.29, b0: 3.80e-6, Idop: 2475, kvs: [220] },
    '2×АС-400/51': { r0: 0.0375, x0: 0.32, b0: 3.55e-6, Idop: 1650, kvs: [220] },
    '2×АС-300/39': { r0: 0.049, x0: 0.32, b0: 3.50e-6, Idop: 1380, kvs: [220] },
    'АС-400/51':   { r0: 0.075, x0: 0.42, b0: 2.70e-6, Idop: 825, kvs: [220, 110] },
    'АС-300/39':   { r0: 0.098, x0: 0.429, b0: 2.64e-6, Idop: 690, kvs: [220, 110] },
    'АС-500/64':   { r0: 0.060, x0: 0.413, b0: 2.74e-6, Idop: 945, kvs: [220, 110] },
    '2×АС-240/32': { r0: 0.060, x0: 0.31, b0: 3.50e-6, Idop: 1210, kvs: [110] },
    'АС-240/32':   { r0: 0.121, x0: 0.405, b0: 2.81e-6, Idop: 605, kvs: [110, 35] },
    'АС-120/19':   { r0: 0.249, x0: 0.414, b0: 0, Idop: 390, kvs: [35, 10] },
    'АС-95/16':    { r0: 0.306, x0: 0.42, b0: 0, Idop: 330, kvs: [35, 10] },
    'АС-150/24':   { r0: 0.198, x0: 0.406, b0: 0, Idop: 450, kvs: [35, 10] },
    'АС-185/29':   { r0: 0.162, x0: 0.400, b0: 0, Idop: 510, kvs: [35, 10] },
    'КЛ 1×1600 Cu': { r0: 0.0113, x0: 0.16, b0: 78e-6, Idop: 1400, kvs: [220], cable: true },
    'КЛ 1×800 Cu':  { r0: 0.0221, x0: 0.17, b0: 63e-6, Idop: 1000, kvs: [110], cable: true },
    'КЛ 3×240 Al':  { r0: 0.125, x0: 0.11, b0: 30e-6, Idop: 420, kvs: [35, 10], cable: true }
  },
  defaultWire: { 500: '3×АС-400/51', 220: 'АС-400/51', 110: 'АС-240/32', 35: 'АС-120/19', 10: 'АС-95/16' },
  // Типы агрегатов. Типовые параметры — уточнить по паспортам оборудования
  gen: {
    NPP:  { label: 'АЭС',  sync: true,  unitP: 1000, H: 6.0, Tg: 8,   droop: 0,    db: 0,    pminPct: 0.70, rampPctMin: 50,  tStart: 60, qmax: 0.60, qmin: -0.30, xdpp: 0.25, cct: 0.18, blackStart: false, f81U: [47.5, 5], f81O: [51.5, 3], lfsmO: { f: 50.2, droop: 0.05 }, aux: 0.06, sn: 0.05, snBase: 5, unitName: 'Блок' },
    GTU:  { label: 'ГТЭС', sync: true,  unitP: 180,  H: 6.0, Tg: 3,   droop: 0.04, db: 0.02, pminPct: 0.40, rampPctMin: 100, tStart: 40, qmax: 0.62, qmin: -0.35, xdpp: 0.18, cct: 0.25, blackStart: false, f81U: [47.0, 1], f81O: [52.0, 1], aux: 0.03, sn: 0.015, snBase: 0.6, unitName: 'ГТУ' },
    TPP:  { label: 'ТЭС',  sync: true,  unitP: 300,  H: 7.0, Tg: 5,   droop: 0.05, db: 0.03, pminPct: 0.50, rampPctMin: 60,  tStart: 60, qmax: 0.60, qmin: -0.30, xdpp: 0.20, cct: 0.22, blackStart: false, f81U: [47.5, 3], f81O: [51.5, 2], aux: 0.07, sn: 0.07, snBase: 2, unitName: 'Блок' },
    DG:   { label: 'ДГУ',  sync: true,  unitP: 2,    H: 0.8, Tg: 0.5, droop: 0.04, db: 0.01, pminPct: 0.10, rampPctMin: 200, tStart: 10,  qmax: 0.60, qmin: -0.30, xdpp: 0.15, cct: 0.20, blackStart: true,  f81U: [46.5, 2], f81O: [52.5, 2], aux: 0, sn: 0, snBase: 0, unitName: 'ДГ' },
    GPP:  { label: 'ГПЭС', sync: true,  unitP: 10,   H: 1.0, Tg: 1,   droop: 0.04, db: 0.02, pminPct: 0.30, rampPctMin: 150, tStart: 20,  qmax: 0.60, qmin: -0.30, xdpp: 0.15, cct: 0.20, blackStart: true,  f81U: [47.0, 1], f81O: [52.0, 1], aux: 0.01, sn: 0.01, snBase: 0.1, unitName: 'ГПА' },
    HPP:  { label: 'ГЭС',  sync: true,  unitP: 100,  H: 3.5, Tg: 2,   droop: 0.04, db: 0.02, pminPct: 0.20, rampPctMin: 120, tStart: 15,  qmax: 0.60, qmin: -0.40, xdpp: 0.22, cct: 0.25, blackStart: true,  f81U: [47.0, 5], f81O: [52.0, 2], aux: 0.01, sn: 0.005, snBase: 0.3, unitName: 'ГА' },
    WIND: { label: 'ВЭС',  sync: false, unitP: 4,    H: 0,   qmax: 0.33, qmin: -0.33, sn: 0.003, snBase: 0.1, unitName: 'ВЭУ' },
    PV:   { label: 'СЭС',  sync: false, unitP: 5,    H: 0,   qmax: 0.33, qmin: -0.33, sn: 0.002, snBase: 0.05, unitName: 'Инв.' }
  },
  // Требования к ВИЭ. Типовые: ЭСП РК (подключение ВИЭ), RfG EU 2016/631 — уточнить
  vre: { lfsmF: 50.2, lfsmDroop: 0.05, fTripLo: 47.5, fTripHi: 51.5, tau: 0.5, reconnectRampPctMin: 60 },
  // Нагрузка: статические характеристики
  loadTypes: {
    city:    { label: 'Город',   aP: 1.0, aQ: 2.0, kf: 1.5 },
    plant:   { label: 'Завод',   aP: 0.7, aQ: 3.0, kf: 2.5 },
    village: { label: 'Деревня', aP: 1.2, aQ: 2.0, kf: 1.0 }
  },
  // Отключение фидеров при потере напряжения (ЗМН), с. Типовое — уточнить
  deadTrip: 2.0,
  mobileT: 90, // прибытие передвижной ДЭС, с (ускорено для тренажёра)
  repairT: 120,           // замена провода линии, с (ускоренно для тренажёра)
  ssRebuildT: 120,        // реконструкция подстанции (улучшение параметров), с игрового времени
  // Дизель-генератор пуска с нуля станции (BSU): время пуска, с. ТСН подстанций: АКБ оперативного тока, ч. Типовые — уточнить
  bsu: { tStart: 10 },
  tsn: { P110: 0.25, P35: 0.08, battH: 2 },
  profiles: {
    city:    [0.62,0.58,0.56,0.55,0.56,0.60,0.70,0.82,0.88,0.90,0.90,0.91,0.90,0.89,0.88,0.88,0.90,0.95,1.00,1.00,0.97,0.90,0.80,0.70],
    plant:   [0.85,0.85,0.84,0.84,0.84,0.85,0.90,0.95,0.97,0.98,0.98,0.97,0.95,0.97,0.98,0.98,0.97,0.95,0.93,0.92,0.90,0.88,0.87,0.86],
    village: [0.40,0.35,0.33,0.33,0.35,0.45,0.60,0.70,0.60,0.55,0.55,0.55,0.60,0.55,0.55,0.60,0.70,0.85,1.00,1.00,0.90,0.75,0.60,0.50]
  },
  // Релейная защита. Времена с учётом выключателя. Типовые: РУ по РЗ, ПУЭ РК гл.3.2 — уточнить
  rz: {
    main: { 500: ['ДЗЛ', 0.13], 220: ['ДФЗ', 0.16], 110: ['ДЗ I ст.', 0.12], 35: ['МТЗ', 0.6], 10: ['МТЗ', 0.6] },
    zone2: 0.45,          // ДЗ II ст., с
    dz3: { reach: 1.25, angle: 80, t: 2.0, loadBlock: false }, // ДЗ III ст. (без блокировки от нагрузки — старые панели)
    bus: ['ДЗШ', 0.1],
    trafo: ['ДЗТ', 0.08],
    urov: 0.3,            // УРОВ, с
    pBreakerFail: 0.02,   // вероятность отказа выключателя
    oapv: 1.2, tapv: 2.5, // паузы АПВ, с
    dipK: { '1ф': 0.35, '2ф': 0.6, '3ф': 1.0 } // доля провала для эквивалента прямой последовательности
  },
  // Нагрев провода: τ, °С. Типовое: ПУЭ РК (допустимая +70 °С) — уточнить
  thermal: { tau: 600, Tamb: 25, Tdop: 70, Tsag: 90, pSag: 0.004 },
  // Противоаварийная автоматика. Типовые: ЭСП РК, Правила предотвращения и ликвидации аварий, СТО СО ЕЭС — уточнить
  pa: {
    achr1: { f: [48.8, 48.6, 48.4, 48.2, 48.0, 47.6, 47.2, 46.8], t: 0.2 },
    achr2: { f: 49.0, t: [10, 15, 20, 30, 40, 50, 60, 90] },
    chapv: { f: 49.7, t: [60, 50, 40, 32, 26, 20, 15, 10] },
    chda: { f: 47.5, t: 0.5 },
    aopch: [{ f: 51.0, t: 0.5, act: 'IRT' }, { f: 51.2, t: 1.0, act: 'WIND' }, { f: 51.3, t: 1.0, act: 'PV' }, { f: 51.4, t: 1.5, act: 'OG' }],
    aosn: { u: 0.85, t: 6, tRepeat: 3, step: 0.10, maxSteps: 3 },
    zmn: { u: 0.70, t: 0.5 },
    // защиты электроустановок потребителей по напряжению (на шинах НН потребителя, о.е. Uном). Типовые — уточнить по ЭСП РК
    uprot: {
      lo1: { u: 0.85, t: 20, step: 0.25 },  // длительное снижение: ступенями по 25 % (II–III категория), повтор каждые 20 с
      lo2: { u: 0.75, t: 5 },               // глубокое снижение: вся нагрузка II–III категории
      lo3: { u: 0.60, t: 2 },               // почти потеря напряжения: всё, I категория уходит на свой резерв (АВР)
      hi1: { u: 1.15, t: 5, step: 0.5 },    // повышение: половина II–III категории (защита электроники, ИБП)
      hi2: { u: 1.25, t: 0.5 }              // опасное повышение: всё
    },
    aopn: { kV500: 545, t: 3 },
    aopo: { warn: 1.0, act: 1.15, tAct: 15, trip: 1.3, tTrip: 120 },
    lapnu: { pDRT: 1600, dDRT: 150, pOG: 1100 },
    alar: { warnDeg: 60, sepDeg: 75 },
    dar: true
  },
  arcm: { KI: 15 },         // АРЧМ: интегральный коэффициент, МВт/с на Гц
  score: { start: 1000 }
};

/* ------------------------ ИСХОДНАЯ СХЕМА ---------------------------- */
function extendedModel() {
  const B = (id, name, kv, x, y, w) => ({ id, name, kv, x, y, w: w || (kv >= 500 ? 90 : kv >= 220 ? 78 : 66) });
  const buses = [
    B('NPP500', 'АЭС ОРУ-500', 500, 280, 420, 100),
    B('N500', 'ПС-500 Северная', 500, 460, 190),
    B('S500', 'ПС-500 Южная', 500, 460, 660),
    B('E500', 'ПС-500 Восточная', 500, 980, 420),
    B('N220', 'ПС Северная 220', 220, 640, 190),
    B('GTU220', 'ГТЭС ОРУ-220', 220, 640, 70),
    B('C1_220', 'ПС Актау 220', 220, 820, 70),
    B('C1_110', 'ПС Актау 110', 110, 1000, 70, 80),
    B('C1_10', 'Актау 10 кВ', 10, 1170, 70),
    B('WIND220', 'ВЭС ОРУ-220', 220, 800, 280),
    B('E220', 'ПС Восточная 220', 220, 1160, 420),
    B('MET220', 'ПС Металлург 220', 220, 1340, 420),
    B('MET10', 'Металлург 10 кВ', 10, 1340, 300),
    B('C3_110', 'ПС Бейнеу 110', 110, 1160, 540),
    B('C3_10', 'Бейнеу 10 кВ', 10, 1340, 540),
    B('CEM110', 'ПС Цемзавод 110', 110, 1160, 660),
    B('CEM10', 'Цемзавод 10 кВ', 10, 1340, 660),
    B('V110', 'ПС Сельская 110', 110, 980, 660),
    B('V35', 'ПС Сельская 35', 35, 980, 780),
    B('V1_35', 'ПС Ак-Шукур 35', 35, 1160, 780),
    B('V1_10', 'Ак-Шукур 10 кВ', 10, 1340, 780),
    B('V2_35', 'ПС Тущыкудук 35', 35, 800, 780),
    B('V2_10', 'Тущыкудук 10 кВ', 10, 800, 860),
    B('S220', 'ПС Южная 220', 220, 640, 660),
    B('C2_110', 'ПС Жанаозен 110', 110, 640, 540),
    B('C2_10', 'Жанаозен 10 кВ', 10, 800, 540),
    B('PV110', 'СЭС ОРУ-110', 110, 460, 540),
    B('NHZ110', 'ПС Нефтехим 110', 110, 460, 780),
    B('NHZ10', 'Нефтехим 10 кВ', 10, 460, 860),
    B('GPP110', 'ГПЭС ОРУ-110', 110, 280, 780)
  ];
  const lines = [];
  const L = (id, name, from, to, len, n, wire) => {
    for (let c = 1; c <= n; c++) lines.push({ id: n > 1 ? id + '-' + c : id, name: name + (n > 1 ? ' Ц' + c : ''), from, to, len, wire: wire || null });
  };
  L('L500-1', 'ВЛ-500 АЭС–Северная', 'NPP500', 'N500', 120, 2);
  L('L500-3', 'ВЛ-500 АЭС–Южная', 'NPP500', 'S500', 140, 2);
  L('L500-4', 'ВЛ-500 Северная–Восточная', 'N500', 'E500', 210, 1);
  L('L500-5', 'ВЛ-500 Южная–Восточная', 'S500', 'E500', 190, 1);
  L('L220-GC', 'ВЛ-220 ГТЭС–Актау', 'GTU220', 'C1_220', 25, 3, '2×АС-300/39');
  L('L220-NC', 'ВЛ-220 Северная–Актау', 'N220', 'C1_220', 45, 2);
  L('L220-GN', 'ВЛ-220 ГТЭС–Северная', 'GTU220', 'N220', 60, 2);
  L('L220-EM', 'ВЛ-220 Восточная–Металлург', 'E220', 'MET220', 30, 2, '2×АС-300/39');
  L('L220-WE', 'ВЛ-220 ВЭС–Восточная', 'WIND220', 'E220', 90, 1);
  L('L110-CP', 'ВЛ-110 Жанаозен–СЭС', 'C2_110', 'PV110', 35, 2);
  L('L110-NG', 'ВЛ-110 Нефтехим–ГПЭС', 'NHZ110', 'GPP110', 4, 2);
  L('L110-CN', 'ВЛ-110 Жанаозен–Нефтехим', 'C2_110', 'NHZ110', 30, 1);
  L('L110-BC', 'ВЛ-110 Бейнеу–Цемзавод', 'C3_110', 'CEM110', 40, 2, 'АС-400/51');
  L('L110-VB', 'ВЛ-110 Сельская–Бейнеу', 'V110', 'C3_110', 30, 1);
  L('L110-VC', 'ВЛ-110 Сельская–Цемзавод', 'V110', 'CEM110', 25, 1);
  lines[lines.length - 1].open = true; // нормально разомкнутый транзит (слабое сечение Бейнеу–Цемзавод)
  L('L35-V1', 'ВЛ-35 Сельская–Ак-Шукур', 'V35', 'V1_35', 20, 1);
  L('L35-V2', 'ВЛ-35 Сельская–Тущыкудук', 'V35', 'V2_35', 25, 1);

  const trafos = [];
  // rpn: [min,max,step%,auto,vset]
  const T = (id, name, hv, lv, snom, uk, n, rpn) => {
    for (let c = 1; c <= n; c++) trafos.push({ id: n > 1 ? id + '-' + c : id, name: name + (n > 1 ? '-' + c : ''), hv, lv, snom, uk, rpn: rpn ? { min: rpn[0], max: rpn[1], step: rpn[2], auto: rpn[3], vset: rpn[4], pos: 0 } : null });
  };
  T('AT-N', 'АТ Северная 500/220', 'N500', 'N220', 501, 11, 2, [-8, 8, 1.5, false, 1.05]);
  T('AT-S', 'АТ Южная 500/220', 'S500', 'S220', 501, 11, 3, [-8, 8, 1.5, false, 1.05]);
  T('AT-E', 'АТ Восточная 500/220', 'E500', 'E220', 501, 11, 3, [-8, 8, 1.5, false, 1.05]);
  T('AT-C1', 'АТ Актау 220/110 (экв.)', 'C1_220', 'C1_110', 800, 11, 2, [-6, 6, 2, true, 1.045]);
  T('T-C1', 'Т Актау 110/10 (экв.)', 'C1_110', 'C1_10', 1300, 10.5, 1, [-9, 9, 1.78, true, 1.05]);
  T('AT-C2', 'АТ Жанаозен 220/110 (экв.)', 'S220', 'C2_110', 600, 11, 2, [-6, 6, 2, true, 1.045]);
  T('T-C2', 'Т Жанаозен 110/10 (экв.)', 'C2_110', 'C2_10', 950, 10.5, 1, [-9, 9, 1.78, true, 1.05]);
  T('AT-NHZ', 'АТ Нефтехим 220/110', 'S220', 'NHZ110', 250, 11, 2, [-6, 6, 2, true, 1.045]);
  T('T-NHZ', 'Т Нефтехим 110/10 (экв.)', 'NHZ110', 'NHZ10', 450, 10.5, 1, [-9, 9, 1.78, true, 1.05]);
  T('AT-C3', 'АТ Бейнеу 220/110 (экв.)', 'E220', 'C3_110', 750, 11, 2, [-6, 6, 2, true, 1.045]);
  T('T-C3', 'Т Бейнеу 110/10 (экв.)', 'C3_110', 'C3_10', 700, 10.5, 1, [-9, 9, 1.78, true, 1.05]);
  T('T-MET', 'Т Металлург 220/10 (экв.)', 'MET220', 'MET10', 600, 12, 1, [-9, 9, 1.78, true, 1.05]);
  T('T-CEM', 'Т Цемзавод 110/10 (экв.)', 'CEM110', 'CEM10', 260, 10.5, 1, [-9, 9, 1.78, true, 1.05]);
  T('T-V', 'Т Сельская 110/35', 'V110', 'V35', 25, 10.5, 1, [-9, 9, 1.78, true, 1.05]);
  T('T-V1', 'Т Ак-Шукур 35/10', 'V1_35', 'V1_10', 10, 7.5, 1, [-6, 6, 1.5, true, 1.05]);
  T('T-V2', 'Т Тущыкудук 35/10', 'V2_35', 'V2_10', 6.3, 7.5, 1, [-6, 6, 1.5, true, 1.05]);

  const stations = [
    { id: 'NPP', name: 'АЭС «Каспийская»', type: 'NPP', bus: 'NPP500', n: 2, x: 110, y: 420, vset: 1.03, init: { on: 2, p: 950 }, bsu: { n: 4, unitP: 6.3 } },
    { id: 'GTU', name: 'ГТЭС', type: 'GTU', bus: 'GTU220', n: 8, x: 470, y: 70, vset: 1.04, init: { on: 8, p: 130 }, bsu: { n: 2, unitP: 3 } },
    { id: 'GPP', name: 'ГПЭС', type: 'GPP', bus: 'GPP110', n: 12, x: 110, y: 780, vset: 1.04, init: { on: 8, p: 8 } },
    { id: 'WIND', name: 'ВЭС «Мангистау»', type: 'WIND', bus: 'WIND220', n: 75, x: 640, y: 300, vset: 1.03 },
    { id: 'PV', name: 'СЭС «Каракия»', type: 'PV', bus: 'PV110', n: 30, x: 280, y: 560, vset: 1.03 }
  ];
  // catI — доля I категории; dar — спецочередь ДАР; zmn — неответственные двигатели (ЗМН); achr — объём АЧР
  const loads = [
    { id: 'C1', name: 'Актау', type: 'city', bus: 'C1_10', ppeak: 1100, pf: 0.95, catI: 0.20, dar: 0.10, zmn: 0, achr: 0.45, x: 1310, y: 70 },
    { id: 'C2', name: 'Жанаозен', type: 'city', bus: 'C2_10', ppeak: 800, pf: 0.95, catI: 0.20, dar: 0.10, zmn: 0, achr: 0.45, x: 920, y: 540 },
    { id: 'C3', name: 'Бейнеу', type: 'city', bus: 'C3_10', ppeak: 600, pf: 0.95, catI: 0.20, dar: 0.10, zmn: 0, achr: 0.45, x: 1470, y: 540 },
    { id: 'MET', name: 'Металлургический', type: 'plant', bus: 'MET10', ppeak: 450, pf: 0.92, catI: 0.20, dar: 0.40, zmn: 0.20, achr: 0.20, x: 1470, y: 300 },
    { id: 'NHZ', name: 'Нефтехимический', type: 'plant', bus: 'NHZ10', ppeak: 350, pf: 0.92, catI: 0.15, dar: 0, zmn: 0.20, achr: 0.40, x: 610, y: 860 },
    { id: 'CEM', name: 'Цементный', type: 'plant', bus: 'CEM10', ppeak: 200, pf: 0.91, catI: 0.10, dar: 0.40, zmn: 0.20, achr: 0.30, x: 1470, y: 660 },
    { id: 'V1', name: 'с. Ак-Шукур', type: 'village', bus: 'V1_10', ppeak: 8, pf: 0.92, catI: 0.10, dar: 0, zmn: 0, achr: 0.50, x: 1470, y: 780 },
    { id: 'V2', name: 'с. Тущыкудук', type: 'village', bus: 'V2_10', ppeak: 5, pf: 0.92, catI: 0.10, dar: 0, zmn: 0, achr: 0.50, x: 940, y: 860 }
  ];
  // Шунтирующие реакторы 500 кВ (ШР) и батареи статических конденсаторов (БСК). q, Мвар при Uном: «−» реактор, «+» БСК
  const shunts = [
    { id: 'SR-N', name: 'ШР-500 Северная', bus: 'N500', q: -180, on: true },
    { id: 'SR-S', name: 'ШР-500 Южная', bus: 'S500', q: -180, on: false },
    { id: 'SR-E', name: 'ШР-500 Восточная', bus: 'E500', q: -180, on: false },
    { id: 'BSK-C1', name: 'БСК-110 Актау', bus: 'C1_110', q: 200, on: true },
    { id: 'BSK-C2', name: 'БСК-110 Жанаозен', bus: 'C2_110', q: 150, on: true },
    { id: 'BSK-C3', name: 'БСК-110 Бейнеу', bus: 'C3_110', q: 120, on: true },
    { id: 'BSK-E', name: 'БСК-220 Восточная', bus: 'E220', q: 150, on: true },
    { id: 'BSK-NHZ', name: 'БСК-10 Нефтехим', bus: 'NHZ10', q: 80, on: true },
    { id: 'BSK-MET', name: 'БСК-10 Металлург', bus: 'MET10', q: 120, on: true },
    { id: 'BSK-CEM', name: 'БСК-10 Цемзавод', bus: 'CEM10', q: 60, on: true }
  ];
  // Привязка устройств ПА к элементам схемы
  const pa = {
    chda: { station: 'GPP', load: 'NHZ', open: ['AT-NHZ-1', 'AT-NHZ-2', 'L110-CN'] },
    lapnu: { station: 'NPP' },
    darTrigger: 'NPP'
  };
  // Подстанции: группы шин, отображаемые одной карточкой. Положения карточек
  const SS = (id, name, x, y, list) => ({ id, name, x, y, buses: list });
  const substations = [
    SS('SS-N', 'ПС-500 Северная', 480, 190, ['N500', 'N220']),
    SS('SS-S', 'ПС-500 Южная', 480, 650, ['S500', 'S220']),
    SS('SS-E', 'ПС-500 Восточная', 1000, 420, ['E500', 'E220']),
    SS('SS-C1', 'ПС Актау', 800, 60, ['C1_220', 'C1_110', 'C1_10']),
    SS('SS-MET', 'ПС Металлург', 1260, 330, ['MET220', 'MET10']),
    SS('SS-C3', 'ПС Бейнеу', 1260, 520, ['C3_110', 'C3_10']),
    SS('SS-CEM', 'ПС Цемзавод', 1260, 700, ['CEM110', 'CEM10']),
    SS('SS-V', 'ПС Сельская', 1000, 720, ['V110', 'V35']),
    SS('SS-V1', 'ПС Ак-Шукур', 1180, 860, ['V1_35', 'V1_10']),
    SS('SS-V2', 'ПС Тущыкудук', 780, 860, ['V2_35', 'V2_10']),
    SS('SS-C2', 'ПС Жанаозен', 720, 600, ['C2_110', 'C2_10']),
    SS('SS-NHZ', 'ПС Нефтехим', 480, 790, ['NHZ110', 'NHZ10'])
  ];
  const pos = { NPP: [110, 420], GTU: [480, 60], GPP: [200, 790], WIND: [760, 300], PV: [560, 500],
    C1: [1060, 60], C2: [920, 600], C3: [1480, 520], MET: [1480, 330], NHZ: [480, 890], CEM: [1480, 700], V1: [1400, 860], V2: [780, 960] };
  for (const o of [...stations, ...loads]) if (pos[o.id]) { o.x = pos[o.id][0]; o.y = pos[o.id][1]; }
  return { version: 4, preset: 'extended', buses, lines, trafos, stations, loads, shunts, substations, pa };
}

/* Простая схема по умолчанию: 2 электростанции, 3 подстанции, 2 потребителя */
function simpleModel() {
  const B = (id, name, kv) => ({ id, name, kv, x: 0, y: 0, w: 70 });
  const buses = [
    B('GTU220', 'ГТЭС ОРУ-220', 220), B('WIND110', 'ВЭС ОРУ-110', 110),
    B('CEN220', 'Центральная 220 кВ', 220), B('CEN110', 'Центральная 110 кВ', 110),
    B('CITY220', 'Актау 220 кВ', 220), B('CITY10', 'Актау 10 кВ', 10),
    B('ZAV110', 'Завод 110 кВ', 110), B('ZAV10', 'Завод 10 кВ', 10)
  ];
  const lines = [];
  const L = (id, name, from, to, len, n, wire) => { for (let c = 1; c <= n; c++) lines.push({ id: n > 1 ? id + '-' + c : id, name: name + (n > 1 ? ' Ц' + c : ''), from, to, len, wire: wire || null }); };
  L('L-GC', 'ВЛ-220 ГТЭС–Актау', 'GTU220', 'CITY220', 35, 2);
  L('L-GN', 'ВЛ-220 ГТЭС–Центральная', 'GTU220', 'CEN220', 60, 1);
  L('L-CN', 'ВЛ-220 Актау–Центральная', 'CITY220', 'CEN220', 50, 1);
  L('L-NZ', 'ВЛ-110 Центральная–Завод', 'CEN110', 'ZAV110', 25, 2, 'АС-400/51');
  L('L-WZ', 'ВЛ-110 ВЭС–Завод', 'WIND110', 'ZAV110', 20, 1);
  const trafos = [];
  const T = (id, name, hv, lv, snom, uk, n, rpn) => { for (let c = 1; c <= n; c++) trafos.push({ id: n > 1 ? id + '-' + c : id, name: name + (n > 1 ? '-' + c : ''), hv, lv, snom, uk, rpn: { min: rpn[0], max: rpn[1], step: rpn[2], auto: true, vset: rpn[3], pos: 0 } }); };
  T('AT-CEN', 'АТ Центральная 220/110', 'CEN220', 'CEN110', 200, 11, 2, [-6, 6, 2, 1.045]);
  T('T-CITY', 'Т Актау 220/10', 'CITY220', 'CITY10', 320, 12, 2, [-9, 9, 1.78, 1.05]);
  T('T-ZAV', 'Т Завод 110/10', 'ZAV110', 'ZAV10', 160, 10.5, 2, [-9, 9, 1.78, 1.05]);
  const stations = [
    { id: 'GTU', name: 'ГТЭС «Каспий»', type: 'GTU', bus: 'GTU220', n: 6, unitP: 150, x: 140, y: 300, vset: 1.04, init: { on: 6, p: 90 }, bsu: { n: 2, unitP: 3 } },
    { id: 'WIND', name: 'ВЭС «Мангистау»', type: 'WIND', bus: 'WIND110', n: 25, x: 1000, y: 560, vset: 1.03 }
  ];
  const loads = [
    { id: 'C1', name: 'Город Актау', type: 'city', bus: 'CITY10', ppeak: 450, pf: 0.95, catI: 0.20, dar: 0.10, zmn: 0, achr: 0.45, x: 960, y: 110 },
    { id: 'ZAV', name: 'Завод «Металлург»', type: 'plant', bus: 'ZAV10', ppeak: 180, pf: 0.92, catI: 0.20, dar: 0.30, zmn: 0.20, achr: 0.30, x: 1260, y: 360 }
  ];
  const shunts = [
    { id: 'BSK-CITY', name: 'БСК-10 Актау', bus: 'CITY10', q: 60, on: true },
    { id: 'BSK-ZAV', name: 'БСК-10 Завод', bus: 'ZAV10', q: 40, on: true }
  ];
  const substations = [
    { id: 'SS-CITY', name: 'ПС Актау', x: 560, y: 110, buses: ['CITY220', 'CITY10'] },
    { id: 'SS-CEN', name: 'ПС Центральная', x: 560, y: 470, buses: ['CEN220', 'CEN110'] },
    { id: 'SS-ZAV', name: 'ПС Завод', x: 1000, y: 360, buses: ['ZAV110', 'ZAV10'] }
  ];
  return { version: 4, preset: 'simple', buses, lines, trafos, stations, loads, shunts, substations, pa: {} };
}
function defaultModel(preset) { return preset === 'extended' ? extendedModel() : simpleModel(); }

/* --------------------------- МАТЕМАТИКА ----------------------------- */
function solveLin(A, b) { // Гаусс с выбором главного элемента; A портится
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c, mx = Math.abs(A[c][c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r][c]); if (v > mx) { mx = v; p = r; } }
    if (mx < 1e-12) return null;
    if (p !== c) { const t = A[p]; A[p] = A[c]; A[c] = t; const tb = b[p]; b[p] = b[c]; b[c] = tb; }
    const Ac = A[c], piv = Ac[c];
    for (let r = c + 1; r < n; r++) {
      const Ar = A[r], k = Ar[c] / piv;
      if (k === 0) continue;
      for (let j = c; j < n; j++) Ar[j] -= k * Ac[j];
      b[r] -= k * b[c];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let j = r + 1; j < n; j++) s -= A[r][j] * x[j];
    x[r] = s / A[r][r];
  }
  return x;
}
function zeros(n, m) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = new Float64Array(m); return a; }
// Обращение комплексной матрицы (Гаусс–Жордан), re/im раздельно
function cInv(Re, Im) {
  const n = Re.length;
  const ar = Re.map(r => Array.from(r).concat(new Array(n).fill(0)));
  const ai = Im.map(r => Array.from(r).concat(new Array(n).fill(0)));
  for (let i = 0; i < n; i++) ar[i][n + i] = 1;
  const m = 2 * n;
  for (let c = 0; c < n; c++) {
    let p = c, mx = -1;
    for (let r = c; r < n; r++) { const v = ar[r][c] ** 2 + ai[r][c] ** 2; if (v > mx) { mx = v; p = r; } }
    if (mx < 1e-18) return null;
    [ar[p], ar[c]] = [ar[c], ar[p]]; [ai[p], ai[c]] = [ai[c], ai[p]];
    const pr = ar[c][c], pi = ai[c][c], d = pr * pr + pi * pi;
    const ir = pr / d, ii = -pi / d;
    for (let j = 0; j < m; j++) { const xr = ar[c][j], xi = ai[c][j]; ar[c][j] = xr * ir - xi * ii; ai[c][j] = xr * ii + xi * ir; }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const kr = ar[r][c], ki = ai[r][c];
      if (kr === 0 && ki === 0) continue;
      for (let j = 0; j < m; j++) { const xr = ar[c][j], xi = ai[c][j]; ar[r][j] -= kr * xr - ki * xi; ai[r][j] -= kr * xi + ki * xr; }
    }
  }
  return { re: ar.map(r => r.slice(n)), im: ai.map(r => r.slice(n)) };
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function randn() { let u = 0, v = 0; while (u === 0) u = Math.random(); while (v === 0) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function fmtDur(sec) { sec = Math.max(0, Math.ceil(sec)); return sec >= 120 ? Math.ceil(sec / 60) + ' мин' : sec + ' с'; }
function fmtTime(sec) {
  sec = ((sec % 86400) + 86400) % 86400;
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + s.toFixed(3).padStart(6, '0');
}

/* Дизель-генераторы пуска с нуля: рассчитываются автоматически на пуск одного агрегата
   (собственные нужды станции + пусковые нужды агрегата) с запасом 15 %. Стандартный ряд мощностей ДГ, МВт */
const DG_RATINGS = [0.5, 0.8, 1, 1.25, 1.6, 2, 2.5, 3.2, 4, 5, 6.3];
function autoBSU(ty, unitP) {
  const need = (ty.snBase || 0) + (ty.aux || 0) * unitP;
  if (!ty.sync || need <= 0.05) return null;
  const req = need * 1.15;
  for (const n of [2, 3, 4]) { const r = DG_RATINGS.find(x => x * n >= req); if (r) return { n, unitP: r, need, state: 'off', tLeft: 0 }; }
  const n = Math.ceil(req / 6.3); return { n, unitP: 6.3, need, state: 'off', tLeft: 0 };
}

/* ---------------------------- СИМУЛЯТОР ----------------------------- */
class Sim {
  constructor(model) {
    this.model = JSON.parse(JSON.stringify(model));
    this.reset();
  }

  reset() {
    const m = this.model;
    this.t = 0; this.clock0 = CFG.startHour * 3600;
    this.log = []; this.logSeq = 0; this.queue = [];
    this.flags = { arcm: true, dar: CFG.pa.dar, achr: true, chapv: true, aosn: true, aopo: true, lapnu: true, alar: true, chda: true, aopch: true, aopn: true, zmn: true, uprot: true, nextBreakerFail: false };
    this.score = { value: CFG.score.start, pen: { f: 0, u: 0, ovl: 0, ens: 0, blackout: 0 }, bonus: 0, ensMWh: 0, normalTime: 0, viol: [] };
    this.violActive = {};
    this.trend = { fast: [], slow: [], lastFast: -1, lastSlow: -1 };
    this.lfTimer = 0; this.dirty = true; this.lfFailCount = {}; this.divT = {};
    this.wx = { wind: 0.45, windTarget: 0.45, windOverride: null, cloud: 1.0, cloudOverride: null };
    // шины
    this.buses = m.buses.map((b, i) => ({ ...b, i, V: 1, th: 0, f: CFG.f0, live: false, isl: -1, qlim: 0 }));
    this.bIdx = new Map(this.buses.map(b => [b.id, b.i]));
    // ветви
    this.branches = [];
    for (const l of m.lines) {
      const f = this.bIdx.get(l.from), t = this.bIdx.get(l.to);
      if (f == null || t == null) continue;
      const kv = this.buses[f].kv;
      const wname = l.wire || CFG.defaultWire[kv] || 'АС-240/32';
      const w = CFG.wires[wname];
      const Zb = kv * kv / CFG.Sb;
      const par = Math.max(1, l.par || 1); // пучок параллельных кабелей (эквивалент распредсети 6–10 кВ)
      const r = w.r0 * l.len / Zb / par, x = w.x0 * l.len / Zb / par, d = r * r + x * x;
      this.branches.push({ id: l.id, kind: 'line', name: l.name, f, t, kv, len: l.len, wire: wname, par,
        g: r / d, b: -x / d, bsh: w.b0 * l.len * Zb * par, a: 1, Idop: w.Idop * par, Sdop: Math.sqrt(3) * kv * w.Idop * par / 1000,
        closed: !l.open, P: [0, 0], Q: [0, 0], I: [0, 0], load: 0, temp: CFG.thermal.Tamb, tm: {}, apvBlocked: false, fault: null,
        pts: l.pts || null, cable: !!w.cable,
        sw: [{ sb: true, b: !l.open, sl: true, gn: false }, { sb: true, b: !l.open, sl: true, gn: false }] });
    }
    for (const tr of m.trafos) {
      const f = this.bIdx.get(tr.hv), t = this.bIdx.get(tr.lv);
      if (f == null || t == null) continue;
      const x = tr.uk / 100 * CFG.Sb / tr.snom, r = x / 40, d = r * r + x * x;
      const rpn = tr.rpn ? { ...tr.rpn } : null;
      this.branches.push({ id: tr.id, kind: 'trafo', name: tr.name, f, t, kv: this.buses[f].kv, kvLv: this.buses[t].kv, snom: tr.snom, uk: tr.uk,
        g: r / d, b: -x / d, bsh: 0, a: rpn ? 1 + rpn.pos * rpn.step / 100 : 1, rpn, Sdop: tr.snom,
        closed: !tr.open, P: [0, 0], Q: [0, 0], I: [0, 0], load: 0, tm: {}, fault: null,
        sw: [{ sb: true, b: !tr.open, sl: true, gn: false }, { sb: true, b: !tr.open, sl: true, gn: false }] });
    }
    this.brIdx = new Map(this.branches.map((b, i) => [b.id, i]));
    // шунты
    this.shunts = (m.shunts || []).map(s => ({ ...s, bi: this.bIdx.get(s.bus) })).filter(s => s.bi != null);
    this.shunts.forEach((s, i) => s.i = i);
    // станции
    this.stations = m.stations.map((s, i) => {
      const ty = CFG.gen[s.type];
      const st = { ...s, i, bi: this.bIdx.get(s.bus), ty, Pe: 0, Q: 0, tm: {} };
      if (ty.sync) {
        st.units = [];
        const uP = s.unitP || ty.unitP;
        const on = s.init ? s.init.on : s.n, p = s.init ? s.init.p : uP * 0.6;
        for (let k = 0; k < s.n; k++) {
          const u = { k, name: ty.unitName + '-' + (k + 1), pnom: uP, state: k < on ? 'on' : 'off', pset: k < on ? p : 0, pref: k < on ? p : 0, pm: k < on ? p : 0, psec: 0, Pe: 0, tLeft: 0, blockedUntil: 0, fast: 0, tm: {} };
          st.units.push(u);
        }
        st.arcm = s.type === 'GTU' || s.type === 'TPP' || s.type === 'DG' || s.type === 'GPP' || s.type === 'HPP';
        st.bsu = autoBSU(ty, uP);
      } else {
        st.unitP = s.unitP || ty.unitP; st.pnom = st.unitP * s.n; st.nOn = s.startOff ? 0 : s.n; st.state = s.startOff ? 'off' : 'on'; st.P = 0; st.curtail = st.pnom; st.avail = 0; st.ramp = null;
      }
      return st;
    }).filter(s => s.bi != null);
    this.stIdx = new Map(this.stations.map(s => [s.id, s.i]));
    // подстанции: ТСН и аккумуляторная батарея оперативного тока
    this.subs = (m.substations || []).map(ss => {
      const bis = ss.buses.map(id => this.bIdx.get(id)).filter(x => x != null);
      if (!bis.length) return null;
      const low = bis.slice().sort((a, b) => this.buses[a].kv - this.buses[b].kv)[0], hi = Math.max(...bis.map(b => this.buses[b].kv));
      return { id: ss.id, name: ss.name, bis, tsnBi: low, tsnP: ss.tsnP != null ? ss.tsnP : (hi >= 110 ? CFG.tsn.P110 : CFG.tsn.P35), tsnOn: true, batt: 1, opTok: true };
    }).filter(Boolean);
    this.subOfBus = new Map(); this.subs.forEach(sb => sb.bis.forEach(b => this.subOfBus.set(b, sb)));
    // нагрузки
    this.loads = m.loads.map((l, i) => {
      const lt = CFG.loadTypes[l.type];
      const ld = { ...l, i, bi: this.bIdx.get(l.bus), lt, noise: 0, P0: 0, P: 0, Q: 0, served: 1, blocks: [], tm: {}, wasBlack: false, blackT: 0, brk: true };
      // блоки фидеров
      const B = (frac, cat, role, stage) => ld.blocks.push({ frac, cat, role, stage, on: true, reason: '', tm: 0 });
      B(l.catI, 1, 'I', -1);
      if (l.dar > 0) B(l.dar, 2, 'dar', -1);
      if (l.zmn > 0) B(l.zmn, 3, 'zmn', -1);
      const nA = CFG.pa.achr1.f.length;
      for (let k = 0; k < nA; k++) B(l.achr / nA, k < 4 ? 3 : 2, 'achr', k);
      const free = 1 - l.catI - l.dar - l.zmn - l.achr;
      if (free > 0.001) { const nf = Math.max(1, Math.round(free / 0.06)); for (let k = 0; k < nf; k++) B(free / nf, 2, 'free', -1); }
      return ld;
    }).filter(l => l.bi != null);
    for (const l of this.loads) l.unfed = !this.branches.some(br => br.f === l.bi || br.t === l.bi) && !this.stations.some(st => st.bi === l.bi);
    this.paMap = m.pa || {};
    this.updateProfiles(0);
    this.balanceInitial();
    this.runLF();
    this.addLog('Режим', 'info', 'Тренажёр запущен. Исходный режим ' + fmtTime(this.clock0).slice(0, 5) + '.');
    this.selfTest();
  }

  get clock() { return this.clock0 + this.t; }
  hour() { return ((this.clock / 3600) % 24 + 24) % 24; }

  addLog(type, sev, text) {
    const e = { id: ++this.logSeq, t: this.clock, type, sev, text };
    // разбор причин: инициирующие события запоминаются, у срабатываний защит и нарушений — причина и корневая причина
    if (this.isInitiator(type, text)) { (this.inits = this.inits || []).push({ t: this.clock, text }); if (this.inits.length > 30) this.inits.shift(); }
    else if (sev === 'alarm' || (sev === 'warn' && (type === 'РЗ' || type === 'ПА' || type === 'Нарушение'))) {
      try { const c = this.explainCause(text); if (c) { e.why = c.why; e.root = c.root; } } catch (err) { /* разбор не должен мешать журналу */ }
    }
    this.log.push(e);
    if (this.log.length > 3000) this.log.splice(0, this.log.length - 3000);
    return e;
  }
  isInitiator(type, text) {
    if (type === 'Инструктор') return true;
    if (/^КЗ \d?ф/.test(text)) return true;
    if (type === 'Диспетчер' && /отключён диспетчером|команда «Останов»|остановлен|вывод в ремонт|ограничение мощности|отключение по команде|выведена из работы|ТСН .*отключён/.test(text)) return true;
    return false;
  }
  /* причина срабатывания (по состоянию модели сейчас) и корневая причина (последнее инициирующее событие за 15 мин) */
  explainCause(text) {
    const S = this.summary(), f = S.f, def = Math.max(0, S.Pd - S.Pg);
    let why = '', cat = '';
    if (/УРОВ|отказ выключателя/i.test(text)) { why = 'выключатель не отключил КЗ — УРОВ отключил соседние присоединения'; cat = 'kz'; }
    else if (/ДЗЛ|ДФЗ|ДЗШ|ДЗ\b|ДЗ,|ТЗНП|МТЗ|ТО\b|КЗ|ГЗ|АПВ неуспешн|дифзащит|дистанционн/.test(text)) { why = 'короткое замыкание — защита отключила повреждённый элемент'; cat = 'kz'; }
    else if (/устойчив|АЛАР|асинхрон|синхронизм/i.test(text)) { why = 'потеря синхронизма: генераторы не удержали угол после возмущения'; cat = 'stab'; }
    else if (/АЧР|ЧАПВ|ДАР|81U|ЧДА.*сниж|частота .* ниже|Частота 4\d|вне .*Нужна загрузка|Загрузите/.test(text) || (/[Чч]астот/.test(text) && f && f < 49.8)) { why = 'частота ' + (f ? f.toFixed(2) + ' Гц' : 'низкая') + (def > 1 ? ': спрос больше генерации примерно на ' + def.toFixed(0) + ' МВт' : ': генерации не хватает') + ', вращающийся резерв ' + S.res.toFixed(0) + ' МВт'; cat = 'flo'; }
    else if (/АОПЧ|81O|LFSM|разгрузк|Нужна разгрузка|Разгрузите/.test(text) || (/[Чч]астот/.test(text) && f > 50.2)) { why = 'частота ' + f.toFixed(2) + ' Гц: генерация больше потребления'; cat = 'fhi'; }
    else if (/АОСН|ЗМН|лавин|U=|напряжен/i.test(text)) { why = 'напряжение ниже допустимого: не хватает реактивной мощности, сеть сильно загружена'; cat = 'u'; }
    else if (/АОПН|повышени/i.test(text)) { why = 'напряжение выше допустимого: избыток реактивной мощности (зарядная мощность линий)'; cat = 'uhi'; }
    else if (/АОПО|перегруз|перегрев|ЛАПНУ|ФОЛ|провис/i.test(text)) { why = 'ток выше длительно допустимого: по элементу идёт слишком большой переток'; cat = 'ovl'; }
    else if (/погаш|нет напряжения|потеря напряжения|остров|без синхронной генерации|АКБ/i.test(text)) { why = 'часть сети отделилась и осталась без питания'; cat = 'dead'; }
    else if (/аварийное отключение/.test(text)) { why = 'защита отключила агрегат'; cat = 'unit'; }
    else return null;
    // корневая причина — последнее подходящее по смыслу инициирующее событие за 15 мин
    const REL = { flo: /блок|агрегат|ГТУ|ГПА|станци|АЭС|ТЭС|ГЭС|ВЭС|СЭС|ветр|облачн|останов|погашен|отключ/i, fhi: /нагруз|погашен|отключ|ВЭС|СЭС/i, kz: /КЗ|ложн|отказ/i, stab: /КЗ|отключ/i, ovl: /отключ|КЗ|ремонт|блок|станци/i, u: /отключ|КЗ|ремонт|ТСН|реактор|БСК/i, uhi: /отключ|нагруз/i, dead: /отключ|КЗ|погашен|ремонт/i, unit: /./ };
    const recent = (this.inits || []).filter(x => this.clock - x.t <= 900 && this.clock - x.t >= 0);
    const last = recent.filter(x => (REL[cat] || /./).test(x.text)).pop() || recent.pop();
    let root;
    if (last) root = fmtTime(last.t).slice(0, 8) + ' — ' + last.text.replace(/\.$/, '');
    else root = {
      flo: 'рост потребления по суточному графику при недостаточном резерве генерации',
      fhi: 'снижение потребления или избыток генерации (ВИЭ, агрегаты на техминимуме)',
      u: 'высокая загрузка сети и нехватка источников реактивной мощности',
      uhi: 'малая загрузка линий высокого напряжения без шунтирующих реакторов',
      ovl: 'перераспределение перетоков: сеть загружена выше пропускной способности',
      kz: 'повреждение в сети',
      stab: 'тяжёлое возмущение в сети',
      dead: 'отключение связей с сетью',
      unit: 'отказ оборудования станции',
    }[cat];
    return { why, root };
  }
  schedule(dt, fn, label) { this.queue.push({ t: this.t + dt, t0: this.t, fn, label }); this.queue.sort((a, b) => a.t - b.t); }

  /* ---------------- профили нагрузки и ВИЭ ---------------- */
  profile(type, h) {
    const p = CFG.profiles[type]; const i = Math.floor(h) % 24, j = (i + 1) % 24, fr = h - Math.floor(h);
    return p[i] * (1 - fr) + p[j] * fr;
  }
  updateProfiles(dt) {
    const h = this.hour();
    for (const l of this.loads) {
      if (dt > 0) l.noise += -l.noise / 120 * dt + 0.0008 * randn() * Math.sqrt(dt);
      l.noise = clamp(l.noise, -0.02, 0.02);
      l.P0 = l.manual ? Math.max(0, +l.manualP || 0) : l.ppeak * this.profile(l.type, h) * (1 + l.noise);
    }
    const wx = this.wx;
    if (dt > 0) {
      wx.windTarget += (0.45 + 0.2 * Math.sin(this.clock / 9000) - wx.windTarget) * dt / 900 + 0.01 * randn() * Math.sqrt(dt);
      wx.windTarget = clamp(wx.windTarget, 0.05, 0.95);
      const tgt = wx.windOverride != null ? wx.windOverride.v : wx.windTarget;
      const tau = wx.windOverride != null ? wx.windOverride.tau : 30;
      wx.wind += (tgt - wx.wind) * Math.min(1, dt / tau);
      if (wx.windOverride && this.t > wx.windOverride.until) { wx.windOverride = null; this.addLog('Режим', 'info', 'Ветер возвращается к прогнозу.'); }
      wx.cloud += (1 - wx.cloud) * dt / 300 + 0.004 * randn() * Math.sqrt(dt);
      if (Math.random() < dt / 1800) wx.cloud -= 0.3 * Math.random();
      wx.cloud = clamp(wx.cloud, 0.25, 1);
      if (wx.cloudOverride) { wx.cloud = Math.min(wx.cloud, wx.cloudOverride.v); if (this.t > wx.cloudOverride.until) wx.cloudOverride = null; }
    }
    const sun = h > 6 && h < 19.5 ? Math.max(0, Math.sin(Math.PI * (h - 6) / 13.5)) : 0;
    for (const s of this.stations) {
      if (s.type === 'WIND') s.avail = clamp(wx.wind, 0, 1);
      else if (s.type === 'PV') s.avail = sun * wx.cloud;
    }
  }

  /* ---------------- начальное распределение ---------------- */
  balanceInitial() {
    for (const s of this.stations) if (!s.ty.sync) s.P = Math.min(s.avail * s.pnom, s.curtail);
    // баланс каждого острова отдельно: агрегаты одного острова не покрывают небаланс другого
    for (let it = 0; it < 8; it++) {
      this.runLF(); let any = false;
      for (const isl of this.islands) {
        if (!isl.live) continue;
        const lamMW = isl.lam * CFG.Sb;
        if (Math.abs(lamMW) >= 0.2 && this.rebalance(lamMW, isl)) any = true;
      }
      if (!any) break;
    }
    this.commitMain();
    // малые острова (станция без нагрузки или с малой нагрузкой): лишние агрегаты в резерв, оставшиеся — по нагрузке
    const small = this.islands.filter(i => i.live && i !== this.mainIsland()).map(i => i.buses[0]);
    for (const b0 of small) {
      const isl = this.islands.find(i => i.live && i.buses.includes(b0)); if (!isl) continue;
      const set = new Set(isl.buses), us = [];
      for (const st of this.stations) if (st.ty.sync && set.has(st.bi)) for (const u of st.units) if (u.state === 'on') us.push([st, u]);
      const need = Math.max(0, (isl.PloadLF || 0));
      us.sort((a, b) => b[1].pnom - a[1].pnom);
      let cap = 0, keep = 0;
      for (const [, u] of us) { if (keep && cap >= need * 1.15) break; cap += u.pnom; keep++; }
      for (const [, u] of us.slice(keep)) { u.state = 'off'; u.pm = u.pref = u.pset = 0; }
      for (let it = 0; it < 4; it++) { this.runLF(); const i3 = this.islands.find(i => i.live && i.buses.includes(b0)); if (!i3 || Math.abs(i3.lam * CFG.Sb) < 0.2) break; this.rebalance(i3.lam * CFG.Sb, i3); }
      this.runLF();
    }
    // начальные положения РПН (без записи в журнал)
    for (let it = 0; it < 12; it++) {
      let ch = false;
      for (const br of this.branches) {
        if (!br.rpn) continue;
        const r = br.rpn, V = this.buses[br.t].V;
        const d = Math.round((V - r.vset) / (r.step / 100));
        if (d !== 0) { const np = clamp(r.pos + clamp(d, -1, 1), r.min, r.max); if (np !== r.pos) { br._old = r.pos; r.pos = np; br.a = 1 + r.pos * r.step / 100; ch = true; } }
      }
      if (!ch) break;
      if (!this.solveIsland(this.mainIsland()).ok) {
        for (const br of this.branches) if (br._old != null) { br.rpn.pos = br._old; br.a = 1 + br._old * br.rpn.step / 100; }
        break;
      }
      for (const br of this.branches) br._old = null;
      this.runLF();
      const isl = this.mainIsland();
      if (isl && this.rebalance(isl.lamMW, isl)) this.runLF();
    }
    for (let k = 0; k < 4; k++) { this.commitMain(); this.runLF(); const mi = this.mainIsland(); if (!mi || Math.abs(mi.lamMW) < 3) break; this.rebalance(mi.lamMW, mi); } // после РПН нагрузка меняется (зависит от U)
    for (const isl of this.islands) isl.f = CFG.f0;
    for (const b of this.buses) b.f = CFG.f0;
  }

  commitMain() {
    // состав агрегатов исходного режима: вывод в резерв при избытке, ввод при дефиците
    for (let it = 0; it < 30; it++) {
      const isl = this.mainIsland(); if (!isl) break;
      const lam = isl.lamMW;
      if (Math.abs(lam) < 3) break;
      const units = [];
      for (const s of this.stations) if (s.ty.sync && s.type !== 'NPP' && isl.buses.includes(s.bi)) for (const u of s.units) units.push([s, u]);
      let done = false;
      if (lam < 0) {
        const on = units.filter(([s, u]) => u.state === 'on' && u.pset <= u.pnom * s.ty.pminPct + 0.5);
        if (on.length > 1 || (on.length === 1 && units.filter(([, u]) => u.state === 'on').length > 1)) {
          on.sort((a, b) => Math.abs(a[1].pnom * a[0].ty.pminPct - -lam) - Math.abs(b[1].pnom * b[0].ty.pminPct - -lam));
          const [s, u] = on[0]; u.state = 'off'; u.pm = u.pref = u.pset = 0; done = true;
        }
      } else {
        const off = units.filter(([, u]) => u.state === 'off');
        const full = units.filter(([s, u]) => u.state === 'on' && u.pset < u.pnom - 0.5).length === 0;
        if (off.length && full) { off.sort((a, b) => b[0].ty.droop - a[0].ty.droop); const [s, u] = off[0]; u.state = 'on'; u.pset = u.pref = u.pm = u.pnom * s.ty.pminPct; done = true; }
      }
      if (!done) break;
      for (let k = 0; k < 8; k++) { this.runLF(); const i2 = this.mainIsland(); if (!i2 || Math.abs(i2.lamMW) < 0.5) break; this.rebalance(i2.lamMW, i2); }
      this.runLF();
    }
  }
  rebalance(dP, isl) { // распределить небаланс острова между его регулирующими агрегатами пропорционально Pном
    const set = isl ? new Set(isl.buses) : null, inIsl = s => !set || set.has(s.bi);
    let us = [];
    for (const s of this.stations) if (s.ty.sync && s.ty.droop > 0 && inIsl(s)) for (const u of s.units) if (u.state === 'on') us.push([s, u]);
    if (!us.length) for (const s of this.stations) if (s.ty.sync && inIsl(s)) for (const u of s.units) if (u.state === 'on') us.push([s, u]);
    if (!us.length) return false;
    const sum = us.reduce((a, [, u]) => a + u.pnom, 0), sumMin = us.reduce((a, [s, u]) => a + u.pnom * s.ty.pminPct, 0);
    const light = isl && (isl.PloadLF || 0) < sumMin; // нагрузка ниже техминимума: агрегаты работают ниже Pmin (изохронный режим острова)
    for (const [s, u] of us) { u.pset = clamp(u.pset + dP * u.pnom / sum, u.pnom * (light ? 0.03 : s.ty.pminPct), u.pnom); u.pref = u.pm = u.pset; }
    return true;
  }

  /* ---------------- топология ---------------- */
  findIslands() {
    const n = this.buses.length, comp = new Int32Array(n).fill(-1);
    const adj = Array.from({ length: n }, () => []);
    for (const br of this.branches) if (br.closed) { adj[br.f].push(br.t); adj[br.t].push(br.f); }
    const comps = [];
    for (let s = 0; s < n; s++) {
      if (comp[s] >= 0) continue;
      const list = [s]; comp[s] = comps.length;
      for (let q = 0; q < list.length; q++) for (const v of adj[list[q]]) if (comp[v] < 0) { comp[v] = comps.length; list.push(v); }
      comps.push(list);
    }
    return { comp, comps };
  }
  busGenInfo(bi) {
    let hasV = false, qmax = 0, qmin = 0, vset = 1, K = 0, Pg = 0, syncOn = 0;
    for (const s of this.stations) {
      if (s.bi !== bi) continue;
      if (s.ty.sync) {
        for (const u of s.units) if (u.state === 'on' || u.state === 'stopping') {
          hasV = true; qmax += s.ty.qmax * u.pnom; qmin += s.ty.qmin * u.pnom; vset = s.vset; K += s.ty.H * u.pnom / 0.9; Pg += u.pm; syncOn++;
        }
      } else if (s.state === 'on' && s.nOn > 0) {
        Pg += s.P;
        const qc = s.ty.qmax * s.unitP * s.nOn;
        if (qc > 0.5) { hasV = true; qmax += qc; qmin -= qc; vset = s.vset; }
      }
    }
    return { hasV, qmax, qmin, vset, K, Pg, syncOn };
  }

  /* ---------------- расчёт режима острова (Ньютон–Рафсон) ---------------- */
  solveIsland(isl, ov) {
    const Sb = CFG.Sb, bl = isl.buses, n = bl.length;
    const loc = new Map(); bl.forEach((b, k) => loc.set(b, k));
    const G = zeros(n, n), Bm = zeros(n, n);
    for (const br of this.branches) {
      if (!br.closed) continue;
      const i = loc.get(br.f), j = loc.get(br.t);
      if (i == null || j == null) continue;
      const a = br.a;
      G[i][i] += br.g / (a * a); Bm[i][i] += br.b / (a * a) + br.bsh / 2;
      G[j][j] += br.g; Bm[j][j] += br.b + br.bsh / 2;
      G[i][j] -= br.g / a; Bm[i][j] -= br.b / a; G[j][i] -= br.g / a; Bm[j][i] -= br.b / a;
    }
    for (const sh of this.shunts) if (sh.on) { const k = loc.get(sh.bi); if (k != null) Bm[k][k] += sh.q / Sb; }
    // генерация, нагрузка
    const df = isl.f - CFG.f0;
    const gi = bl.map(b => this.busGenInfo(b));
    const Pg = gi.map(g => g.Pg);
    if (ov && ov.gen) for (const [si, d] of ov.gen) { const k = loc.get(this.stations[si].bi); if (k != null) Pg[k] += d; }
    let Ksum = 0; for (const g of gi) Ksum += g.K;
    const K = gi.map(g => Ksum > 0 ? g.K / Ksum : 0);
    const ldAt = Array.from({ length: n }, () => []);
    for (const l of this.loads) {
      const k = loc.get(l.bi); if (k == null) continue;
      let P0 = l.P0 * l.served; if (ov && ov.load && ov.load.has(l.i)) P0 = Math.max(0, P0 - ov.load.get(l.i));
      const Q0 = P0 * Math.tan(Math.acos(l.pf));
      const ff = Math.max(0.2, 1 + l.lt.kf * df / CFG.f0);
      ldAt[k].push({ P: P0 * ff / Sb, Q: Q0 / Sb, aP: l.lt.aP, aQ: l.lt.aQ, u0: this.buses[l.bi].kv <= 10 ? 1.05 : 1 });
    }
    for (let k = 0; k < n; k++) { const ax = this.auxLoad(bl[k]); if (ax > 0) ldAt[k].push({ P: ax / Sb, Q: ax * 0.6 / Sb, aP: 0, aQ: 0, u0: 1 }); }
    // типы узлов
    let ref = 0, bestK = -1;
    for (let k = 0; k < n; k++) if (gi[k].K > bestK) { bestK = gi[k].K; ref = k; }
    const qlim = bl.map(b => this.buses[b].qlim);
    const V = new Float64Array(n), th = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const b = this.buses[bl[k]];
      const pv = gi[k].hasV && !qlim[k];
      V[k] = !(ov && ov.flat) && b.live && b.V > 0.5 && b.V < 1.4 ? b.V : (gi[k].hasV ? gi[k].vset : 1);
      if (pv) V[k] = gi[k].vset;
      th[k] = b.live && !(ov && ov.flat) ? b.th : 0;
    }
    const th0 = th[ref]; for (let k = 0; k < n; k++) th[k] -= th0;
    let lam = ov && ov.flat ? 0 : (isl.lam || 0);
    let result = null;
    for (let outer = 0; outer < 6; outer++) {
      const isPV = new Array(n), Qfix = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        isPV[k] = gi[k].hasV && !qlim[k];
        if (gi[k].hasV && qlim[k] > 0) Qfix[k] = gi[k].qmax / Sb;
        if (gi[k].hasV && qlim[k] < 0) Qfix[k] = gi[k].qmin / Sb;
        if (isPV[k]) V[k] = gi[k].vset;
      }
      // индексы неизвестных
      const iTh = new Int32Array(n).fill(-1), iV = new Int32Array(n).fill(-1);
      let m = 0;
      for (let k = 0; k < n; k++) if (k !== ref) iTh[k] = m++;
      for (let k = 0; k < n; k++) if (!isPV[k]) iV[k] = m++;
      const iL = m++;
      const nEq = n + (m - 1 - (n - 1)); // = n + nPQ
      const Pc = new Float64Array(n), Qc = new Float64Array(n);
      let ok = false, it = 0, maxF = 0;
      for (it = 0; it < (ov && ov.flat ? 60 : 25); it++) {
        for (let i = 0; i < n; i++) {
          let p = 0, q = 0; const Gi = G[i], Bi = Bm[i];
          for (let j = 0; j < n; j++) {
            if (Gi[j] === 0 && Bi[j] === 0) continue;
            const d = th[i] - th[j], c = Math.cos(d), s = Math.sin(d);
            p += V[j] * (Gi[j] * c + Bi[j] * s); q += V[j] * (Gi[j] * s - Bi[j] * c);
          }
          Pc[i] = V[i] * p; Qc[i] = V[i] * q;
        }
        const F = new Float64Array(m);
        const dPdV = new Float64Array(n), dQdV = new Float64Array(n);
        maxF = 0;
        for (let i = 0; i < n; i++) {
          let pd = 0, qd = 0, dpd = 0, dqd = 0;
          for (const ld of ldAt[i]) {
            const vp = Math.pow(V[i] / ld.u0, ld.aP), vq = Math.pow(V[i] / ld.u0, ld.aQ);
            pd += ld.P * vp; qd += ld.Q * vq;
            dpd += ld.P * ld.aP * vp / V[i]; dqd += ld.Q * ld.aQ * vq / V[i];
          }
          dPdV[i] = dpd; dQdV[i] = dqd;
          const fp = Pg[i] / Sb + lam * K[i] - pd - Pc[i];
          F[i] = fp; if (Math.abs(fp) > maxF) maxF = Math.abs(fp);
        }
        let e = n;
        const eqQ = new Int32Array(n).fill(-1);
        for (let i = 0; i < n; i++) if (!isPV[i]) {
          let qd = 0; for (const ld of ldAt[i]) qd += ld.Q * Math.pow(V[i] / ld.u0, ld.aQ);
          const fq = Qfix[i] - qd - Qc[i];
          eqQ[i] = e; F[e++] = fq; if (Math.abs(fq) > maxF) maxF = Math.abs(fq);
        }
        if (!isFinite(maxF) || maxF > 1e4) break;
        if (maxF < 1e-7) { ok = true; break; }
        const J = zeros(m, m);
        for (let i = 0; i < n; i++) {
          const Gi = G[i], Bi = Bm[i];
          for (let j = 0; j < n; j++) {
            if (i !== j && Gi[j] === 0 && Bi[j] === 0) continue;
            let dPth, dPv, dQth, dQv;
            if (i === j) {
              dPth = -Qc[i] - Bi[i] * V[i] * V[i];
              dPv = Pc[i] / V[i] + Gi[i] * V[i];
              dQth = Pc[i] - Gi[i] * V[i] * V[i];
              dQv = Qc[i] / V[i] - Bi[i] * V[i];
            } else {
              const d = th[i] - th[j], c = Math.cos(d), s = Math.sin(d);
              dPth = V[i] * V[j] * (Gi[j] * s - Bi[j] * c);
              dPv = V[i] * (Gi[j] * c + Bi[j] * s);
              dQth = -V[i] * V[j] * (Gi[j] * c + Bi[j] * s);
              dQv = V[i] * (Gi[j] * s - Bi[j] * c);
            }
            // F = spec - calc → dF = -dcalc (+ dspec)
            if (iTh[j] >= 0) J[i][iTh[j]] -= dPth;
            if (iV[j] >= 0) J[i][iV[j]] -= dPv;
            if (eqQ[i] >= 0) {
              if (iTh[j] >= 0) J[eqQ[i]][iTh[j]] -= dQth;
              if (iV[j] >= 0) J[eqQ[i]][iV[j]] -= dQv;
            }
          }
          if (iV[i] >= 0) { J[i][iV[i]] -= dPdV[i]; if (eqQ[i] >= 0) J[eqQ[i]][iV[i]] -= dQdV[i]; }
          J[i][iL] += K[i];
        }
        const rhs = Array.from(F, v => -v);
        const dx = solveLin(J, rhs);
        if (!dx) break;
        // ограничение шага
        let sc = 1;
        for (let k = 0; k < n; k++) {
          if (iTh[k] >= 0 && Math.abs(dx[iTh[k]]) > 0.5) sc = Math.min(sc, 0.5 / Math.abs(dx[iTh[k]]));
          if (iV[k] >= 0 && Math.abs(dx[iV[k]]) > 0.2) sc = Math.min(sc, 0.2 / Math.abs(dx[iV[k]]));
        }
        for (let k = 0; k < n; k++) {
          if (iTh[k] >= 0) th[k] += sc * dx[iTh[k]];
          if (iV[k] >= 0) V[k] = Math.max(0.05, V[k] + sc * dx[iV[k]]);
        }
        lam += sc * dx[iL];
      }
      // диагностика угла
      let maxAng = 0, angBr = [];
      for (const br of this.branches) {
        if (!br.closed) continue;
        const i = loc.get(br.f), j = loc.get(br.t); if (i == null || j == null) continue;
        // угол имеет смысл только между шинами с напряжением: при лавине напряжения (U → 0) угол случайный — это не асинхронный ход
        if (V[i] < 0.5 || V[j] < 0.5) continue;
        const d = Math.abs(th[i] - th[j]) * 180 / Math.PI;
        if (d > maxAng) maxAng = d;
        angBr.push([br, d]);
      }
      if (!ok) {
        if (!this._qRetry && qlim.some(q => q !== 0)) {
          // повтор с генераторами в режиме PV
          this._qRetry = true;
          for (const bb of bl) this.buses[bb].qlim = 0;
          const r2 = this.solveIsland(isl, ov);
          this._qRetry = false;
          return r2;
        }
        result = { ok: false, maxAng, angBr, V, th, loc, minV: Math.min(...V) }; break;
      }
      // проверка пределов по Q
      let changed = false;
      for (let k = 0; k < n; k++) {
        if (!gi[k].hasV) continue;
        let qd = 0; for (const ld of ldAt[k]) qd += ld.Q * Math.pow(V[k] / ld.u0, ld.aQ);
        const Qg = (Qc[k] + qd) * Sb;
        if (isPV[k]) {
          if (Qg > gi[k].qmax + 0.01) { qlim[k] = 1; changed = true; }
          else if (Qg < gi[k].qmin - 0.01) { qlim[k] = -1; changed = true; }
        } else if (qlim[k] > 0 && V[k] > gi[k].vset + 0.002) { qlim[k] = 0; changed = true; }
        else if (qlim[k] < 0 && V[k] < gi[k].vset - 0.002) { qlim[k] = 0; changed = true; }
      }
      result = { ok: true, lam, V, th, loc, G, Bm, Pc, Qc, ldAt, gi, K, Pg, qlim, maxAng, angBr, it, n };
      if (!changed) break;
    }
    return result;
  }

  /* ---------------- расчёт режима всей сети ---------------- */
  runLF(depth) {
    depth = depth || 0;
    this.rerun = false;
    const { comps } = this.findIslands();
    const old = this.islands || [];
    const islands = [];
    for (const bl of comps) {
      let HS = 0, syncOn = 0;
      for (const b of bl) { const g = this.busGenInfo(b); HS += g.K; syncOn += g.syncOn; }
      // частота острова — средневзвешенная по прежним значениям
      let fw = 0, w = 0;
      for (const b of bl) { const bb = this.buses[b]; if (bb.live) { const g = this.busGenInfo(b); const ww = g.K + 1e-3; fw += bb.f * ww; w += ww; } }
      const f = w > 0 ? fw / w : CFG.f0;
      let lam0 = 0;
      for (const o of old) if (o.buses.length === bl.length && o.buses.includes(bl[0])) { lam0 = o.lam || 0; break; }
      islands.push({ buses: bl, HS, syncOn, f, lam: lam0, live: syncOn > 0, rocof: 0 });
    }
    this.islands = islands;
    for (const [k, isl] of islands.entries()) {
      for (const b of isl.buses) this.buses[b].isl = k;
      if (!isl.live) { this.deEnergize(isl); continue; }
      let res = this.solveIsland(isl);
      const key = isl.buses[0];
      if (!res.ok) {
        // переходный период: до 1 с сохраняем последний режим, частота и АЧР работают по оценке небаланса
        const prev = old.find(o => o.live && o.PgLF != null && o.buses.length === isl.buses.length && o.buses.includes(key));
        if (this.divT[key] == null) this.divT[key] = this.t;
        if (prev && this.t - this.divT[key] < 1.0) {
          for (const k of ['lam', 'lamMW', 'PgLF', 'PloadLF', 'D', 'fLF', 'maxAng']) isl[k] = prev[k];
          isl.diverged = true;
          continue;
        }
        delete this.divT[key];
        res = this.handleDivergence(isl, res);
      }
      if (!res || !res.ok) continue;
      delete this.divT[key];
      this.commit(isl, res);
    }
    this.dirty = false;
    if (this.rerun && depth < 3) this.runLF(depth + 1);
  }

  deEnergize(isl) {
    for (const b of isl.buses) {
      const bb = this.buses[b];
      if (bb.live && isl.buses.length > 0) { /* шина погасла */ }
      bb.live = false; bb.V = 0; bb.th = 0; bb.f = 0; bb.qlim = 0;
    }
    for (const s of this.stations) {
      if (!isl.buses.includes(s.bi)) continue;
      if (!s.ty.sync && s.state === 'on') this.tripVRE(s, 'потеря напряжения сети', s.P < 1);
      if (s.ty.sync) for (const u of s.units) if (u.state === 'on' || u.state === 'stopping') this.tripUnit(s, u, 'остров без синхронной генерации');
      s.Pe = 0; s.Q = 0;
    }
    for (const sh of this.shunts) if (sh.on && sh.q > 0 && isl.buses.includes(sh.bi)) { sh.on = false; this.addLog('РЗ', 'warn', sh.name + ': отключена защитой минимального напряжения.'); }
    for (const br of this.branches) if (isl.buses.includes(br.f)) { br.P = [0, 0]; br.Q = [0, 0]; br.I = [0, 0]; br.load = 0; }
    for (const l of this.loads) if (isl.buses.includes(l.bi)) { l.P = 0; l.Q = 0; }
    isl.f = 0;
  }

  handleDivergence(isl, res) {
    // сначала повтор расчёта с «плоского» старта: после резкого сброса нагрузки старое решение — плохое начальное приближение
    if (!this._flatTry) { this._flatTry = true; const r = this.solveIsland(isl, { flat: true }); this._flatTry = false; if (r.ok) return r; }
    // перевозбуждение трансформаторов: РПН в крайнем положении «добавляет» напряжение к уже высокому — защита (24) отключает трансформатор
    if (!this._flatTry) {
      const set = new Set(isl.buses);
      // кандидаты: трансформаторы, у которых РПН сильно повышает напряжение (a < 0.95); пробуем по одному, с самого «повышающего»
      const cand = this.branches.filter(br => br.kind === 'trafo' && br.closed && set.has(br.f) && br.a < 0.95).sort((x, y) => x.a - y.a).slice(0, 6);
      const seen = new Set();
      for (const br of cand) {
        if (seen.has(br.f + '>' + br.t)) continue; seen.add(br.f + '>' + br.t);
        const twins = this.branches.filter(x => x.kind === 'trafo' && x.closed && x.f === br.f && x.t === br.t), a = br.a, aT = twins.map(x => x.a);
        twins.forEach(x => x.a = 1);
        this._flatTry = true; const r = this.solveIsland(isl, { flat: true }); this._flatTry = false;
        twins.forEach((x, i) => x.a = aT[i]);
        if (!r.ok) continue;
        const k = r.loc.get(br.f), vlv = k != null ? r.V[k] / a : 0;
        if (vlv < 1.25) continue;
        this.addLog('РЗ', 'alarm', 'Повышение напряжения: ' + this.buses[br.f].name + ' U=' + Math.round(r.V[k] * 100) + ' %, РПН в положении «повышение» дал бы на стороне НН ≈' + Math.round(vlv * 100) + ' %. Защита от перевозбуждения (24) отключила ' + twins.map(x => x.name).join(', ') + '. Снизьте напряжение (уставки U станций, реакторы, отключение слабо загруженных длинных линий), верните РПН и включите трансформатор.');
        for (const x of twins) this.openBranch(x, 'защита от перевозбуждения (24)', true);
        this.rerun = true;
        return null;
      }
    }
    const key = isl.buses[0];
    this.lfFailCount[key] = (this.lfFailCount[key] || 0) + 1;
    if (res.maxAng > CFG.pa.alar.sepDeg && this.flags.alar) {
      // асинхронный режим в сечении → АЛАР
      const cut = res.angBr.filter(([br, d]) => d > CFG.pa.alar.sepDeg * 0.8 && br.kv >= 110).sort((a, b) => b[1] - a[1]);
      const toOpen = cut.length ? cut.slice(0, Math.max(1, cut.filter(c => c[1] > cut[0][1] * 0.7).length)).map(c => c[0]) : [];
      if (toOpen.length) {
        this.addLog('ПА', 'alarm', 'Асинхронный режим: угол в сечении ' + res.maxAng.toFixed(0) + '°. АЛАР — деление сети: ' + toOpen.map(b => b.name).join(', ') + '.');
        for (const br of toOpen) this.openBranch(br, 'АЛАР', true);
        this.rerun = true;
        return null;
      }
    }
    // самовозбуждение: зарядная мощность линий больше, чем могут потребить генераторы и реакторы острова
    { const set = new Set(isl.buses); let Qc = 0, Qa = 0;
      for (const br of this.branches) if (br.kind === 'line' && br.closed && set.has(br.f) && set.has(br.t)) Qc += (br.bsh || 0) * CFG.Sb;
      for (const sh of this.shunts) if (sh.on && set.has(sh.bi)) { if (sh.q > 0) Qc += sh.q; else Qa -= sh.q; }
      for (const b of isl.buses) Qa += Math.abs(this.busGenInfo(b).qmin);
      if (Qc > 20 && Qc > Qa) {
        this.addLog('Режим', 'alarm', 'Недопустимое повышение напряжения (самовозбуждение генераторов): зарядная мощность линий ' + Qc.toFixed(0) + ' Мвар, а генераторы и реакторы острова могут потребить только ' + Qa.toFixed(0) + ' Мвар. Не ставьте под напряжение длинные линии 500–220 кВ от маломощной станции: сначала включите реакторы или наберите больше генераторов.');
        for (const s of this.stations) if (isl.buses.includes(s.bi)) {
          if (s.ty.sync) { for (const u of s.units) if (u.state === 'on') this.tripUnit(s, u, 'защита от повышения напряжения (59)'); }
          else if (s.state === 'on') this.tripVRE(s, 'повышение напряжения');
        }
        isl.live = false; this.deEnergize(isl); return null;
      } }
    // лавина напряжения
    const lowB = []; for (let k = 0; k < isl.buses.length; k++) lowB.push([isl.buses[k], res.V[k]]);
    lowB.sort((a, b) => a[1] - b[1]);
    const names = lowB.slice(0, 3).map(x => this.buses[x[0]].name).join(', ');
    this.addLog('Режим', 'alarm', 'Нарушение устойчивости по напряжению (лавина напряжения) в районе: ' + names + '.');
    if (this.flags.aosn) {
      for (let k = 0; k < 4; k++) {
        const near = new Set(lowB.slice(0, 6).map(x => x[0]));
        let shed = 0;
        for (const l of this.loads) {
          if (!this.isLoadNear(l, near)) continue;
          shed += this.shedLoad(l, CFG.pa.aosn.step * 1.5, 'АОСН');
        }
        if (shed > 0) this.addLog('ПА', 'alarm', 'АОСН (ускоренная ступень): отключено ' + shed.toFixed(0) + ' МВт.');
        const r = this.solveIsland(isl);
        if (r.ok) return r;
      }
    }
    // погашение
    this.addLog('Режим', 'alarm', 'Потеря устойчивости. Синхронные генераторы острова отключены защитами.');
    for (const s of this.stations) if (isl.buses.includes(s.bi)) {
      if (s.ty.sync) { for (const u of s.units) if (u.state === 'on') this.tripUnit(s, u, 'потеря устойчивости (78)'); }
      else if (s.state === 'on') this.tripVRE(s, 'потеря устойчивости');
    }
    isl.live = false; this.deEnergize(isl);
    return null;
  }
  isLoadNear(l, set) {
    if (set.has(l.bi)) return true;
    for (const br of this.branches) if (br.kind === 'trafo' && br.t === l.bi && set.has(br.f)) return true;
    return false;
  }

  commit(isl, r) {
    const Sb = CFG.Sb, n = r.n;
    isl.lam = r.lam; isl.lamMW = r.lam * Sb; isl.maxAng = r.maxAng;
    isl.PgLF = 0; isl.PloadLF = 0; isl.D = 0; isl.fLF = isl.f;
    for (let k = 0; k < n; k++) {
      const b = this.buses[isl.buses[k]];
      if (!b.live) b.f = isl.f;
      b.V = r.V[k]; b.th = r.th[k]; b.live = true; b.qlim = r.qlim[k];
      isl.PgLF += r.Pg[k];
    }
    this.lfFailCount[isl.buses[0]] = 0;
    // нагрузки
    const df = isl.f - CFG.f0;
    for (const l of this.loads) {
      const k = r.loc.get(l.bi); if (k == null) continue;
      const V = r.V[k] / (this.buses[l.bi].kv <= 10 ? 1.05 : 1), P0 = l.P0 * l.served, Q0 = P0 * Math.tan(Math.acos(l.pf));
      l.vfac = Math.pow(V, l.lt.aP);
      l.P = P0 * l.vfac * Math.max(0.2, 1 + l.lt.kf * df / CFG.f0);
      l.Q = Q0 * Math.pow(V, l.lt.aQ);
      isl.PloadLF += l.P; isl.D += P0 * Math.pow(V, l.lt.aP) * l.lt.kf / CFG.f0;
    }
    for (const b of isl.buses) isl.PloadLF += this.auxLoad(b);
    // ветви
    for (const br of this.branches) {
      const i = r.loc.get(br.f), j = r.loc.get(br.t);
      if (i == null) continue;
      if (!br.closed) { br.P = [0, 0]; br.Q = [0, 0]; br.I = [0, 0]; br.load = 0; continue; }
      const Vi = r.V[i], Vj = r.V[j], a = br.a, d = r.th[i] - r.th[j];
      const c = Math.cos(d), s = Math.sin(d);
      // ток с учётом шунтов: S_ij = Vi^2 (g + j(b + bsh/2))/a^2 ... стандартные формулы
      const g = br.g, b = br.b, bs = br.bsh / 2;
      const Pij = Vi * Vi * g / (a * a) - Vi * Vj / a * (g * c + b * s);
      const Qij = -Vi * Vi * (b + bs) / (a * a) - Vi * Vj / a * (g * s - b * c);
      const Pji = Vj * Vj * g - Vi * Vj / a * (g * c - b * s);
      const Qji = -Vj * Vj * (b + bs) - Vi * Vj / a * (-g * s - b * c);
      br.P = [Pij * Sb, Pji * Sb]; br.Q = [Qij * Sb, Qji * Sb];
      const Si = Math.hypot(Pij, Qij) * Sb, Sj = Math.hypot(Pji, Qji) * Sb;
      br.S = [Si, Sj];
      if (br.kind === 'line') {
        const Ib = 1000 / (Math.sqrt(3) * br.kv); // А на МВА при Uном
        br.I = [Si / Math.max(Vi, 0.05) * Ib, Sj / Math.max(Vj, 0.05) * Ib];
        br.load = Math.max(br.I[0], br.I[1]) / br.Idop;
      } else {
        br.I = [Si / Math.max(Vi, 0.05), Sj / Math.max(Vj, 0.05)];
        br.load = Math.max(Si, Sj) / br.snom;
      }
      br.dAng = Math.abs(d) * 180 / Math.PI;
      if (br.kind === 'line' && this.t > 3) br.peakS = Math.max(br.peakS || 0, Si, Sj);
    }
    // станции: Pe и Q
    for (const s of this.stations) {
      const k = r.loc.get(s.bi); if (k == null) continue;
      const gi = r.gi[k];
      let qd = 0; for (const ld of r.ldAt[k]) qd += ld.Q * Math.pow(r.V[k] / ld.u0, ld.aQ);
      const QgBus = (r.Qc[k] + qd) * Sb;
      if (s.ty.sync) {
        let pe = 0, qcap = 0;
        for (const u of s.units) if (u.state === 'on' || u.state === 'stopping') {
          const Ku = isl.HS > 0 ? s.ty.H * u.pnom / 0.9 / isl.HS : 0;
          u.Pe = u.pm + r.lam * Sb * Ku; pe += u.Pe; qcap += s.ty.qmax * u.pnom;
        } else u.Pe = 0;
        s.Pe = pe; s.Q = gi.qmax > 0 ? QgBus * qcap / gi.qmax : 0;
      } else {
        s.Pe = s.state === 'on' ? s.P : 0;
        const qc = s.state === 'on' ? s.ty.qmax * s.unitP * s.nOn : 0;
        s.Q = gi.qmax > 0 ? QgBus * qc / gi.qmax : 0;
      }
    }
  }

  /* ---------------- коммутации ---------------- */
  fx(kind, data) { if (this.onFx) try { this.onFx(kind, data); } catch (e) { } } // звуковые события для интерфейса
  openBranch(br, cause, isProt) {
    if (!br.closed) return;
    br.sw[0].b = br.sw[1].b = false; this.swRecalc(br); this.dirty = true;
    if (cause !== 'silent') this.fx(isProt ? 'trip' : 'brOpen', br);
    const sev = isProt ? 'alarm' : 'info';
    const type = cause === 'Диспетчер' ? 'Диспетчер' : (['АЛАР', 'АОПО', 'АОПН', 'ЧДА', 'ЛАПНУ'].includes(cause) ? 'ПА' : 'РЗ');
    if (cause !== 'silent') this.addLog(type, sev, br.name + ': отключён' + (cause && cause !== 'Диспетчер' ? ' (' + cause + ')' : ' диспетчером') + '.');
    // ЛАПНУ сечения АЭС — фиксация отключения линии (ФОЛ)
    if (isProt && this.flags.lapnu && br.kind === 'line') this.lapnuFOL(br);
  }
  closeBranch(br, cause) {
    if (br.closed) return true;
    if (br.repair) { this.addLog('Диспетчер', 'warn', br.name + ': ' + (br.repair.why || 'линия в ремонте') + ', включение запрещено. Осталось ' + fmtDur(br.repair.until - this.t) + '.'); return false; }
    for (const e of [0, 1]) { const sbx = this.subOfBus.get(e ? br.t : br.f); if (sbx && !sbx.opTok) { this.addLog('Диспетчер', 'warn', br.name + ': включение невозможно — нет оперативного тока на ' + sbx.name + ' (АКБ разряжена).'); return false; } }
    const bf = this.buses[br.f], bt = this.buses[br.t];
    const [a, b] = br.sw;
    if (!(a.sb && a.sl && b.sb && b.sl)) { this.addLog(cause === 'Диспетчер' ? 'Диспетчер' : 'РЗ', 'warn', br.name + ': включение невозможно — отключены разъединители. Включите разъединители на схеме подстанции.'); return false; }
    if (a.gn || b.gn) { this.addLog('Диспетчер', 'warn', br.name + ': включение запрещено блокировкой — включены заземляющие ножи.'); return false; }
    if (bf.faulted || bt.faulted) { this.addLog('РЗ', 'alarm', br.name + ': включение на повреждённые шины. Отключение ДЗШ.'); return false; }
    if (br.fault && br.fault.persistent) {
      this.addLog('РЗ', 'alarm', br.name + ': включение на КЗ. Отключение защитой без выдержки времени.');
      return false;
    }
    if (bf.live && bt.live && bf.isl !== bt.isl) {
      const df = Math.abs(bf.f - bt.f), dv = Math.abs(bf.V - bt.V);
      if (df > 0.2 || dv > 0.1) {
        if (this.flags.arcm && cause === 'Диспетчер' && dv <= 0.1) { // АРЧМ-помощник: подогнать частоту меньшего острова и включить самой
          const iF = this.islands.find(i => i.live && i.buses.includes(br.f)), iT = this.islands.find(i => i.live && i.buses.includes(br.t));
          const small = (iF.HS || 0) <= (iT.HS || 0) ? br.f : br.t, big = small === br.f ? iT : iF;
          this.autoSync = { br, smallBus: small, fTgt: big.f, until: this.t + 180 };
          this.addLog('Режим', 'info', br.name + ': Δf=' + df.toFixed(2) + ' Гц — АРЧМ ведёт автосинхронизацию: подгоняет частоту острова «' + this.buses[small].name + '» к частоте сети и включит линию сама.');
          return false;
        }
        this.addLog('РЗ', 'warn', br.name + ': включение запрещено синхронизатором (25). Δf=' + df.toFixed(2) + ' Гц, ΔU=' + (dv * 100).toFixed(0) + ' %.' + (dv > 0.1 ? ' Выровняйте напряжения уставками U станций или РПН.' : ' Выровняйте частоты уставками станций или включите АРЧМ — она синхронизирует острова сама.'));
        return false;
      }
      this.addLog('Режим', 'info', 'Синхронизация островов по ' + br.name + ' (Δf=' + df.toFixed(2) + ' Гц).');
    }
    a.b = b.b = true; this.swRecalc(br); this.dirty = true;
    if (cause !== 'silent') this.fx('brClose', br);
    if (cause !== 'silent') this.addLog(cause === 'Диспетчер' ? 'Диспетчер' : 'РЗ', 'info', br.name + ': включён' + (cause === 'Диспетчер' ? ' диспетчером' : ' (' + cause + ')') + '.');
    if (br.kind === 'line') br.temp = Math.min(br.temp, CFG.thermal.Tamb + 20);
    return true;
  }

  /* ---------------- агрегаты ---------------- */
  tripUnit(s, u, cause, noDAR) {
    if (u.state === 'off' || u.state === 'trip') return;
    const wasP = u.pm;
    u.state = 'trip'; u.pm = 0; u.pref = 0; u.pset = 0; u.psec = 0; u.Pe = 0; u.tm = {};
    this.fx('unitTrip', s);
    if (s.type === 'NPP') u.blockedUntil = this.t + s.ty.tStart;
    this.dirty = true;
    this.addLog('РЗ', 'alarm', s.name + ' ' + u.name + ': аварийное отключение (' + cause + '), сброс ' + wasP.toFixed(0) + ' МВт.');
    if (!noDAR && this.flags.dar && this.paMap.darTrigger === s.id && wasP > 100) this.applyDAR(s, u, wasP);
  }
  tripVRE(s, cause, silent) {
    if (s.state !== 'on') return;
    const p = s.P;
    s.state = 'trip'; s.P = 0; this.dirty = true;
    this.fx('trip', s);
    if (!silent) this.addLog('РЗ', 'alarm', s.name + ': отключение всех ' + s.ty.unitName + ' (' + cause + '), сброс ' + p.toFixed(0) + ' МВт.');
  }
  startUnit(s, u) {
    if (u.state !== 'off' && u.state !== 'trip') return;
    if (this.t < u.blockedUntil) {
      this.addLog('Диспетчер', 'warn', s.name + ' ' + u.name + ': пуск запрещён до ' + fmtTime(this.clock0 + u.blockedUntil).slice(0, 5) + ' (расхолаживание/вывод на МКУ).');
      return;
    }
    const bus = this.buses[s.bi];
    if (!bus.live && !s.ty.blackStart) {
      if (!s.bsu) { this.addLog('Диспетчер', 'warn', s.name + ' ' + u.name + ': пуск невозможен — нет напряжения на собственных нуждах, у станции нет ДГ пуска с нуля.'); return; }
      if (s.bsu.state !== 'on') { this.addLog('Диспетчер', 'warn', s.name + ' ' + u.name + ': пуск невозможен — нет напряжения на собственных нуждах. Сначала пустите ДГ пуска с нуля станции.'); return; }
      let need = (s.ty.snBase || 0) + (s.ty.aux || 0) * u.pnom;
      for (const x of s.units) if (x.state === 'starting') need += (s.ty.aux || 0) * x.pnom;
      if (need > this.bsuCap(s) + 1e-6) { this.addLog('Диспетчер', 'warn', s.name + ' ' + u.name + ': мощности ДГ не хватает: нужно ' + need.toFixed(1) + ' МВт на собственные нужды пуска, ДГ ' + this.bsuCap(s).toFixed(1) + ' МВт. Пускайте агрегаты по одному.'); return; }
    }
    u.state = 'starting'; u.tLeft = s.ty.tStart; u.pset = Math.max(u.pnom * s.ty.pminPct, u.pset || 0);
    this.dirty = true; this.fx('unitStart', s);
    const tt = fmtDur(s.ty.tStart);
    this.addLog('Диспетчер', 'info', s.name + ' ' + u.name + ': команда «Пуск»' + (!bus.live ? ' с нуля (без внешнего напряжения)' : '') + '. Готовность через ' + tt + (s.ty.aux ? '. Собственные нужды на время пуска ' + (s.ty.aux * u.pnom).toFixed(1) + ' МВт' : '') + '.');
  }
  stopUnit(s, u) {
    if (u.state === 'starting') { u.state = 'off'; this.addLog('Диспетчер', 'info', s.name + ' ' + u.name + ': пуск отменён.'); return; }
    if (u.state !== 'on') return;
    u.state = 'stopping'; u.pset = 0; this.fx('unitStop', s);
    this.addLog('Диспетчер', 'info', s.name + ' ' + u.name + ': команда «Останов». Разгрузка.');
  }
  /* ---- АРЧМ-помощник: пуск/останов резерва и ограничение ВИЭ, когда диапазон регулирования исчерпан ---- */
  arcmHelp(isl, edge, set) {
    const key = isl.buses[0]; this._helpT = this._helpT || {};
    if (this.t - (this._helpT[key] || -1e9) < 15) return;
    this._helpT[key] = this.t;
    const inI = st => set.has(st.bi);
    if (edge === 'up') {
      const v = this.stations.find(st => inI(st) && !st.ty.sync && st.state === 'on' && st.arcmCut);
      if (v) { v.curtail = v.pnom; v.arcmCut = false; this.addLog('Режим', 'info', 'АРЧМ: ' + v.name + ': ограничение мощности снято — нужна мощность (f=' + isl.f.toFixed(2) + ' Гц).'); return; }
      for (const st of this.stations) if (inI(st) && st.ty.sync && st.units.some(u => u.state === 'starting')) return; // уже идёт пуск
      const c = [];
      for (const st of this.stations) if (inI(st) && st.ty.sync) for (const u of st.units) if ((u.state === 'off' || u.state === 'trip') && this.t >= u.blockedUntil) c.push([st, u]);
      c.sort((a, b) => a[0].ty.tStart - b[0].ty.tStart || b[1].pnom - a[1].pnom);
      if (c.length) { const [st, u] = c[0]; this.addLog('Режим', 'info', 'АРЧМ: дефицит мощности (f=' + isl.f.toFixed(2) + ' Гц), регулировочный диапазон исчерпан — АРЧМ пускает резервный агрегат ' + st.name + ' ' + u.name + '.'); this.startUnit(st, u); return; }
      if (this.t - (this._arcmWarnT || -1e9) > 300) { this._arcmWarnT = this.t; this.addLog('Режим', 'warn', 'АРЧМ: резерв исчерпан (f=' + isl.f.toFixed(2) + ' Гц): все агрегаты острова в работе на максимуме. Снизьте потребление или подключите генерацию.'); }
    } else {
      const v = this.stations.filter(st => inI(st) && !st.ty.sync && st.state === 'on' && st.P > 1).sort((a, b) => b.P - a.P)[0];
      if (v) { v.curtail = Math.max(0, v.P - 0.25 * v.pnom); v.arcmCut = true; this.addLog('Режим', 'info', 'АРЧМ: избыток мощности (f=' + isl.f.toFixed(2) + ' Гц) — ' + v.name + ' ограничена до ' + v.curtail.toFixed(0) + ' МВт.'); return; }
      const on = []; let cap = 0;
      for (const st of this.stations) if (inI(st) && st.ty.sync) for (const u of st.units) if (u.state === 'on') { on.push([st, u]); cap += u.pnom; }
      const load = isl.PloadLF || 0;
      const cand = on.filter(([st, u]) => cap - u.pnom >= load * 1.15 && st.type !== 'NPP').sort((a, b) => a[1].pnom - b[1].pnom);
      if (on.length > 1 && cand.length) { const [st, u] = cand[0]; this.addLog('Режим', 'info', 'АРЧМ: избыток мощности (f=' + isl.f.toFixed(2) + ' Гц), все агрегаты на техминимуме — АРЧМ останавливает ' + st.name + ' ' + u.name + '.'); this.stopUnit(st, u); return; }
      if (this.t - (this._arcmWarnT || -1e9) > 300) { this._arcmWarnT = this.t; this.addLog('Режим', 'warn', 'АРЧМ: избыток мощности (f=' + isl.f.toFixed(2) + ' Гц), разгружать больше нечего. Подключите нагрузку.'); }
    }
  }
  checkAutoSync() {
    const A = this.autoSync; if (!A) return;
    const br = A.br, bf = this.buses[br.f], bt = this.buses[br.t];
    if (br.closed || !bf.live || !bt.live || bf.isl === bt.isl || !this.flags.arcm) { this.autoSync = null; return; }
    if (this.t > A.until) { this.autoSync = null; this.addLog('Режим', 'warn', 'АРЧМ: ' + br.name + ': автосинхронизация не удалась за 3 мин (Δf=' + Math.abs(bf.f - bt.f).toFixed(2) + ' Гц). Не хватает регулировочного диапазона в малом острове.'); return; }
    const big = this.islands.find(i => i.live && !i.buses.includes(A.smallBus) && (i.buses.includes(br.f) || i.buses.includes(br.t)));
    if (big) A.fTgt = big.f;
    if (Math.abs(bf.f - bt.f) < 0.1 && Math.abs(bf.V - bt.V) <= 0.1) { this.autoSync = null; this.closeBranch(br, 'автосинхронизация АРЧМ'); }
  }
  /* ---- уставка диспетчера имеет приоритет: АРЧМ компенсирует её другими станциями ---- */
  afterDispatch(s, dP) {
    if (Math.abs(dP) < 0.5 || !this.buses[s.bi].live) return;
    const isl = this.islands.find(i => i.live && i.buses.includes(s.bi)); if (!isl) return;
    const set = new Set(isl.buses), up = dP > 0;
    if (!this.flags.arcm) {
      const others = this.stations.some(st => st !== s && set.has(st.bi) && st.ty.sync && st.units.some(u => u.state === 'on'));
      this.addLog('Режим', 'warn', s.name + ': уставка ' + (up ? '+' : '') + dP.toFixed(0) + ' МВт. АРЧМ отключена — ' + (up ? 'избыток поднимет частоту, ' : 'дефицит снизит частоту, ') + (others ? 'первичное регулирование (статизм) всех станций, в том числе этой, частично вернёт мощность назад.' : 'других регулирующих станций в острове нет — мощность станции определяет нагрузка.') + ' Снизьте/поднимите уставки других станций или включите АРЧМ.');
      return;
    }
    const oth = [];
    for (const st of this.stations) if (st !== s && set.has(st.bi) && st.ty.sync && st.arcm) for (const u of st.units) if (u.state === 'on') {
      const mn = u.pnom * (isl.light ? 0.03 : st.ty.pminPct), room = up ? Math.max(0, u.pset - mn) : Math.max(0, u.pnom - u.pset);
      if (room > 0.05) oth.push([st, u, room]);
    }
    const tot = oth.reduce((a, x) => a + x[2], 0), take = Math.min(Math.abs(dP), tot), byS = new Map();
    for (const [st, u, room] of oth) { const d = take * room / tot; u.pset += up ? -d : d; byS.set(st, (byS.get(st) || 0) + d); }
        let rest = Math.abs(dP) - take;
    // остаток: при подъёме — ограничить ВИЭ острова, при снижении — снять ограничение, наложенное АРЧМ
    for (const v of this.stations) {
      if (rest < 0.5) break;
      if (!set.has(v.bi) || v.ty.sync || v.state !== 'on') continue;
      if (up && v.P > 0.5) { const d = Math.min(rest, v.P); v.curtail = Math.max(0, Math.min(v.curtail, v.P) - d); v.arcmCut = true; rest -= d; byS.set(v, (byS.get(v) || 0) + d); }
      else if (!up && v.arcmCut) { const room = Math.max(0, v.avail * v.pnom - v.curtail), d = Math.min(rest, room); v.curtail += d; if (v.curtail >= v.pnom - 0.5) { v.curtail = v.pnom; v.arcmCut = false; } rest -= d; byS.set(v, (byS.get(v) || 0) + d); }
    }
    const done = Math.abs(dP) - rest;
    const list2 = [...byS].filter(([, d]) => d >= 0.5).map(([st, d]) => st.name + ' ' + (up ? '−' : '+') + d.toFixed(0)).join(', ');
    let msg = s.name + ': уставка ' + (up ? '+' : '') + dP.toFixed(0) + ' МВт принята. ';
    msg += done >= 0.5 ? 'Компенсация: ' + list2 + ' МВт — баланс и частота сохраняются.' : '';
    if (rest >= 0.5) msg += ' ' + rest.toFixed(0) + ' МВт компенсировать нечем: ' + (up ? 'другие станции АРЧМ на техминимуме, ВИЭ уже ограничены' : 'другие станции АРЧМ на максимуме') + ' — АРЧМ по частоте вернёт эту часть уставки. ' + (up ? 'Увеличьте потребление или остановите агрегаты других станций.' : 'Пустите резерв на других станциях.');
    this.addLog('Режим', rest >= 0.5 ? 'warn' : 'info', 'АРЧМ: ' + msg);
  }
  setPset(s, u, p) { // уставка агрегата в пределах его регулировочного диапазона
    const pmin = u.pnom * s.ty.pminPct;
    const v = clamp(p, pmin, u.pnom), lim = p > u.pnom + 1e-6 ? 'max' : p < pmin - 1e-6 ? 'min' : null;
    if (Math.abs(v - u.pset) >= 0.05) {
      const dP = v - u.pset;
      u.pset = v;
      this.addLog('Диспетчер', lim ? 'warn' : 'info', s.name + ' ' + u.name + ': уставка P = ' + v.toFixed(0) + ' МВт.' + (lim === 'min' ? ' Задано ' + p.toFixed(0) + ' МВт — ограничено техминимумом ' + pmin.toFixed(0) + ' МВт.' : lim === 'max' ? ' Задано ' + p.toFixed(0) + ' МВт — ограничено мощностью агрегата ' + u.pnom.toFixed(0) + ' МВт.' : ''));
      this.afterDispatch(s, dP);
    }
    return { v, lim, pmin, pmax: u.pnom };
  }
  stationRange(s) { // диапазон по агрегатам в работе и установленная мощность
    let lo = 0, hi = 0, inst = 0;
    for (const u of s.units) { inst += u.pnom; if (u.state === 'on') { lo += u.pnom * s.ty.pminPct; hi += u.pnom; } }
    return { lo, hi, inst };
  }
  setStationP(s, p) { // мощность станции: распределение по агрегатам в работе пропорционально регулировочному диапазону
    const on = s.units.filter(u => u.state === 'on'), r = this.stationRange(s);
    if (!on.length) { this.addLog('Диспетчер', 'warn', s.name + ': нет агрегатов в работе — задать мощность нельзя. Пустите агрегаты.'); return { v: 0, lim: 'none', ...r }; }
    const v = clamp(p, r.lo, r.hi), lim = p > r.hi + 1e-6 ? 'max' : p < r.lo - 1e-6 ? 'min' : null, k = r.hi > r.lo ? (v - r.lo) / (r.hi - r.lo) : 1;
    const was = on.reduce((a, u) => a + u.pset, 0);
    for (const u of on) { const mn = u.pnom * s.ty.pminPct; u.pset = mn + k * (u.pnom - mn); }
    this.addLog('Диспетчер', lim ? 'warn' : 'info', s.name + ': мощность станции ' + v.toFixed(0) + ' МВт (' + on.length + ' агр.).' + (lim === 'max' ? ' Задано ' + p.toFixed(0) + ' МВт — предел станции ' + r.hi.toFixed(0) + ' МВт по агрегатам в работе (установленная ' + r.inst.toFixed(0) + ' МВт).' : lim === 'min' ? ' Задано ' + p.toFixed(0) + ' МВт — ниже суммы техминимумов ' + r.lo.toFixed(0) + ' МВт.' : ''));
    this.afterDispatch(s, on.reduce((a, u) => a + u.pset, 0) - was);
    return { v, lim, ...r };
  }
  setVset(s, v) { s.vset = clamp(v, 0.95, 1.10); this.dirty = true; this.addLog('Диспетчер', 'info', s.name + ': уставка U = ' + (s.vset * this.buses[s.bi].kv).toFixed(1) + ' кВ.'); }
  vreConnect(s) {
    if (s.state === 'on') return;
    if (!this.buses[s.bi].live) { this.addLog('Диспетчер', 'warn', s.name + ': включение невозможно — нет напряжения сети.'); return; }
    s.state = 'on'; s.P = 0; s.ramp = 0; s.nOn = s.n; this.dirty = true; this.fx('vreOn', s);
    this.addLog('Диспетчер', 'info', s.name + ': включение, набор мощности ' + CFG.vre.reconnectRampPctMin + ' %/мин.');
  }
  vreCurtail(s, p) { s.curtail = clamp(p, 0, s.pnom); this.addLog('Диспетчер', 'info', s.name + ': ограничение мощности ' + s.curtail.toFixed(0) + ' МВт.'); }

  /* ---------------- нагрузка: отключения ---------------- */
  shedLoad(l, frac, reason) { // отключить блоки на долю frac; вернуть МВт
    if (frac > 0) this.fx('shed', l);
    let need = frac, mw = 0;
    const rank = b => b.role === 'achr' ? 100 + b.stage : b.role === 'zmn' ? 50 : b.role === 'dar' ? 40 : 10;
    const order = l.blocks.filter(b => b.on && b.role !== 'I').sort((a, b) => rank(b) - rank(a));
    for (const b of order) {
      if (need <= 1e-6) break;
      b.on = false; b.reason = reason; b.tm = 0; need -= b.frac; mw += b.frac * l.P0;
    }
    if (mw > 0) { this.updServed(l); this.dirty = true; }
    return mw;
  }
  updServed(l) { l.served = l.brk === false ? 0 : l.blocks.reduce((s, b) => s + (b.on ? b.frac : 0), 0); }
  toggleFeeder(l) {
    l.brk = !l.brk; this.updServed(l); this.dirty = true; this.fx(l.brk ? 'brClose' : 'brOpen', l);
    this.addLog('Диспетчер', 'info', l.name + ': выключатель фидера ' + (l.brk ? 'включён' : 'отключён') + (l.brk ? ' (' + (l.P0 * l.served).toFixed(0) + ' МВт)' : '') + '.');
  }
  stationSN(s) { // собственные нужды станции, МВт: в работе + пусковые
    const ty = s.ty; let p = 0, any = false;
    if (ty.sync) { for (const u of s.units) { if (u.state === 'on' || u.state === 'stopping') { p += (ty.sn || 0) * u.pm; any = true; } else if (u.state === 'starting') { p += (ty.aux || 0) * u.pnom; any = true; } } }
    else if (s.state === 'on') { p += (ty.sn || 0) * s.P; any = true; }
    return p + (any || s.bsu ? (ty.snBase || 0) : 0);
  }
  bsuCap(s) { return s.bsu ? s.bsu.n * s.bsu.unitP : 0; }
  auxLoad(bi) { // собственные нужды станций и ТСН подстанций на шине, МВт (от сети при наличии напряжения)
    let p = 0;
    for (const s of this.stations) if (s.bi === bi) p += this.stationSN(s);
    const sb = this.subOfBus && this.subOfBus.get(bi);
    if (sb && sb.tsnOn && sb.tsnBi === bi) p += sb.tsnP;
    return p;
  }
  bsuStart(s) {
    if (!s.bsu) { this.addLog('Диспетчер', 'warn', s.name + ': дизель-генератор пуска с нуля не установлен. Добавьте его в настройках станции (конструктор).'); return; }
    if (s.bsu.state !== 'off') return;
    s.bsu.state = 'starting'; s.bsu.tLeft = CFG.bsu.tStart; this.fx('diesel', s);
    this.addLog('Диспетчер', 'info', s.name + ': пуск ДГ пуска с нуля (' + s.bsu.n + ' × ' + s.bsu.unitP + ' МВт). Готовность через ' + CFG.bsu.tStart + ' с.');
  }
  bsuStop(s) { if (!s.bsu || s.bsu.state === 'off') return; s.bsu.state = 'off'; this.addLog('Диспетчер', 'info', s.name + ': ДГ пуска с нуля остановлен.'); }
  snSupplied(s) { return this.buses[s.bi].live || (s.bsu && s.bsu.state === 'on') || s.ty.blackStart; }
  /* ---------------- провод линии и реконструкция ---------------- */
  setWire(br, wname) {
    const w = CFG.wires[wname]; if (!w || br.kind !== 'line') return;
    const par = br.par || 1, kv = br.kv, Zb = kv * kv / CFG.Sb, r = w.r0 * br.len / Zb / par, x = w.x0 * br.len / Zb / par, d = r * r + x * x;
    Object.assign(br, { wire: wname, g: r / d, b: -x / d, bsh: w.b0 * br.len * Zb * par, Idop: w.Idop * par, Sdop: Math.sqrt(3) * kv * w.Idop * par / 1000, cable: !!w.cable });
    this.dirty = true;
  }
  startRepair(br, wname) {
    if (br.repair || br.kind !== 'line') return false;
    const wasClosed = br.closed, T = CFG.repairT;
    if (br.closed) this.openBranch(br, 'Диспетчер');
    br.repair = { until: this.t + T, total: T, wire: wname, wasClosed };
    this.addLog('Диспетчер', 'info', br.name + ': вывод в ремонт — замена провода ' + br.wire + ' → ' + wname + '. Работы ' + fmtDur(T) + '.');
    this.schedule(T, () => {
      this.setWire(br, wname); br.repair = null; br.temp = CFG.thermal.Tamb; br.fault = null;
      this.addLog('Режим', 'info', br.name + ': ремонт завершён. Провод ' + wname + ((br.par || 1) > 1 ? ' ×' + br.par : '') + ', Iдоп ' + br.Idop + ' А (' + br.Sdop.toFixed(0) + ' МВА).');
      if (wasClosed) this.closeBranch(br, 'после ремонта');
    }, () => br.name + ': ремонт');
    return true;
  }
  /* ---- перенос оперативного состояния из прежней модели (правка схемы в конструкторе) ----
     Без переноса каждая правка собирала модель заново из нормальной схемы: все выключатели включались,
     агрегаты пускались, погашенные районы «оживали» сами. Теперь сохраняются положения аппаратов,
     состояния агрегатов, отключённая нагрузка, частота, время, журнал и оценка. Новые объекты — в своём исходном состоянии. */
  adoptState(o) {
    this.t = o.t; this.clock0 = o.clock0; this.log = o.log; this.logSeq = o.logSeq; this.flags = { ...o.flags };
    this.score = o.score; this.violActive = o.violActive; this.trend = o.trend; this.wx = o.wx; this.inits = o.inits; this._fMsg = o._fMsg; this._arcmWarnT = o._arcmWarnT;
    const byId = (arr) => new Map(arr.map(x => [x.id, x]));
    const ob = byId(o.buses), obr = byId(o.branches), ost = byId(o.stations), old = byId(o.loads), osb = byId(o.subs), osh = byId(o.shunts || []);
    let lost = 0;
    for (const b of this.buses) { const x = ob.get(b.id); if (!x) continue; b.V = x.V; b.th = x.th; b.f = x.f; b.live = x.live; b.faulted = x.faulted; }
    for (const b of this.branches) {
      const x = obr.get(b.id); if (!x) continue;
      b.sw = x.sw.map(w => ({ ...w })); this.swRecalc(b);
      b.temp = x.temp; b.fault = x.fault; b.apvBlocked = x.apvBlocked;
      if (b.rpn && x.rpn) { b.rpn.pos = x.rpn.pos; b.rpn.auto = x.rpn.auto; b.a = 1 + b.rpn.pos * b.rpn.step / 100; }
      if (x.repair) lost++; // таймер работ не переносится: работы считаются прерванными, аппараты остаются отключёнными
    }
    for (const s of this.stations) {
      const x = ost.get(s.id); if (!x || x.type !== s.type) continue;
      s.vset = x.vset; s.arcm = x.arcm; s.tm = x.tm || {};
      if (s.bsu && x.bsu) { s.bsu.state = x.bsu.state; s.bsu.tLeft = x.bsu.tLeft; }
      if (s.ty.sync) s.units.forEach((u, k) => { const xu = x.units && x.units[k]; if (!xu) { u.state = 'off'; u.pm = u.pref = u.pset = 0; return; } for (const f of ['state', 'pm', 'pref', 'pset', 'psec', 'tLeft', 'blockedUntil', 'fast', 'syncWait']) u[f] = xu[f]; });
      else for (const f of ['state', 'P', 'nOn', 'curtail', 'avail', 'ramp']) if (x[f] !== undefined) s[f] = x[f];
    }
    for (const l of this.loads) {
      const x = old.get(l.id); if (!x) continue;
      if (x.blocks && x.blocks.length === l.blocks.length) l.blocks.forEach((b, k) => { b.on = x.blocks[k].on; b.reason = x.blocks[k].reason; b.tm = x.blocks[k].tm; });
      l.brk = x.brk; l.manual = x.manual; l.manualP = x.manualP; l.wasBlack = x.wasBlack; l.blackT = x.blackT; l.noise = x.noise;
      this.updServed(l);
    }
    for (const sb of this.subs) { const x = osb.get(sb.id); if (!x) continue; sb.tsnOn = x.tsnOn; sb.batt = x.batt; sb.opTok = x.opTok; sb.mobile = x.mobile; sb.mobileEta = 0; }
    for (const sh of this.shunts) { const x = osh.get(sh.id); if (x) sh.on = x.on; }
    this.queue = []; // отложенные действия привязаны к прежним объектам
    if (lost) this.addLog('Режим', 'warn', 'Правка схемы прервала ремонтные работы (' + lost + '). Аппараты остались отключёнными.');
    this.dirty = true; this.runLF();
  }
  /* ---- реконструкция подстанции: вывод в ремонт, изменение параметров, ввод в работу ---- */
  ssRebuild(subId, what, apply) {
    const sb = this.subs.find(x => x.id === subId);
    if (!sb || sb.rebuild) return false;
    const T = CFG.ssRebuildT, set = new Set(sb.bis), until = this.t + T;
    const brs = this.branches.filter(b => set.has(b.f) || set.has(b.t));
    const was = new Map(brs.map(b => [b, b.closed]));
    this.addLog('Диспетчер', 'warn', sb.name + ': вывод в ремонт на ' + fmtDur(T) + ' — ' + what + '. Все присоединения отключаются.');
    for (const b of brs) { if (b.closed) this.openBranch(b, 'вывод ПС в ремонт'); b.repair = { until, total: T, why: 'реконструкция ' + sb.name, ss: sb.id, wasClosed: was.get(b) }; }
    sb.rebuild = { until, total: T, what };
    this.fx('ssRebuild', sb);
    this.schedule(T, () => {
      try { apply(); } catch (e) { this.addLog('Режим', 'alarm', sb.name + ': ошибка реконструкции — ' + e.message); }
      sb.rebuild = null;
      for (const b of brs) b.repair = null;
      this.addLog('Режим', 'info', sb.name + ': реконструкция завершена (' + what + '). Подстанция вводится в работу.');
      // ввод в работу: сначала трансформаторы, затем линии — в прежнее состояние
      const order = brs.filter(b => was.get(b)).sort((a, c) => (a.kind === 'trafo' ? 0 : 1) - (c.kind === 'trafo' ? 0 : 1));
      for (const b of order) this.closeBranch(b, 'после реконструкции');
      this.dirty = true;
    }, () => sb.name + ': реконструкция');
    return true;
  }
  setTrafoSnom(br, snom) {
    const x = br.uk / 100 * CFG.Sb / snom, r = x / 40, d = r * r + x * x;
    br.snom = snom; br.Sdop = snom; br.g = r / d; br.b = -x / d; this.dirty = true;
  }
  setBusKv(bi, kv) {
    const b = this.buses[bi]; b.kv = kv;
    for (const br of this.branches) { if (br.kind === 'trafo' && br.t === bi) br.kvLv = kv; if (br.f === bi) br.kv = kv; }
    this.dirty = true;
  }
  addBusLive(def) {
    const i = this.buses.length;
    this.buses.push({ ...def, i, V: 1, th: 0, f: CFG.f0, live: false, isl: -1, qlim: 0 });
    this.bIdx.set(def.id, i);
    return i;
  }
  addTrafoLive(tr) {
    const f = this.bIdx.get(tr.hv), t = this.bIdx.get(tr.lv);
    if (f == null || t == null) return -1;
    const x = tr.uk / 100 * CFG.Sb / tr.snom, r = x / 40, d = r * r + x * x, rpn = tr.rpn ? { ...tr.rpn } : null;
    this.branches.push({ id: tr.id, kind: 'trafo', name: tr.name, f, t, kv: this.buses[f].kv, kvLv: this.buses[t].kv, snom: tr.snom, uk: tr.uk,
      g: r / d, b: -x / d, bsh: 0, a: rpn ? 1 + rpn.pos * rpn.step / 100 : 1, rpn, Sdop: tr.snom,
      closed: true, P: [0, 0], Q: [0, 0], I: [0, 0], load: 0, tm: {}, fault: null,
      sw: [{ sb: true, b: true, sl: true, gn: false }, { sb: true, b: true, sl: true, gn: false }] });
    const j = this.branches.length - 1;
    this.brIdx.set(tr.id, j); this.dirty = true;
    return j;
  }
  subAddBus(subId, bi) {
    const sb = this.subs.find(x => x.id === subId); if (!sb) return;
    sb.bis.push(bi); this.subOfBus.set(bi, sb);
  }
  /* активные таймеры для отображения */
  timers() {
    const T = [];
    for (const s of this.stations) {
      if (s.bsu && s.bsu.state === 'starting') T.push({ label: s.name + ': пуск ДГ', left: s.bsu.tLeft, total: CFG.bsu.tStart, kind: 'start' });
      if (s.ty.sync) for (const u of s.units) if (u.state === 'starting') T.push({ label: s.name + ' ' + u.name + (u.syncWait ? ': ждёт синхронизации (f сети ' + this.buses[s.bi].f.toFixed(2) + ' Гц)' : ': пуск'), left: u.tLeft, total: u.syncWait ? 5 : s.ty.tStart, kind: u.syncWait ? 'pa' : 'start' });
    }
    for (const e of this.queue) if (e.label && e.t - e.t0 >= 1) T.push({ label: typeof e.label === 'function' ? e.label() : e.label, left: e.t - this.t, total: e.t - e.t0, kind: /ремонт/.test(String(typeof e.label === 'function' ? e.label() : e.label)) ? 'repair' : 'auto' });
    // набор и разгрузка агрегатов: один индикатор на станцию, время — по самому медленному агрегату
    for (const s of this.stations) {
      if (!s.ty.sync) continue;
      let left = 0, up = 0, dn = 0, tgtSum = 0;
      for (const u of s.units) {
        if ((u.state !== 'on' && u.state !== 'stopping') || u.rtgt == null || !u.rr) continue;
        const d = u.rtgt - u.pref;
        tgtSum += u.state === 'stopping' ? 0 : u.rtgt;
        if (Math.abs(d) < Math.max(0.3, u.pnom * 0.02)) continue;
        left = Math.max(left, Math.abs(d) / u.rr); if (d > 0) up++; else dn++;
      }
      if (left >= 1) {
        if (!s.rmp || s.rmp.dir !== (up >= dn ? 1 : -1)) s.rmp = { dir: up >= dn ? 1 : -1, total: left, t0: this.t };
        s.rmp.total = Math.max(s.rmp.total, left + (this.t - s.rmp.t0));
        T.push({ label: s.name + ': ' + (up >= dn ? 'набор' : 'разгрузка') + ' до ' + Math.round(tgtSum) + ' МВт', left, total: s.rmp.total, kind: 'ramp', st: s.i });
      } else s.rmp = null;
    }
    const pa = CFG.pa.aopo;
    for (const br of this.branches) {
      if (br.tm.aopoA > 0) T.push({ label: 'АОПО ' + br.name, left: pa.tAct - br.tm.aopoA, total: pa.tAct, kind: 'pa' });
      if (br.tm.aopoT > 0) T.push({ label: 'АОПО откл. ' + br.name, left: pa.tTrip - br.tm.aopoT, total: pa.tTrip, kind: 'pa' });
      if (br.tm.dz3 > 0) T.push({ label: 'ДЗ III ст. ' + br.name, left: CFG.rz.dz3.t - br.tm.dz3, total: CFG.rz.dz3.t, kind: 'pa' });
    }
    for (const l of this.loads) {
      { const up = CFG.pa.uprot; for (const [k, nm] of [['ulo3', 'ЗНН III ст. '], ['ulo2', 'ЗНН II ст. '], ['ulo1', 'ЗНН I ст. '], ['uhi2', 'ЗПН II ст. '], ['uhi1', 'ЗПН I ст. ']]) if (l.tm[k] > 0) { const ts = up[k.slice(1)].t; T.push({ label: nm + l.name, left: ts - l.tm[k], total: ts, kind: 'pa' }); break; } }
      if (l.tm.aosn > 0) { const tset = l.tm.aosnN ? CFG.pa.aosn.tRepeat : CFG.pa.aosn.t; T.push({ label: 'АОСН ' + l.name, left: tset - l.tm.aosn, total: tset, kind: 'pa' }); }
      let t2 = 0, k2 = -1; for (const b of l.blocks) if (b.on && b.role === 'achr' && b.t2 > t2) { t2 = b.t2; k2 = b.stage; }
      if (k2 >= 0) T.push({ label: 'АЧР-II ' + l.name, left: CFG.pa.achr2.t[k2] - t2, total: CFG.pa.achr2.t[k2], kind: 'pa' });
      let tc = 0, kc = -1; for (const b of l.blocks) if (!b.on && b.tc > tc) { tc = b.tc; kc = b.stage; }
      if (kc >= 0) T.push({ label: 'ЧАПВ ' + l.name, left: CFG.pa.chapv.t[kc] - tc, total: CFG.pa.chapv.t[kc], kind: 'auto' });
    }
    for (const sb of this.subs) if (sb.mobileEta) T.push({ label: sb.name + ': передвижная ДЭС', left: sb.mobileEta - this.t, total: CFG.mobileT, kind: 'repair' });
    return T.filter(x => x.left > 0).sort((a, b) => a.left - b.left);
  }
  /* ---------------- коммутационные аппараты ---------------- */
  swRecalc(br) { const a = br.sw[0], b = br.sw[1]; br.closed = a.sb && a.b && a.sl && b.sb && b.b && b.sl; }
  endLive(br, e) { const w = br.sw[e]; return w.sb && w.b && w.sl && this.buses[e ? br.t : br.f].live; }
  switchOp(br, e, el, val) {
    const w = br.sw[e], o = br.sw[1 - e], bus = this.buses[e ? br.t : br.f];
    const nm = { sb: 'шинный разъединитель', b: 'выключатель', sl: br.kind === 'trafo' ? 'трансформаторный разъединитель' : 'линейный разъединитель', gn: 'заземляющие ножи' }[el];
    const where = br.name + ' (' + bus.name + ')';
    const deny = t => { this.addLog('Диспетчер', 'warn', where + ': ' + t); this.fx('deny', br); return false; };
    if (w[el] === val) return true;
    const sbx = this.subOfBus.get(e ? br.t : br.f);
    if (sbx && !sbx.opTok && el === 'b') return deny('нет оперативного тока (АКБ подстанции разряжена) — выключатель не управляется. Восстановите питание ТСН.');
    if (el === 'sb' || el === 'sl') {
      if (w.b) return deny('операция запрещена оперативной блокировкой — нельзя оперировать разъединителем под нагрузкой. Сначала отключите выключатель.');
      if (el === 'sl' && val && w.gn) return deny('включение запрещено блокировкой — включены заземляющие ножи.');
    }
    if (el === 'gn' && val) {
      if (w.sl) return deny('включение ЗН запрещено блокировкой — включён ' + (br.kind === 'trafo' ? 'трансформаторный' : 'линейный') + ' разъединитель.');
      w.gn = true; this.fx('earth', br);
      this.addLog('Диспетчер', 'info', where + ': заземляющие ножи включены.');
      if (this.endLive(br, 1 - e)) { this.addLog('Нарушение', 'alarm', where + ': включение ЗН на линию под напряжением! (ПТЭ, Правила ТБ — проверка отсутствия напряжения)'); this.applyFault({ kind: 'line', id: br.id, d: e ? 0.97 : 0.03 }, '3ф', true, 'включение заземляющих ножей под напряжением'); }
      return true;
    }
    if (el === 'b' && val) {
      if (br.repair) return deny((br.repair.why || 'линия в ремонте') + ', включение запрещено.');
      if (w.gn) return deny('включение запрещено блокировкой — включены заземляющие ножи.');
      if (bus.faulted) return deny('включение на повреждённые шины. Отключение ДЗШ.');
      if (w.sb && w.sl && bus.live && o.gn) {
        w.b = true; this.swRecalc(br); this.dirty = true;
        this.addLog('Нарушение', 'alarm', where + ': включение выключателя на заземлённую линию (ЗН на противоположном конце)!');
        this.applyFault({ kind: 'line', id: br.id, d: e ? 0.03 : 0.97 }, '3ф', true, 'включение на заземление');
        return true;
      }
      if (br.fault && br.fault.persistent && w.sb && w.sl && bus.live) { this.addLog('РЗ', 'alarm', where + ': включение на КЗ. Отключение защитой без выдержки времени.'); return false; }
      // синхронизация, если включение связывает два острова
      if (o.sb && o.b && o.sl && w.sb && w.sl) {
        const bf = this.buses[br.f], bt = this.buses[br.t];
        if (bf.live && bt.live && bf.isl !== bt.isl) {
          const df = Math.abs(bf.f - bt.f), dv = Math.abs(bf.V - bt.V);
          if (df > 0.2 || dv > 0.1) return deny('включение запрещено синхронизатором (25). Δf=' + df.toFixed(2) + ' Гц, ΔU=' + (dv * 100).toFixed(0) + ' %.');
          this.addLog('Режим', 'info', 'Синхронизация островов по ' + br.name + ' (Δf=' + df.toFixed(2) + ' Гц).');
        }
      }
    }
    w[el] = val; this.swRecalc(br); this.dirty = true;
    this.fx(el === 'b' ? (val ? 'brClose' : 'brOpen') : el === 'gn' ? 'earth' : 'disc', br);
    if (el === 'gn' && !val) w.gn = false;
    this.addLog('Диспетчер', 'info', where + ': ' + nm + (val ? ' включён' : ' отключён').replace('ножи включён', 'ножи включены').replace('ножи отключён', 'ножи отключены') + '.');
    if (br.closed && br.kind === 'line') br.temp = Math.min(br.temp, CFG.thermal.Tamb + 20);
    return true;
  }
  disassemble(buses) { // разборка схемы погашенного района
    let n = 0;
    for (const br of this.branches) {
      if (!br.closed) continue;
      if (!buses.has(br.f) && !buses.has(br.t)) continue;
      if (this.buses[br.f].live || this.buses[br.t].live) continue;
      br.sw[0].b = br.sw[1].b = false; this.swRecalc(br); n++;
    }
    for (const sh of this.shunts) if (buses.has(sh.bi) && sh.on && sh.q > 0) sh.on = false;
    this.dirty = true;
    this.addLog('Диспетчер', 'info', 'Разборка схемы погашенного района: отключено ' + n + ' выключателей.');
    return n;
  }
  mobileDG(sb) {
    if (sb.mobile || sb.mobileEta) return;
    sb.mobileEta = this.t + CFG.mobileT;
    this.addLog('Диспетчер', 'info', sb.name + ': направлена выездная бригада с передвижной ДЭС для питания ТСН. Прибытие через ' + fmtDur(CFG.mobileT) + '.');
    this.schedule(CFG.mobileT, () => { sb.mobile = true; sb.mobileEta = 0; sb.batt = Math.max(sb.batt, 0.05); sb.opTok = true; this.addLog('Режим', 'info', sb.name + ': передвижная ДЭС подключена к ТСН, оперативный ток восстановлен.'); });
  }
  toggleTSN(sb) { sb.tsnOn = !sb.tsnOn; this.dirty = true; this.fx(sb.tsnOn ? 'brClose' : 'brOpen', sb); this.addLog('Диспетчер', 'info', sb.name + ': ТСН ' + (sb.tsnOn ? 'включён' : 'отключён') + '.'); }
  blackout() {
    this.addLog('Инструктор', 'alarm', 'Сценарий: полное погашение энергосистемы.');
    for (const s of this.stations) { if (s.ty.sync) for (const u of s.units) { if (u.state === 'on' || u.state === 'starting' || u.state === 'stopping') { u.state = 'trip'; u.pm = u.pref = u.pset = 0; u.psec = 0; } } else if (s.state === 'on') { s.state = 'trip'; s.P = 0; } if (s.bsu) s.bsu.state = 'off'; }
    this.dirty = true; this.runLF();
  }
  gaoShed(l) {
    const mw = this.shedLoad(l, 0.10, 'ГАО');
    this.addLog('Диспетчер', 'info', l.name + ': ГАО — отключено ' + mw.toFixed(0) + ' МВт.');
  }
  gaoRestore(l, all) {
    let mw = 0;
    const off = l.blocks.filter(b => !b.on);
    for (const b of (all ? off : off.slice(-1))) { b.on = true; b.reason = ''; mw += b.frac * l.P0; }
    if (!mw) return;
    this.updServed(l); this.dirty = true;
    const bv = this.buses[l.bi], up = CFG.pa.uprot;
    const warnU = bv.live && (bv.V < up.lo1.u || bv.V > up.hi1.u) ? ' Внимание: U=' + Math.round(bv.V * 100) + ' % — защита по напряжению может отключить нагрузку снова. Сначала поднимите (снизьте) напряжение: РПН, БСК/ШР, уставки U станций.' : '';
    this.addLog('Диспетчер', warnU ? 'warn' : 'info', l.name + ': включено ' + mw.toFixed(0) + ' МВт' + (bv.live ? '.' : ' (шина без напряжения).') + warnU);
  }

  /* ---------------- ПА: ДАР, ЛАПНУ ---------------- */
  applyDAR(s, u, wasP) {
    let mw = 0;
    for (const l of this.loads) for (const b of l.blocks) if (b.role === 'dar' && b.on) { b.on = false; b.reason = 'ДАР'; mw += b.frac * l.P0; }
    for (const l of this.loads) this.updServed(l);
    this.dirty = true;
    if (mw > 0) this.addLog('ПА', 'alarm', 'ДАР по ФОБ ' + s.name + ' ' + u.name + ': отключено ' + mw.toFixed(0) + ' МВт нагрузки (спецочередь).');
  }
  lapnuFOL(br) {
    const st = this.stations[this.stIdx.get((this.paMap.lapnu || {}).station)];
    if (!st || (br.f !== st.bi && br.t !== st.bi)) return;
    const remain = this.branches.filter(b => b.kind === 'line' && b.closed && (b.f === st.bi || b.t === st.bi)).length;
    const P = st.units.reduce((a, u) => a + (u.state === 'on' ? u.pm : 0), 0);
    const c = CFG.pa.lapnu;
    if (remain === 1 && P > c.pOG) {
      const u = st.units.filter(x => x.state === 'on').sort((a, b) => b.pm - a.pm)[0];
      this.addLog('ПА', 'alarm', 'ЛАПНУ: ФОЛ ' + br.name + ', КПР P=' + P.toFixed(0) + ' МВт > ' + c.pOG + '. Управляющее воздействие ОГ.');
      if (u) this.tripUnit(st, u, 'ОГ от ЛАПНУ');
    } else if (remain >= 1 && P > c.pDRT) {
      this.addLog('ПА', 'alarm', 'ЛАПНУ: ФОЛ ' + br.name + ', КПР P=' + P.toFixed(0) + ' МВт > ' + c.pDRT + '. ИРТ/ДРТ на ' + c.dDRT + ' МВт на блок.');
      for (const u of st.units) if (u.state === 'on') { u.pset = Math.max(u.pnom * st.ty.pminPct, u.pset - c.dDRT); u.pref = Math.min(u.pref, u.pset); u.fast = 6; }
    }
  }

  /* ---------------- короткое замыкание ---------------- */
  zbusDips(isl, faultBus, kType) {
    const bl = isl.buses, n = bl.length, loc = new Map(); bl.forEach((b, k) => loc.set(b, k));
    const Re = zeros(n, n), Im = zeros(n, n);
    for (const br of this.branches) {
      if (!br.closed) continue;
      const i = loc.get(br.f), j = loc.get(br.t); if (i == null || j == null) continue;
      const a = br.a;
      Re[i][i] += br.g / (a * a); Im[i][i] += br.b / (a * a) + br.bsh / 2;
      Re[j][j] += br.g; Im[j][j] += br.b + br.bsh / 2;
      Re[i][j] -= br.g / a; Im[i][j] -= br.b / a; Re[j][i] -= br.g / a; Im[j][i] -= br.b / a;
    }
    for (const sh of this.shunts) if (sh.on) { const k = loc.get(sh.bi); if (k != null) Im[k][k] += sh.q / CFG.Sb; }
    for (const s of this.stations) {
      const k = loc.get(s.bi); if (k == null) continue;
      let Son = 0;
      if (s.ty.sync) for (const u of s.units) { if (u.state === 'on') Son += u.pnom / 0.9; }
      if (Son > 0) Im[k][k] += -1 / (s.ty.xdpp * CFG.Sb / Son);
    }
    for (const l of this.loads) {
      const k = loc.get(l.bi); if (k == null) continue;
      const V = Math.max(0.5, this.buses[l.bi].V);
      Re[k][k] += l.P / CFG.Sb / (V * V); Im[k][k] -= l.Q / CFG.Sb / (V * V);
    }
    const Z = cInv(Re, Im); if (!Z) return null;
    const kf = loc.get(faultBus);
    const zr = Z.re[kf][kf], zi = Z.im[kf][kf], zz = zr * zr + zi * zi;
    const dips = new Map();
    for (let i = 0; i < n; i++) {
      const ar = Z.re[i][kf], ai = Z.im[i][kf];
      const rr = (ar * zr + ai * zi) / zz, ri = (ai * zr - ar * zi) / zz;
      const mr = 1 - kType * rr, mi = -kType * ri;
      dips.set(bl[i], this.buses[bl[i]].V * Math.hypot(mr, mi));
    }
    return dips;
  }

  applyFault(target, type, persistent, cause) {
    type = type || '3ф';
    const rz = CFG.rz;
    let br = null, bus = null, faultBus, d = 0.5;
    if (target.kind === 'bus') { bus = this.buses[this.bIdx.get(target.id)]; faultBus = bus.i; }
    else {
      br = this.branches[this.brIdx.get(target.id)];
      if (!br || !br.closed) return;
      d = target.d != null ? target.d : 0.1 + Math.random() * 0.8;
      faultBus = d < 0.5 ? br.f : br.t;
    }
    const fb = this.buses[faultBus];
    if (!fb.live) return;
    const isl = this.islands[fb.isl];
    const where = bus ? 'шины ' + bus.name : (br.kind === 'trafo' ? br.name : br.name + ' (' + Math.round(d * 100) + ' % длины)');
    this.addLog(cause ? 'Режим' : 'Инструктор', 'alarm', 'КЗ ' + type + (persistent ? ', устойчивое' : ', неустойчивое') + ': ' + where + (cause ? ' — ' + cause : '') + '.');
    // время отключения и УРОВ
    let tClr, prot, failEnd = null;
    if (bus) { prot = rz.bus[0]; tClr = rz.bus[1]; }
    else if (br.kind === 'trafo') { prot = rz.trafo[0]; tClr = rz.trafo[1]; }
    else {
      const mp = rz.main[br.kv] || rz.main[110];
      prot = mp[0]; tClr = mp[1];
      if (br.kv === 110 && (d > 0.85 || d < 0.15)) { prot = 'ДЗ I/II ст.'; tClr = rz.zone2; }
    }
    const fail = !bus && (this.flags.nextBreakerFail || Math.random() < rz.pBreakerFail);
    if (fail) { failEnd = Math.random() < 0.5 ? br.f : br.t; this.flags.nextBreakerFail = false; }
    const tTot = tClr + (fail ? rz.urov : 0);
    // провалы напряжения на время КЗ
    const dips = this.zbusDips(isl, faultBus, rz.dipK[type] || 1) || new Map();
    if (br) br.fault = { type, persistent };
    this.fx('fault', br || this.buses[faultBus]);
    // ВИЭ: LVRT
    for (const s of this.stations) {
      const v = dips.get(s.bi); if (v == null) continue;
      if (!s.ty.sync && s.state === 'on') {
        const lim = tTot <= 0.15 ? 0.15 : 0.15 + (0.85 - 0.15) * Math.min(1, (tTot - 0.15) / 1.35);
        if (v < lim) this.schedule(Math.min(tTot, 0.15), () => this.tripVRE(s, 'LVRT: U=' + (v * 100).toFixed(0) + ' % в течение ' + tTot.toFixed(2) + ' с'));
      }
      if (s.ty.sync && v < 0.4 && tTot > s.ty.cct) {
        this.schedule(tTot + 0.2, () => {
          this.addLog('РЗ', 'alarm', s.name + ': выход из синхронизма (КЗ ' + tTot.toFixed(2) + ' с > tкр ' + s.ty.cct + ' с). Защита от асинхронного хода (78).');
          for (const u of s.units) if (u.state === 'on') this.tripUnit(s, u, 'асинхронный ход');
        });
      }
    }
    // ЗМН двигателей заводов
    if (this.flags.zmn) for (const l of this.loads) {
      const v = dips.get(l.bi); if (v == null || !l.zmn) continue;
      if (v < CFG.pa.zmn.u && tTot >= CFG.pa.zmn.t * 0.6) this.schedule(Math.min(tTot, CFG.pa.zmn.t), () => {
        let mw = 0; for (const b of l.blocks) if (b.role === 'zmn' && b.on) { b.on = false; b.reason = 'ЗМН'; mw += b.frac * l.P0; }
        if (mw) { this.updServed(l); this.dirty = true; this.addLog('РЗ', 'warn', l.name + ': ЗМН (U=' + (v * 100).toFixed(0) + ' %) — отключено ' + mw.toFixed(0) + ' МВт двигательной нагрузки.'); }
      });
    }
    // отключение повреждённого элемента
    this.schedule(tClr, () => {
      if (bus) {
        const brs = this.branches.filter(b => b.closed && (b.f === bus.i || b.t === bus.i));
        this.addLog('РЗ', 'alarm', 'ДЗШ ' + bus.name + ': отключены все присоединения (' + brs.length + ').');
        for (const b of brs) this.openBranch(b, 'silent', true);
        for (const s of this.stations) if (s.bi === bus.i) { if (s.ty.sync) s.units.forEach(u => this.tripUnit(s, u, 'ДЗШ')); else this.tripVRE(s, 'ДЗШ'); }
        if (persistent) bus.faulted = true;
        return;
      }
      if (fail) {
        this.addLog('РЗ', 'alarm', br.name + ': ' + prot + ' — отказ выключателя на стороне ' + this.buses[failEnd].name + '. Пуск УРОВ.');
      } else {
        this.openBranch(br, prot + ', ' + tClr.toFixed(2) + ' с', true);
        this.planAPV(br, type);
      }
    });
    if (fail) this.schedule(tTot, () => {
      const fbus = this.buses[failEnd];
      const brs = this.branches.filter(b => b.closed && (b.f === failEnd || b.t === failEnd));
      this.addLog('РЗ', 'alarm', 'УРОВ ' + fbus.name + ': отключены смежные выключатели (' + brs.length + ' присоединений).');
      for (const b of brs) this.openBranch(b, 'silent', true);
      for (const s of this.stations) if (s.bi === failEnd) { if (s.ty.sync) s.units.forEach(u => this.tripUnit(s, u, 'УРОВ')); else this.tripVRE(s, 'УРОВ'); }
    });
  }
  planAPV(br, type) {
    if (br.kind !== 'line' || br.apvBlocked) { if (br.fault && !br.fault.persistent) br.fault = null; return; }
    const oapv = br.kv >= 220 && type === '1ф';
    const tp = oapv ? CFG.rz.oapv : CFG.rz.tapv;
    const name = oapv ? 'ОАПВ' : 'ТАПВ';
    this.schedule(tp, () => {
      if (br.closed) return;
      const f = br.fault;
      if (!this.buses[br.f].live && !this.buses[br.t].live) { this.addLog('РЗ', 'warn', br.name + ': ' + name + ' не выполнено — нет напряжения с обеих сторон.'); return; }
      if (f && f.persistent) {
        this.addLog('РЗ', 'alarm', br.name + ': ' + name + ' неуспешное. Отключение без выдержки времени (ускорение). Линия выведена.');
        return;
      }
      br.fault = null;
      if (this.closeBranch(br, name)) this.addLog('РЗ', 'info', br.name + ': ' + name + ' успешное.');
    }, () => br.name + ': ' + name);
  }

  /* ---------------- основной шаг ---------------- */
  advance(simSeconds, speed) {
    this._acc = (this._acc || 0) + simSeconds;
    let steps = Math.floor(this._acc / CFG.dt + 1e-9);
    this._acc -= steps * CFG.dt;
    const lfI = CFG.lfInterval * Math.max(1, (speed || 1) / 5);
    while (steps-- > 0) {
      this.step(CFG.dt);
      this.lfTimer += CFG.dt;
      if (this.dirty || this.lfTimer >= lfI) { this.lfTimer = 0; this.runLF(); }
    }
  }

  step(dt) {
    this.t += dt;
    while (this.queue.length && this.queue[0].t <= this.t) { const e = this.queue.shift(); e.fn(); if (this.dirty) this.runLF(); }
    this.updateProfiles(dt);
    this.dynamics(dt);
    this.protections(dt);
    this.scoreStep(dt);
    this.sampleTrend();
  }

  dynamics(dt) {
    const f0 = CFG.f0;
    for (const s of this.stations) {
      if (s.bsu && s.bsu.state === 'starting') { s.bsu.tLeft -= dt; if (s.bsu.tLeft <= 0) { s.bsu.state = 'on'; this.addLog('Режим', 'info', s.name + ': ДГ пуска с нуля в работе, собственные нужды станции под напряжением (' + this.bsuCap(s).toFixed(1) + ' МВт).'); } }
      if (!s.ty.sync) continue;
      for (const u of s.units) if (u.state === 'starting') {
        if (!this.snSupplied(s)) { u.state = 'off'; this.addLog('РЗ', 'warn', s.name + ' ' + u.name + ': пуск прерван — потеря питания собственных нужд.'); continue; }
        u.tLeft -= dt; if (u.tLeft <= 0) this.syncUnit(s, u);
      }
    }
    for (const sb of this.subs) {
      const ok = (sb.tsnOn && this.buses[sb.tsnBi].live) || sb.mobile, was = sb.opTok;
      sb.batt = clamp(sb.batt + (ok ? dt / 3600 : -dt / (CFG.tsn.battH * 3600)), 0, 1);
      sb.opTok = sb.batt > 0;
      if (was && !sb.opTok) this.addLog('Нарушение', 'alarm', sb.name + ': АКБ разряжена — нет оперативного тока. Выключатели подстанции не управляются до восстановления ТСН.');
      if (!was && sb.opTok) this.addLog('Режим', 'info', sb.name + ': оперативный ток восстановлен.');
    }
    if (this.dirty) this.runLF();
    for (const isl of this.islands) {
      if (!isl.live) continue;
      const set = new Set(isl.buses);
      const df = isl.f - f0;
      // АРЧМ и изохронное регулирование малых островов
      const parts = [], all = [];
      for (const s of this.stations) if (set.has(s.bi) && s.ty.sync) for (const u of s.units) if (u.state === 'on') { all.push([s, u]); if (s.arcm) parts.push([s, u]); }
      let sumMinAll = 0; for (const [s, u] of all) sumMinAll += u.pnom * s.ty.pminPct;
      const light = all.length > 0 && (isl.PloadLF || 0) < sumMinAll; // нагрузка острова меньше техминимума агрегатов
      isl.light = light;
      // автосинхронизация: малый остров подгоняет частоту под частоту сети
      const as = this.autoSync && isl.buses.includes(this.autoSync.smallBus) ? this.autoSync : null;
      const fRef = as ? as.fTgt : f0, dfr = isl.f - fRef;
      const ctrl = (this.flags.arcm && parts.length) ? (as || light ? all : parts) : (light || as ? all : null);
      if (ctrl) {
        let sumPn = 0, lo = 0, hi = 0, cur = 0;
        for (const [s, u] of ctrl) { sumPn += u.pnom; lo += u.pnom * (light ? 0.03 : s.ty.pminPct) - u.pset; hi += u.pnom - u.pset; cur += u.psec; }
        const KI = Math.max(CFG.arcm.KI, 0.04 * sumPn); // АРЧМ «помощник»: скорость подстраивается под размер острова
        cur += -KI * dfr * dt;
        cur = clamp(cur, lo, hi);
        isl.arcmRoom = { lo: cur - lo, hi: hi - cur };
        const edge = (cur <= lo + 0.5 && dfr > 0.1) ? 'dn' : (cur >= hi - 0.5 && dfr < -0.1) ? 'up' : null;
        if (this.flags.arcm && edge && !as) this.arcmHelp(isl, edge, set);
        else if (edge && this.t - (this._arcmWarnT || -1e9) > 300) { this._arcmWarnT = this.t; this.addLog('Режим', 'warn', 'Регулировочный диапазон исчерпан ' + (edge === 'dn' ? 'на разгрузку' : 'на загрузку') + ' (f=' + isl.f.toFixed(2) + ' Гц). ' + (edge === 'dn' ? 'Остановите агрегаты или ограничьте ВИЭ.' : 'Пустите резервные агрегаты.') + ' Совет: включите АРЧМ — она сделает это сама.'); }
        for (const [s, u] of ctrl) u.psec = cur * u.pnom / sumPn;
        for (const [, u] of all) if (!ctrl.some(c => c[1] === u)) u.psec *= Math.max(0, 1 - dt / 60);
      } else for (const [, u] of all) u.psec *= Math.max(0, 1 - dt / 60);
      let Pg = 0;
      for (const s of this.stations) {
        if (!set.has(s.bi)) continue;
        const ty = s.ty;
        if (ty.sync) {
          for (const u of s.units) {
            if (u.state === 'starting') continue;
            if (u.state !== 'on' && u.state !== 'stopping') continue;
            const ramp = ty.rampPctMin / 100 * u.pnom / 60;
            const pmin = u.pnom * ty.pminPct;
            const tgt = u.state === 'stopping' ? 0 : clamp(u.pset + (u.psec || 0), (u.psec || 0) < -0.01 ? Math.min(pmin, u.pnom * 0.03) : pmin, u.pnom);
            const rr = u.state === 'stopping' ? ramp * 2 : (u.fast > 0 ? u.pnom : ramp);
            u.pref += clamp(tgt - u.pref, -rr * dt, rr * dt);
            u.rtgt = tgt; u.rr = rr; // для индикатора набора/разгрузки
            let dfe = 0;
            if (ty.droop > 0) { dfe = Math.abs(df) > ty.db ? df - Math.sign(df) * ty.db : 0; }
            let prim = ty.droop > 0 ? -dfe / f0 / ty.droop * u.pnom : 0;
            if (ty.lfsmO && isl.f > ty.lfsmO.f) prim = -(isl.f - ty.lfsmO.f) / f0 / ty.lfsmO.droop * u.pnom; // разгрузка при повышении частоты
            const pmT = clamp(u.pref + prim, 0, u.pnom * 1.02);
            const Tg = u.fast > 0 ? 1 : ty.Tg;
            u.pm += (pmT - u.pm) * Math.min(1, dt / Tg);
            if (u.fast > 0) u.fast -= dt;
            if (u.state === 'stopping' && u.pm < u.pnom * 0.02) {
              u.state = 'off'; u.pm = u.pref = 0; u.psec = 0; this.dirty = true;
              this.addLog('Режим', 'info', s.name + ' ' + u.name + ': остановлен, отключён от сети.');
            }
            Pg += u.pm;
          }
        } else if (s.state === 'on') {
          let tgt = s.avail * s.unitP * s.nOn;
          if (isl.f > CFG.vre.lfsmF) tgt -= s.unitP * s.nOn * ((isl.f - CFG.vre.lfsmF) / f0) / CFG.vre.lfsmDroop;
          tgt = clamp(Math.min(tgt, s.curtail), 0, s.pnom);
          if (s.ramp != null) { s.ramp += s.pnom * CFG.vre.reconnectRampPctMin / 100 / 60 * dt; tgt = Math.min(tgt, s.ramp); if (s.ramp >= s.pnom) s.ramp = null; }
          s.P += (tgt - s.P) * Math.min(1, dt / CFG.vre.tau);
          Pg += s.P;
        }
      }
      // уравнение движения (центр инерции острова)
      let Pl = 0;
      for (const l of this.loads) if (set.has(l.bi)) Pl += l.P0 * l.served * (l.vfac || 1) * Math.max(0.2, 1 + l.lt.kf * df / f0);
      for (const b of isl.buses) Pl += this.auxLoad(b);
      let lam = isl.lam * CFG.Sb + (Pl - isl.PloadLF) - (Pg - isl.PgLF);
      if (isl.HS > 0 && Pl < 0.5) { // холостой ход: регулятор держит 50 Гц, мощность агрегатов следует за нагрузкой (без скрытого избытка)
        const us = []; for (const st of this.stations) if (set.has(st.bi) && st.ty.sync) for (const u of st.units) if (u.state === 'on') us.push(u);
        for (const u of us) { const sh = Pl / us.length; if (u.pm > sh) u.pm = sh; if (u.pref > sh) u.pref = sh; }
        isl.rocof = (f0 - isl.f) / 2; isl.f += (f0 - isl.f) * Math.min(1, dt / 2); for (const b of isl.buses) this.buses[b].f = isl.f; continue; }
      if (isl.HS > 0) {
        const dfdt = -f0 * lam / (2 * isl.HS);
        isl.rocof = dfdt;
        isl.f += dfdt * dt;
        isl.f = clamp(isl.f, 40, 60);
      }
      for (const b of isl.buses) this.buses[b].f = isl.f;
    }
    this.checkAutoSync();
  }
  syncUnit(s, u, isl) {
    const bus = this.buses[s.bi];
    if (!bus.live) {
      if (s.ty.blackStart || (s.bsu && s.bsu.state === 'on')) {
        u.state = 'on'; u.pm = u.pref = u.pnom * 0.05; u.psec = 0; u.pset = u.pnom * s.ty.pminPct;
        bus.live = true; bus.f = CFG.f0; bus.V = s.vset;
        this.dirty = true; this.fx('unitSync', s);
        this.addLog('Режим', 'info', s.name + ' ' + u.name + ': пуск с нуля' + (s.ty.blackStart ? '' : ' от ДГ станции') + ', агрегат подал напряжение на ' + bus.name + '. Собственные нужды переведены на свой агрегат.');
      } else { u.state = 'off'; this.addLog('Режим', 'warn', s.name + ' ' + u.name + ': синхронизация невозможна — нет напряжения.'); }
      return;
    }
    // синхронизатор подгоняет частоту агрегата под частоту сети: включение возможно в рабочем диапазоне частот агрегата
    const fLo = s.ty.f81U[0] + 0.3, fHi = s.ty.f81O[0] - 0.3;
    if (bus.f < fLo || bus.f > fHi) {
      u.tLeft = 5; u.syncWait = true;
      if (!u.syncWarnT || this.t - u.syncWarnT > 30) { u.syncWarnT = this.t; this.addLog('Режим', 'warn', s.name + ' ' + u.name + ': синхронизация отложена — частота сети ' + bus.f.toFixed(2) + ' Гц вне диапазона агрегата ' + fLo.toFixed(1) + '–' + fHi.toFixed(1) + ' Гц. Восстановите частоту: отключите часть нагрузки или пустите агрегаты на других шинах.'); }
      return;
    }
    u.syncWait = false;
    u.state = 'on'; u.pm = u.pref = u.pnom * 0.05; u.psec = 0; u.pset = Math.max(u.pset, u.pnom * s.ty.pminPct);
    this.dirty = true; this.fx('unitSync', s);
    this.addLog('Режим', 'info', s.name + ' ' + u.name + ': включён в сеть (синхронизация), набор нагрузки до ' + u.pset.toFixed(u.pset < 10 ? 1 : 0) + ' МВт.');
  }

  /* ---------------- защиты и ПА по времени ---------------- */
  /* защиты потребителей по напряжению: ЗНН (минимальное) и ЗПН (максимальное) */
  uProt(l, b, dt) {
    const up = CFG.pa.uprot, V = b.V, kv = (V * b.kv).toFixed(1) + ' кВ (' + Math.round(V * 100) + ' %)';
    if (!l.blocks.some(k => k.on)) { for (const k of ['ulo1', 'ulo2', 'ulo3', 'uhi1', 'uhi2']) l.tm[k] = 0; return; }
    const off = (all, reason) => { let mw = 0; for (const k of l.blocks) if (k.on && (all || k.role !== 'I')) { k.on = false; k.reason = reason; k.tm = 0; mw += k.frac * l.P0; } if (mw > 0) this.fx('shed', l); return mw; };
    const done = (mw, txt) => { if (mw < 0.05) return; this.updServed(l); this.dirty = true; this.addLog('РЗ', 'alarm', l.name + ': ' + txt + ' U=' + kv + ', отключено ' + mw.toFixed(0) + ' МВт. Включение — после восстановления напряжения, по команде диспетчера.'); };
    if (this.tmr(l, 'ulo3', V < up.lo3.u, dt, up.lo3.t)) done(off(true, 'ЗНН'), 'ЗНН III ст. (почти нет напряжения) — отключены все фидеры, I категория перешла на резервное питание.');
    else if (this.tmr(l, 'ulo2', V < up.lo2.u, dt, up.lo2.t)) done(off(false, 'ЗНН'), 'ЗНН II ст. (глубокое снижение) — отключена нагрузка II–III категории.');
    else if (V < up.lo1.u) {
      l.tm.ulo1 = (l.tm.ulo1 || 0) + dt;
      if (l.tm.ulo1 >= up.lo1.t) { l.tm.ulo1 = 0; done(this.shedLoad(l, up.lo1.step, 'ЗНН'), 'ЗНН I ст. (длительное снижение напряжения) — отключена ступень ' + up.lo1.step * 100 + ' %.'); }
    } else l.tm.ulo1 = 0;
    if (this.tmr(l, 'uhi2', V > up.hi2.u, dt, up.hi2.t)) done(off(true, 'ЗПН'), 'ЗПН II ст. (опасное повышение напряжения) — отключены все фидеры.');
    else if (this.tmr(l, 'uhi1', V > up.hi1.u, dt, up.hi1.t)) done(this.shedLoad(l, up.hi1.step, 'ЗПН'), 'ЗПН I ст. (повышение напряжения) — отключена половина нагрузки II–III категории.');
  }
  tmr(obj, key, cond, dt, tset) { // таймер срабатывания
    if (cond) { obj.tm[key] = (obj.tm[key] || 0) + dt; if (obj.tm[key] >= tset) { obj.tm[key] = -1e9; return true; } }
    else if (obj.tm[key]) obj.tm[key] = 0;
    return false;
  }
  protections(dt) {
    const pa = CFG.pa;
    // частотные защиты агрегатов, ВИЭ, АОПЧ
    for (const s of this.stations) {
      const b = this.buses[s.bi]; if (!b.live) continue;
      const f = b.f;
      if (s.ty.sync) {
        for (const u of s.units) {
          if (u.state !== 'on') continue;
          if (this.tmr(u, 'f81U', f < s.ty.f81U[0], dt, s.ty.f81U[1])) this.tripUnit(s, u, '81U: f=' + f.toFixed(2) + ' Гц');
          else if (this.tmr(u, 'f81O', f > s.ty.f81O[0], dt, s.ty.f81O[1])) this.tripUnit(s, u, '81O: f=' + f.toFixed(2) + ' Гц');
        }
      } else if (s.state === 'on') {
        if (this.tmr(s, 'fv', f < CFG.vre.fTripLo || f > CFG.vre.fTripHi, dt, 0.2)) this.tripVRE(s, 'защита по частоте f=' + f.toFixed(2) + ' Гц');
      }
    }
    for (const isl of this.islands) {
      if (!isl.live) continue;
      const set = new Set(isl.buses);
      const po = this.paObj(isl);
      if (this.flags.aopch) pa.aopch.forEach((st, k) => {
        if (this.tmr(po, 'aopch' + k, isl.f > st.f, dt, st.t)) {
          const npp = this.stations.find(s => s.type === 'NPP' && set.has(s.bi));
          if (st.act === 'IRT') {
            if (npp) { this.addLog('ПА', 'alarm', 'АОПЧ ' + st.f + ' Гц: ИРТ ' + npp.name + ' на 30 %.'); for (const u of npp.units) if (u.state === 'on') { u.pset = Math.max(u.pnom * npp.ty.pminPct, u.pset - 0.3 * u.pnom); u.pref = Math.min(u.pref, u.pset); u.fast = 4; } }
          } else if (st.act === 'OG') {
            const on = npp ? npp.units.filter(u => u.state === 'on') : [];
            if (on.length > 1) { this.addLog('ПА', 'alarm', 'АОПЧ ' + st.f + ' Гц: ОГ ' + npp.name + ' ' + on[on.length - 1].name + '.'); this.tripUnit(npp, on[on.length - 1], 'ОГ от АОПЧ', true); }
            else { const g = this.stations.find(s => s.type === 'GTU' && set.has(s.bi)); if (g) { const u = g.units.filter(x => x.state === 'on').slice(0, 2); this.addLog('ПА', 'alarm', 'АОПЧ ' + st.f + ' Гц: отключение ' + u.length + ' ГТУ.'); u.forEach(x => this.tripUnit(g, x, 'АОПЧ')); } }
          } else {
            const v = this.stations.find(s => s.type === st.act && set.has(s.bi) && s.state === 'on');
            if (v) { this.addLog('ПА', 'alarm', 'АОПЧ ' + st.f + ' Гц: отключение ' + v.name + '.'); this.tripVRE(v, 'АОПЧ'); }
          }
          po.tm['aopch' + k] = 0;
        }
      });
      // ЧДА ГПЭС
      const c = this.paMap.chda;
      if (this.flags.chda && c) {
        const gs = this.stations[this.stIdx.get(c.station)];
        if (gs && set.has(gs.bi) && gs.units.some(u => u.state === 'on')) {
          const brs = c.open.map(id => this.branches[this.brIdx.get(id)]).filter(b => b && b.closed);
          if (brs.length && this.tmr(gs, 'chda', isl.f < pa.chda.f, dt, pa.chda.t)) { this.doCHDA(gs, brs, c); gs.tm.chda = 0; }
        }
      }
    }
    // АЧР-I, АЧР-II, ЧАПВ
    for (const l of this.loads) {
      const b = this.buses[l.bi]; if (!b.live) continue;
      const f = b.f;
      let ch = false, shedMW = 0, why = '';
      for (const blk of l.blocks) {
        if (blk.role !== 'achr') continue;
        blk.tm = blk.tm || 0;
        if (blk.on && this.flags.achr) {
          blk.t1 = f <= pa.achr1.f[blk.stage] ? (blk.t1 || 0) + dt : 0;
          blk.t2 = f <= pa.achr2.f ? (blk.t2 || 0) + dt : 0;
          if (blk.t1 >= pa.achr1.t) { blk.on = false; blk.reason = 'АЧР-I'; ch = true; shedMW += blk.frac * l.P0; why = 'АЧР-I оч.' + (blk.stage + 1) + ' (' + pa.achr1.f[blk.stage] + ' Гц)'; this.achrLog(blk, l, 'I'); }
          else if (blk.t2 >= pa.achr2.t[blk.stage]) { blk.on = false; blk.reason = 'АЧР-II'; ch = true; shedMW += blk.frac * l.P0; this.achrLog(blk, l, 'II'); }
          blk.tc = 0;
        } else if (!blk.on && (blk.reason === 'АЧР-I' || blk.reason === 'АЧР-II') && this.flags.chapv) {
          blk.tc = f >= pa.chapv.f ? (blk.tc || 0) + dt : 0;
          if (blk.tc >= pa.chapv.t[blk.stage]) { blk.on = true; blk.reason = ''; blk.tc = 0; blk.t1 = blk.t2 = 0; ch = true; this.chapvLog(blk, l); }
        }
      }
      if (ch) { this.updServed(l); this.dirty = true; }
    }
    this.flushAchrLog();
    // потеря напряжения: отключение фидеров нагрузки (ЗМН) — включение потом по команде диспетчера ступенями
    for (const l of this.loads) {
      if (l.unfed) continue;
      if (this.tmr(l, 'dead', !this.buses[l.bi].live, dt, CFG.deadTrip)) {
        let mw = 0; for (const k of l.blocks) if (k.on) { k.on = false; k.reason = 'нет U'; mw += k.frac * l.P0; }
        this.updServed(l); l.tm.dead = 0;
        if (mw > 0) this.addLog('РЗ', 'warn', l.name + ': потеря напряжения — фидеры отключены ЗМН (' + mw.toFixed(0) + ' МВт). Включение — по команде диспетчера.');
      }
    }
    // АОСН (на шине ВН питающей ПС), ЗМН
    for (const l of this.loads) {
      const b = this.buses[l.bi]; if (!b.live) continue;
      const tr = this.branches.find(x => x.kind === 'trafo' && x.t === l.bi && x.closed);
      const hv = tr ? this.buses[tr.f] : b;
      if (this.flags.aosn) {
        l.tm.aosnN = l.tm.aosnN || 0;
        const tset = l.tm.aosnN ? pa.aosn.tRepeat : pa.aosn.t;
        if (hv.V < pa.aosn.u && l.tm.aosnN < pa.aosn.maxSteps) {
          if (this.tmr(l, 'aosn', true, dt, tset)) {
            const mw = this.shedLoad(l, pa.aosn.step, 'АОСН'); l.tm.aosnN++; l.tm.aosn = 0;
            this.addLog('ПА', 'alarm', 'АОСН ' + hv.name + ' (U=' + (hv.V * hv.kv).toFixed(1) + ' кВ): ' + l.name + ' ступень ' + l.tm.aosnN + ', отключено ' + mw.toFixed(0) + ' МВт.');
          }
        } else { l.tm.aosn = 0; if (hv.V > pa.aosn.u + 0.03) l.tm.aosnN = 0; }
      }
      if (this.flags.zmn && l.zmn && this.tmr(l, 'zmn', b.V < pa.zmn.u, dt, pa.zmn.t)) {
        let mw = 0; for (const k of l.blocks) if (k.role === 'zmn' && k.on) { k.on = false; k.reason = 'ЗМН'; mw += k.frac * l.P0; }
        if (mw) { this.updServed(l); this.dirty = true; this.addLog('РЗ', 'warn', l.name + ': ЗМН — отключено ' + mw.toFixed(0) + ' МВт двигательной нагрузки.'); }
        l.tm.zmn = 0;
      }
      if (this.flags.uprot !== false) this.uProt(l, b, dt);
    }
    // ветви: АОПО, ДЗ-III, нагрев, АОПН, РПН
    const th = CFG.thermal;
    for (const br of this.branches) {
      if (!br.closed) { if (br.kind === 'line') br.temp += (th.Tamb - br.temp) * dt / th.tau; continue; }
      if (!this.buses[br.f].live) continue;
      const L = br.load;
      if (br.kind === 'line') {
        const Tss = th.Tamb + (th.Tdop - th.Tamb) * L * L;
        br.temp += (Tss - br.temp) * dt / th.tau;
        if (!br.cable && br.temp > th.Tsag && Math.random() < (br.temp - th.Tsag) * th.pSag * dt) {
          this.addLog('Режим', 'alarm', br.name + ': провис провода при t=' + br.temp.toFixed(0) + ' °С, перекрытие на дерево.');
          this.applyFault({ kind: 'line', id: br.id }, '1ф', true, 'провис провода');
          continue;
        }
        // ДЗ III ступени — срабатывание по нагрузке
        if (br.kv >= 110 && !CFG.rz.dz3.loadBlock) {
          let inZone = false;
          for (let e = 0; e < 2; e++) {
            const P = br.P[e], Q = br.Q[e]; if (P <= 0) continue;
            const v = this.buses[e ? br.t : br.f].V, s = Math.hypot(P, Q) / br.Sdop;
            if (s < 0.3) continue;
            const z = v * v / s, phi = Math.atan2(Q, P) * 180 / Math.PI;
            if (z < CFG.rz.dz3.reach * Math.cos((phi - CFG.rz.dz3.angle) * Math.PI / 180)) inZone = true;
          }
          if (this.tmr(br, 'dz3', inZone, dt, CFG.rz.dz3.t)) { this.openBranch(br, 'ДЗ III ст. — сопротивление нагрузки в зоне', true); br.tm.dz3 = 0; continue; }
        }
      }
      // АОПО
      if (this.flags.aopo) {
        const a = CFG.pa.aopo;
        if (L > a.warn) { if (!br.tm.ovlWarn) { br.tm.ovlWarn = 1; this.addLog('Нарушение', 'warn', br.name + ': перегрузка ' + (L * 100).toFixed(0) + ' %.'); } }
        else if (L < a.warn - 0.03) br.tm.ovlWarn = 0;
        if (this.tmr(br, 'aopoA', L > a.act, dt, a.tAct)) { this.aopoUnload(br); br.tm.aopoA = 0; }
        if (this.tmr(br, 'aopoT', L > a.trip, dt, a.tTrip)) { this.openBranch(br, 'АОПО, ступень отключения', true); br.tm.aopoT = 0; continue; }
      }
      // РПН
      if (br.kind === 'trafo' && br.rpn && br.rpn.auto) {
        const lv = this.buses[br.t], r = br.rpn, db = r.step / 100 * 0.85;
        const err = lv.V - r.vset;
        const out = Math.abs(err) > db && lv.V > 0.5;
        // выдержки по уровням каскада: верхний уровень быстрее, нижний медленнее (типовое)
        const base = br.kvLv >= 110 ? 30 : br.kvLv >= 35 ? 60 : br.kv >= 110 ? 60 : 90;
        // ускоренный режим АРКТ: при большом отклонении (> 8 %) шаг каждые 5 с — успеть до защит потребителей по U
        const tset = Math.abs(err) > 0.08 ? 5 : br.tm.rpnStep ? base / 2 : base;
        if (this.tmr(br, 'rpn', out, dt, tset)) {
          const np = clamp(r.pos + (err < 0 ? -1 : 1), r.min, r.max);
          br.tm.rpn = 0;
          if (np !== r.pos) { this.setTap(br, np, 'АРКТ'); br.tm.rpnStep = 1; }
          else if (!br.tm.rpnEnd) { br.tm.rpnEnd = 1; this.addLog('Режим', 'warn', br.name + ': РПН в крайнем положении (' + r.pos + ').'); }
        }
        if (!out) { br.tm.rpnStep = 0; br.tm.rpnEnd = 0; }
      }
    }
    // АОПН 500 кВ
    if (this.flags.aopn) for (const b of this.buses) {
      if ((b.kv !== 500 && b.kv !== 220) || !b.live) continue; // 500 кВ — АОПН, 220 кВ — защита от повышения напряжения линий (1,2 Uном, 5 с)
      b.tm = b.tm || {};
      const hi = b.kv === 500 ? b.V * 500 > CFG.pa.aopn.kV500 : b.V > 1.2;
      if (this.tmr(b, 'aopn', hi, dt, b.kv === 500 ? CFG.pa.aopn.t : 5)) {
        const ls = this.branches.filter(x => x.kind === 'line' && x.closed && (x.f === b.i || x.t === b.i)).sort((a, c) => c.len - a.len);
        if (ls.length > 1) { this.addLog('ПА', 'alarm', (b.kv === 500 ? 'АОПН ' : 'Защита от повышения напряжения ') + b.name + ' (U=' + (b.V * b.kv).toFixed(0) + ' кВ): отключена ' + ls[0].name + '.'); this.openBranch(ls[0], 'АОПН', true); }
        b.tm.aopn = 0;
      }
    }
    // предупреждение по углу
    for (const isl of this.islands) {
      if (!isl.live) continue;
      const po = this.paObj(isl);
      if ((isl.maxAng || 0) > CFG.pa.alar.warnDeg) { if (!po.angWarn) { po.angWarn = 1; this.addLog('Режим', 'warn', 'Угол по сечению ' + isl.maxAng.toFixed(0) + '° — приближение к пределу статической устойчивости.'); } }
      else if ((isl.maxAng || 0) < CFG.pa.alar.warnDeg - 5) po.angWarn = 0;
    }
  }
  paObj(isl) { const k = Math.min(...isl.buses); this._po = this._po || {}; return this._po[k] = this._po[k] || { tm: {} }; }
  achrLog(blk, l, kind) { (this._achr = this._achr || {})[kind + blk.stage] = this._achr[kind + blk.stage] || { kind, stage: blk.stage, mw: 0, n: 0 }; this._achr[kind + blk.stage].mw += blk.frac * l.P0; this._achr[kind + blk.stage].n++; }
  chapvLog(blk, l) { (this._chapv = this._chapv || {})[blk.stage] = (this._chapv[blk.stage] || 0) + blk.frac * l.P0; }
  flushAchrLog() {
    if (this._achr) {
      for (const k in this._achr) {
        const a = this._achr[k];
        const txt = a.kind === 'I' ? 'АЧР-I очередь ' + (a.stage + 1) + ' (' + CFG.pa.achr1.f[a.stage] + ' Гц, ' + CFG.pa.achr1.t + ' с)' : 'АЧР-II очередь ' + (a.stage + 1) + ' (' + CFG.pa.achr2.f + ' Гц, ' + CFG.pa.achr2.t[a.stage] + ' с)';
        this.addLog('ПА', 'alarm', txt + ': отключено ' + a.mw.toFixed(0) + ' МВт.');
      }
      this._achr = null;
    }
    if (this._chapv) {
      for (const k in this._chapv) this.addLog('ПА', 'info', 'ЧАПВ очередь ' + (+k + 1) + ': включено ' + this._chapv[k].toFixed(0) + ' МВт.');
      this._chapv = null;
    }
  }
  doCHDA(gs, brs, c) {
    this.addLog('ПА', 'alarm', 'ЧДА ' + gs.name + ' (f < ' + CFG.pa.chda.f + ' Гц): выделение станции на сбалансированную нагрузку.');
    for (const b of brs) this.openBranch(b, 'ЧДА', true);
    const ld = this.loads[this.loads.findIndex(l => l.id === c.load)];
    if (ld) {
      const cap = gs.units.reduce((a, u) => a + (u.state === 'on' ? u.pnom : 0), 0) * 0.9;
      let mw = 0, guard = 20;
      while (ld.P0 * ld.served > cap && guard--) { const x = this.shedLoad(ld, 0.05, 'ЧДА'); if (!x) break; mw += x; }
      for (const sh of this.shunts) if (sh.on && sh.q > 0 && (sh.bi === ld.bi || sh.bi === gs.bi)) { sh.on = false; this.addLog('ПА', 'info', 'ЧДА: отключена ' + sh.name + '.'); }
      this.addLog('ПА', 'alarm', 'ЧДА: на ' + ld.name + ' отключено ' + mw.toFixed(0) + ' МВт. Остров: ' + cap.toFixed(0) + ' МВт генерации.');
    }
    for (const u of gs.units) if (u.state === 'on') { u.pset = u.pnom * 0.8; }
  }
  aopoUnload(br) {
    const isl = this.islands[this.buses[br.f].isl]; if (!isl || !isl.live) return;
    const base = this.solveIsland(isl); if (!base.ok) return;
    const flow = r => {
      const i = r.loc.get(br.f), j = r.loc.get(br.t), d = r.th[i] - r.th[j], a = br.a, c = Math.cos(d), s = Math.sin(d), Vi = r.V[i], Vj = r.V[j];
      const P = Vi * Vi * br.g / (a * a) - Vi * Vj / a * (br.g * c + br.b * s);
      const Q = -Vi * Vi * (br.b + br.bsh / 2) / (a * a) - Vi * Vj / a * (br.g * s - br.b * c);
      return Math.hypot(P, Q) * CFG.Sb;
    };
    const F0 = flow(base), need = (br.load - 1.0) * F0 / br.load + 2;
    const cands = [];
    const set = new Set(isl.buses);
    for (const l of this.loads) {
      if (!set.has(l.bi) || l.P0 * l.served < 2) continue;
      const r = this.solveIsland(isl, { load: new Map([[l.i, 10]]) }); if (!r.ok) continue;
      const sens = (F0 - flow(r)) / 10; if (sens > 0.15) cands.push({ kind: 'load', obj: l, sens });
    }
    for (const s of this.stations) {
      if (!set.has(s.bi)) continue;
      const P = s.ty.sync ? s.units.reduce((a, u) => a + (u.state === 'on' ? u.pm : 0), 0) : (s.state === 'on' ? s.P : 0);
      if (P < 10) continue;
      const r = this.solveIsland(isl, { gen: new Map([[s.i, -10]]) }); if (!r.ok) continue;
      const sens = (F0 - flow(r)) / 10; if (sens > 0.15) cands.push({ kind: 'gen', obj: s, sens, P });
    }
    cands.sort((a, b) => b.sens - a.sens);
    const c = cands[0];
    if (!c) { this.addLog('ПА', 'warn', 'АОПО ' + br.name + ': нет эффективных управляющих воздействий.'); return; }
    const dP = need / c.sens;
    if (c.kind === 'load') {
      const l = c.obj; const mw = this.shedLoad(l, dP / Math.max(1, l.P0), 'АОПО');
      this.addLog('ПА', 'alarm', 'АОПО ' + br.name + ' (' + (br.load * 100).toFixed(0) + ' %): ОН ' + l.name + ' ' + mw.toFixed(0) + ' МВт.');
    } else {
      const s = c.obj;
      if (s.ty.sync) {
        let left = dP;
        for (const u of s.units.filter(u => u.state === 'on')) { const d = Math.min(left, u.pset - u.pnom * s.ty.pminPct); if (d > 0) { u.pset -= d; u.fast = 5; left -= d; } }
        if (left > 5) { const u = s.units.filter(u => u.state === 'on').pop(); if (u) this.tripUnit(s, u, 'ОГ от АОПО'); }
      } else s.curtail = Math.max(0, Math.min(s.curtail, s.P) - dP);
      this.addLog('ПА', 'alarm', 'АОПО ' + br.name + ' (' + (br.load * 100).toFixed(0) + ' %): разгрузка ' + s.name + ' на ' + dP.toFixed(0) + ' МВт.');
    }
    this.dirty = true;
  }
  setTap(br, pos, src) {
    const r = br.rpn; if (!r) return;
    r.pos = clamp(pos, r.min, r.max);
    br.a = 1 + r.pos * r.step / 100; this.dirty = true;
    this.addLog(src === 'Диспетчер' ? 'Диспетчер' : 'РПН', 'info', br.name + ': РПН → положение ' + (r.pos > 0 ? '+' : '') + r.pos + ' (' + src + ').');
  }

  /* ---------------- оценка ---------------- */
  scoreStep(dt) {
    const sc = this.score, pen = sc.pen;
    const main = this.mainIsland();
    let normal = true;
    if (main) {
      const dfa = Math.abs(main.f - CFG.f0);
      if (dfa > 0.2) { pen.f += dt; normal = false; }
      if (dfa > 0.4) pen.f += 4 * dt;
      this.viol('f2', dfa > 0.2, () => 'Частота вне ±0,2 Гц (f=' + main.f.toFixed(2) + ' Гц)', 'ГОСТ 32144-2013, нормально допустимое отклонение частоты');
      this.viol('f4', dfa > 0.4, () => 'Частота вне ±0,4 Гц (f=' + main.f.toFixed(2) + ' Гц)', 'ГОСТ 32144-2013, предельно допустимое отклонение частоты');
      // сообщение диспетчеру о выходе частоты за нормы (не чаще раза в 2 мин на уровень)
      const lvl = dfa > 0.4 ? 2 : dfa > 0.2 ? 1 : 0; this._fMsg = this._fMsg || { t1: -1e9, t2: -1e9 };
      if (lvl === 2 && this.t - this._fMsg.t2 > 120) { this._fMsg.t2 = this._fMsg.t1 = this.t; this.addLog('Нарушение', 'alarm', 'Частота ' + main.f.toFixed(2) + ' Гц — вне предельно допустимых ±0,4 Гц. ' + (main.f < CFG.f0 ? 'Загрузите агрегаты, пустите резерв.' : 'Разгрузите или остановите агрегаты.')); }
      else if (lvl === 1 && this.t - this._fMsg.t1 > 300) { this._fMsg.t1 = this.t; this.addLog('Нарушение', 'warn', 'Частота ' + main.f.toFixed(2) + ' Гц — вне нормально допустимых ±0,2 Гц. ' + (main.f < CFG.f0 ? 'Нужна загрузка генерации.' : 'Нужна разгрузка генерации.')); }
    }
    for (const b of this.buses) {
      if (!b.live || b.kv < 35) continue;
      const kv = b.V * b.kv, hi = kv > CFG.Unr[b.kv], lo = b.V < CFG.Umin;
      if (hi || lo) { pen.u += 0.2 * dt; normal = false; }
      this.viol('u' + b.i, hi || lo, () => b.name + ': U=' + kv.toFixed(1) + ' кВ ' + (hi ? '> Uнр ' + CFG.Unr[b.kv] : '< ' + (CFG.Umin * b.kv).toFixed(0)) + ' кВ', hi ? 'ГОСТ 721 / ПУЭ РК — наибольшее рабочее напряжение' : 'ЭСП РК — допустимые уровни напряжения');
    }
    for (const br of this.branches) {
      const o = br.closed && br.load > 1.0;
      if (o) { pen.ovl += 0.5 * dt; normal = false; }
      this.viol('o' + br.id, o, () => br.name + ': перегрузка ' + (br.load * 100).toFixed(0) + ' %', br.kind === 'line' ? 'ПУЭ РК — длительно допустимый ток провода' : 'ПТЭ РК — допустимые перегрузки трансформаторов');
    }
    let ens = 0;
    for (const l of this.loads) {
      const live = this.buses[l.bi].live;
      let lostW = 0, lost = 0;
      if (l.unfed) continue;
      for (const b of l.blocks) if (!b.on || !live) { const w = b.cat === 1 ? 3 : b.cat === 2 ? 2 : 1; lostW += b.frac * w; lost += b.frac; }
      ens += lost * l.P0;
      pen.ens += lostW * l.P0 * dt / 3600 * 0.5;
      if (lost > 0.001) normal = false;
      const black = !live || l.served < 0.1;
      if ((l.type === 'city' || l.type === 'plant') && !l.unfed) {
        if (black && !l.wasBlack) { l.wasBlack = true; l.blackT = this.t; pen.blackout += 100; this.addLog('Нарушение', 'alarm', 'Погашение потребителя: ' + l.name + '. Штраф −100.'); }
        if (!black && l.wasBlack) {
          l.wasBlack = false;
          const dur = this.t - l.blackT;
          if (dur < 900) { sc.bonus += 30; this.addLog('Режим', 'info', 'Электроснабжение ' + l.name + ' восстановлено за ' + Math.round(dur / 60) + ' мин. Бонус +30.'); }
          else this.addLog('Режим', 'info', 'Электроснабжение ' + l.name + ' восстановлено.');
        }
      }
    }
    this.viol('ens', ens > 1, () => 'Недоотпуск: отключено ' + ens.toFixed(0) + ' МВт', 'ЭСП РК — надёжность электроснабжения потребителей');
    sc.ensMWh += ens * dt / 3600;
    sc.ensNow = ens;
    if (normal) sc.normalTime += dt;
    sc.value = Math.max(0, CFG.score.start - pen.f - pen.u - pen.ovl - pen.ens - pen.blackout + sc.bonus);
  }
  viol(key, on, text, ref) {
    const a = this.violActive[key];
    if (on && !a) { const v = { key, text: text(), ref, t0: this.clock, t1: null }; this.violActive[key] = v; this.score.viol.push(v); if (this.score.viol.length > 400) this.score.viol.shift(); }
    else if (!on && a) { a.t1 = this.clock; delete this.violActive[key]; }
  }
  mainIsland() {
    let best = null;
    for (const isl of this.islands) if (isl.live && (!best || isl.HS > best.HS)) best = isl;
    return best;
  }

  /* ---------------- тренды ---------------- */
  sampleTrend() {
    const tr = this.trend;
    if (this.t - tr.lastFast < 0.2 - 1e-9) return;
    tr.lastFast = this.t;
    const m = this.mainIsland();
    let Pg = 0, Pl = 0;
    const byType = { NPP: 0, TPP: 0, HPP: 0, GTU: 0, GPP: 0, DG: 0, WIND: 0, PV: 0 };
    for (const s of this.stations) { const p = s.ty.sync ? s.units.reduce((a, u) => a + ((u.state === 'on' || u.state === 'stopping') ? u.pm : 0), 0) : (s.state === 'on' ? s.P : 0); Pg += p; byType[s.type] = (byType[s.type] || 0) + p; }
    for (const l of this.loads) Pl += l.P;
    const pt = { t: this.clock, f: m ? m.f : 0, Pg, Pl, ...byType, V: this.trendBuses ? this.trendBuses.map(i => this.buses[i].V * 100) : [] };
    tr.fast.push(pt); if (tr.fast.length > 3000) tr.fast.shift();
    if (this.t - tr.lastSlow >= 2) { tr.lastSlow = this.t; tr.slow.push(pt); if (tr.slow.length > 1800) tr.slow.shift(); }
  }

  /* ---------------- сводка ---------------- */
  summary() {
    let Pg = 0, Pl = 0, res = 0, Pd = 0;
    for (const s of this.stations) {
      if (s.ty.sync) for (const u of s.units) { if (u.state === 'on') { Pg += u.pm; res += Math.max(0, u.pnom - u.pm); } }
      else if (s.state === 'on') Pg += s.P;
    }
    const iso = new Set();
    for (const l of this.loads) { if (l.unfed) { iso.add(l.bi); continue; } Pl += l.P; Pd += l.P0; }
    // реактивная составляющая: генерация станций, потребление нагрузки, компенсация (БСК +, ШР −)
    let Qg = 0, Ql = 0, Qc = 0;
    for (const s of this.stations) if (this.buses[s.bi].live) Qg += s.Q || 0;
    for (const l of this.loads) if (!l.unfed && this.buses[l.bi].live) Ql += l.Q || 0;
    for (const sh of this.shunts) if (sh.on && this.buses[sh.bi].live) { const V = this.buses[sh.bi].V || 1; Qc += sh.q * V * V; }
    const m = this.mainIsland();
    return { Pg, Pl, Pd, res, Qg, Ql, Qc, Ploss: Math.max(0, Pg - Pl), Qnet: Qg + Qc - Ql, f: m ? m.f : 0, rocof: m ? m.rocof : 0, islands: this.islands.filter(i => i.live).length, dead: this.buses.filter(b => !b.live && !iso.has(b.i)).length };
  }

  repair(kind, id) {
    if (kind === 'bus') { const b = this.buses[this.bIdx.get(id)]; if (b.faulted) { b.faulted = false; this.addLog('Диспетчер', 'info', b.name + ': повреждение устранено, шины готовы к включению.'); } }
    else { const br = this.branches[this.brIdx.get(id)]; if (br.fault) { br.fault = null; br.temp = Math.min(br.temp, 40); this.addLog('Диспетчер', 'info', br.name + ': повреждение устранено, готов к включению.'); } }
  }
  toggleShunt(sh) { sh.on = !sh.on; this.dirty = true; this.fx(sh.on ? 'brClose' : 'brOpen', sh); this.addLog('Диспетчер', 'info', sh.name + (sh.on ? ': включён.' : ': отключён.')); }
  falseTrip(br) { this.addLog('Инструктор', 'warn', br.name + ': ложное срабатывание защиты.'); this.openBranch(br, 'ложное срабатывание РЗ', true); this.planAPV(br, '3ф'); }
  windDrop() { this.wx.windOverride = { v: 0.05, tau: 15, until: this.t + 900 }; this.addLog('Инструктор', 'warn', 'Сброс ветра: скорость ветра падает ниже рабочей на 15 мин.'); }
  cloudFront() { this.wx.cloudOverride = { v: 0.2, until: this.t + 600 }; this.wx.cloud = 0.2; this.addLog('Инструктор', 'warn', 'Облачный фронт над СЭС на 10 мин.'); }
  setFlag(k, v) { this.flags[k] = v; this.addLog('Диспетчер', 'info', ({ arcm: 'АРЧМ', dar: 'ДАР', achr: 'АЧР', chapv: 'ЧАПВ', aosn: 'АОСН', aopo: 'АОПО', lapnu: 'ЛАПНУ', alar: 'АЛАР', chda: 'ЧДА', aopch: 'АОПЧ', aopn: 'АОПН', zmn: 'ЗМН', uprot: 'Защиты потребителей по U' }[k] || k) + (v ? ' введена в работу.' : ' выведена из работы.')); }

  selfTest() {
    const m = this.mainIsland();
    let maxL = 0, ok = true, maxLn = '';
    for (const br of this.branches) if (br.load > maxL) { maxL = br.load; maxLn = br.name; }
    for (const b of this.buses) if (b.live && b.kv >= 35 && (b.V * b.kv > CFG.Unr[b.kv] || b.V < CFG.Umin)) ok = false;
    const isl = this.islands.find(i => i.live);
    this.addLog('Режим', ok ? 'info' : 'warn', 'Самопроверка. Базовый режим: расчёт сошёлся, f = ' + (m ? m.f.toFixed(2) : '—') + ' Гц, max загрузка ' + (maxL * 100).toFixed(0) + ' % (' + maxLn + '), U ' + (ok ? 'в пределах' : 'ВНЕ пределов') + '.');
    this.selfTestResult = { ok, maxL, f: m ? m.f : 0 };
  }
}

if (typeof module !== 'undefined') module.exports = { CFG, defaultModel, Sim, fmtTime, fmtDur };
