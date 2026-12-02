// Regras de consumo, alerta e rateio. Sem dependência de tela: dá para testar isolado.

export const TIPOS = {
  agua: { nome: 'Água', unidade: 'm³' },
  energia: { nome: 'Energia', unidade: 'kWh' },
};

const DIA = 86400000;
export const dias = (a, b) => Math.max(0, (new Date(b) - new Date(a)) / DIA);

/**
 * Consumo entre duas leituras de um medidor.
 * - normal: atual - anterior (null se a atual for menor: leitura inconsistente)
 * - virada: o relógio passou do máximo (ex.: 999999 → 000012)
 * - troca: hidrômetro novo; a leitura vira a nova base e o consumo do intervalo fica 0
 */
export function consumoEntre(anterior, atual, ocorrencia = 'normal', digitos = 6) {
  const a = Number(anterior), v = Number(atual);
  if (ocorrencia === 'troca') return 0;
  if (v >= a) return +(v - a).toFixed(4);
  if (ocorrencia === 'virada') return +((10 ** (Number(digitos) || 6) - a) + v).toFixed(4);
  return null;
}

/**
 * Sequência de leituras de um medidor com anterior, consumo e consumo/dia calculados.
 * `leituras` pode vir em qualquer ordem; só as deste medidor são consideradas.
 */
export function serie(medidor, leituras) {
  const ls = leituras.filter((l) => l.medidor === medidor.codigo).sort((a, b) => a.lido_em.localeCompare(b.lido_em));
  let base = Number(medidor.leitura_inicial) || 0;
  let baseData = medidor.criado_em || null;
  return ls.map((l) => {
    const consumo = consumoEntre(base, l.valor, l.ocorrencia, medidor.digitos);
    const d = baseData ? dias(baseData, l.lido_em) : null;
    const item = { ...l, anterior: base, consumo, dias: d, porDia: consumo !== null && d >= 0.5 ? consumo / d : null };
    base = Number(l.valor); baseData = l.lido_em;
    return item;
  });
}

/** Média de consumo/dia das últimas leituras válidas (null se histórico curto). */
export function mediaPorDia(itens, n = 6) {
  const v = itens.filter((i) => i.porDia !== null && i.ocorrencia !== 'troca').slice(-n).map((i) => i.porDia);
  if (v.length < 2) return null;
  return v.reduce((s, x) => s + x, 0) / v.length;
}

/**
 * Avalia uma leitura nova antes de enviar.
 * Retorna { nivel: 'ok'|'aviso'|'menor', consumo, porDia, media, pct, msg }
 */
export function avaliar({ medidor, historico, valor, quando = new Date().toISOString(), ocorrencia = 'normal', limitePct = 50 }) {
  const itens = serie(medidor, historico);
  const ult = itens[itens.length - 1];
  const anterior = ult ? Number(ult.valor) : Number(medidor.leitura_inicial) || 0;
  const anteriorData = ult ? ult.lido_em : medidor.criado_em || null;
  const consumo = consumoEntre(anterior, valor, ocorrencia, medidor.digitos);
  const r = { anterior, anteriorData, consumo, nivel: 'ok', msg: '' };
  if (consumo === null) {
    return { ...r, nivel: 'menor', msg: 'A leitura é menor que a anterior.' };
  }
  if (ocorrencia !== 'normal') return r;
  const d = anteriorData ? dias(anteriorData, quando) : 0;
  const media = mediaPorDia(itens);
  if (media === null || d < 0.5) return { ...r, media };
  const porDia = consumo / d;
  const pct = media > 0 ? ((porDia - media) / media) * 100 : (porDia > 0 ? 100 : 0);
  if (Math.abs(pct) >= limitePct) {
    return {
      ...r, porDia, media, pct, nivel: 'aviso',
      msg: `Consumo por dia ${pct > 0 ? 'acima' : 'abaixo'} da média recente (${Math.round(Math.abs(pct))}% ${pct > 0 ? 'a mais' : 'a menos'}).`,
    };
  }
  return { ...r, porDia, media, pct };
}

export const chaveMes = (iso) => String(iso).slice(0, 7);

/** Converte ISO (UTC) para o mês local de quem está vendo. */
export function mesLocal(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Rateio de um mês: consumo de cada medidor somado por loja, com % do total.
 * O consumo de uma leitura conta no mês em que ela foi feita.
 */
export function rateio(medidores, leituras, mes, tipo = 'agua') {
  const ms = medidores.filter((m) => (m.tipo || 'agua') === tipo);
  const porMedidor = [];
  const inconsistentes = [];
  for (const m of ms) {
    const it = serie(m, leituras).filter((i) => mesLocal(i.lido_em) === mes);
    if (!it.length) continue;
    const c = it.reduce((s, i) => s + (i.consumo || 0), 0);
    it.filter((i) => i.consumo === null).forEach((i) => inconsistentes.push(i));
    porMedidor.push({ medidor: m, consumo: +c.toFixed(4), leituras: it, inicio: it[0].anterior, fim: Number(it[it.length - 1].valor) });
  }
  const lojas = {};
  for (const p of porMedidor) {
    const k = p.medidor.loja;
    (lojas[k] = lojas[k] || { loja: k, consumo: 0, medidores: [] });
    lojas[k].consumo += p.consumo; lojas[k].medidores.push(p);
  }
  const total = Object.values(lojas).reduce((s, l) => s + l.consumo, 0);
  const linhas = Object.values(lojas)
    .map((l) => ({ ...l, consumo: +l.consumo.toFixed(4), pct: total ? l.consumo / total : 0 }))
    .sort((a, b) => b.consumo - a.consumo);
  const lidos = new Set(porMedidor.map((p) => p.medidor.codigo));
  const pendentes = ms.filter((m) => m.ativo !== false && !lidos.has(m.codigo));
  return { total: +total.toFixed(4), linhas, porMedidor, pendentes, inconsistentes };
}
