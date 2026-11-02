import { z } from 'zod';

/* Схема модели тренажёра (то, что хранится в grids.schema_data).
   Поля, нужные расчёту, проверяются строго; дополнительные поля интерфейса допускаются (looseObject),
   чтобы новые версии тренажёра не ломали сохранение. */
const id = z.string().min(1).max(80);
const name = z.string().max(200);
const coord = z.number().finite().min(-1e6).max(1e6);
const point = z.tuple([coord, coord]);
const pts = z.array(point).max(300).optional().nullable();

const Bus = z.looseObject({ id, name, kv: z.number().positive().max(1150), x: coord, y: coord, w: z.number().finite().min(0).max(2000).optional() });
const Line = z.looseObject({
  id, name, from: id, to: id,
  len: z.number().positive().max(10000),
  wire: z.string().max(60).nullable().optional(),
  par: z.number().int().min(1).max(50).optional(),
  open: z.boolean().optional(),
  pts,
});
const Trafo = z.looseObject({
  id, name, hv: id, lv: id,
  snom: z.number().positive().max(10000),
  uk: z.number().positive().max(50),
  rpn: z.looseObject({ min: z.number().int(), max: z.number().int(), step: z.number(), pos: z.number().int() }).nullable().optional(),
});
const Station = z.looseObject({
  id, name,
  type: z.enum(['NPP', 'TPP', 'HPP', 'GTU', 'GPP', 'DG', 'WIND', 'PV']),
  bus: id,
  n: z.number().int().min(1).max(500),
  x: coord, y: coord,
  vset: z.number().min(0.8).max(1.2).optional(),
  unitP: z.number().positive().max(2000).optional(),
});
const Load = z.looseObject({
  id, name,
  type: z.enum(['city', 'plant', 'village']),
  bus: id.nullable(),
  ppeak: z.number().min(0).max(100000),
  x: coord, y: coord,
  feedPts: pts,
});
const Shunt = z.looseObject({ id, name, bus: id, q: z.number().finite().min(-5000).max(5000) });
const Substation = z.looseObject({ id, name, x: coord, y: coord, buses: z.array(id).max(10) });

export const GridModelSchema = z
  .looseObject({
    version: z.number().int().min(1).max(100).optional(),
    buses: z.array(Bus).max(5000),
    lines: z.array(Line).max(10000),
    trafos: z.array(Trafo).max(5000).default([]),
    stations: z.array(Station).max(2000),
    loads: z.array(Load).max(5000),
    shunts: z.array(Shunt).max(2000).default([]),
    substations: z.array(Substation).max(3000).default([]),
    pa: z.record(z.string(), z.unknown()).default({}),
  })
  .superRefine((m, ctx) => {
    // ссылочная целостность: всё, что ссылается на шину, должно ссылаться на существующую шину
    const ids = new Set<string>();
    m.buses.forEach((b, i) => {
      if (ids.has(b.id)) ctx.addIssue({ code: 'custom', path: ['buses', i, 'id'], message: 'повтор идентификатора шины' });
      ids.add(b.id);
    });
    const need = (v: string | null | undefined, path: (string | number)[]) => {
      if (v != null && !ids.has(v)) ctx.addIssue({ code: 'custom', path, message: `нет шины «${v}»` });
    };
    m.lines.forEach((l, i) => { need(l.from, ['lines', i, 'from']); need(l.to, ['lines', i, 'to']); });
    m.trafos.forEach((t, i) => { need(t.hv, ['trafos', i, 'hv']); need(t.lv, ['trafos', i, 'lv']); });
    m.stations.forEach((s, i) => need(s.bus, ['stations', i, 'bus']));
    m.loads.forEach((l, i) => need(l.bus, ['loads', i, 'bus']));
    m.shunts.forEach((s, i) => need(s.bus, ['shunts', i, 'bus']));
    m.substations.forEach((s, i) => s.buses.forEach((b, j) => need(b, ['substations', i, 'buses', j])));
  });

export type GridModel = z.infer<typeof GridModelSchema>;
