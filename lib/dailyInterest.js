// ── Juros por dia (modo exclusivo por tenant) ────────────────────────────
// Funções puras — usadas no servidor (pagamento) e na interface (exibição).
// Regra: a partir do dia seguinte ao vencimento soma dailyFee por dia, sem limite.
// A parcela fica no lugar acumulando até ser quitada ou o restante ser ignorado.

const r2 = v => Math.round((Number(v) || 0) * 100) / 100;

export function dailyDaysLate(dueDate, refDate) {
  if (!dueDate || !refDate) return 0;
  const ms = new Date(refDate + 'T00:00:00Z') - new Date(dueDate + 'T00:00:00Z');
  return Math.max(0, Math.round(ms / 86400000));
}

// Situação da parcela numa data: dias de atraso, juros e quanto falta pagar
export function dailyStatus(debt, inst, refDate) {
  const fee     = Number(debt?.dailyFee) || 0;
  const days    = dailyDaysLate(inst.dueDate, refDate);
  const juros   = Math.max(0, r2(fee * days - (Number(inst.dailyWaived) || 0)));
  const already = r2(inst.partialPaid);
  const owed    = r2((Number(inst.value) || 0) + juros - already);
  return { fee, days, juros, already, owed };
}

// ── Adiantamento (valor pago acima de parcela + juros) ────────────────────
// mode: 'next'   → quita as próximas parcelas em sequência
//       'last'   → quita de trás para frente (dívida termina antes)
//       'spread' → divide igualmente entre as parcelas em aberto (prazo igual)
// Retorna o plano sem alterar nada: { changes: [{ idx, action:'paid'|'reduce', amount, newValue }], leftover }
export function planExcess(list, fromIdx, excess, mode = 'next') {
  const open = (list || [])
    .map((p, idx) => ({ p, idx }))
    .filter(({ p, idx }) => idx > fromIdx && !['paid', 'partial', 'skipped'].includes(p.status) && !p.isEntrada)
    .map(({ p, idx }) => ({ idx, remaining: r2((Number(p.value) || 0) - (Number(p.partialPaid) || 0)), value: Number(p.value) || 0 }))
    .filter(o => o.remaining > 0.009);

  let credit = r2(excess);
  const changes = [];
  const totalOpen = r2(open.reduce((s, o) => s + o.remaining, 0));

  if (mode === 'spread' && open.length && credit < totalOpen - 0.009) {
    // Divide igual; a última absorve o arredondamento
    const share = Math.floor((credit / open.length) * 100) / 100;
    open.forEach((o, k) => {
      const cut = k === open.length - 1 ? r2(credit - share * (open.length - 1)) : share;
      changes.push({ idx: o.idx, action: 'reduce', amount: cut, newValue: r2(o.value - cut) });
    });
    return { changes, leftover: 0 };
  }

  const order = mode === 'last' ? [...open].reverse() : open;
  for (const o of order) {
    if (credit <= 0.009) break;
    if (credit >= o.remaining - 0.009) {
      changes.push({ idx: o.idx, action: 'paid', amount: o.remaining, newValue: o.value });
      credit = r2(credit - o.remaining);
    } else {
      changes.push({ idx: o.idx, action: 'reduce', amount: credit, newValue: r2(o.value - credit) });
      credit = 0;
    }
  }
  return { changes, leftover: r2(Math.max(0, credit)) };
}

// Texto curto do plano, para o modal e o histórico
export function describeExcess(list, plan) {
  const num = i => list[i]?.number ?? i + 1;
  const paid = plan.changes.filter(c => c.action === 'paid').map(c => num(c.idx));
  const red  = plan.changes.filter(c => c.action === 'reduce');
  const parts = [];
  if (paid.length) {
    const sorted = [...paid].sort((a, b) => a - b);
    const contiguous = sorted.every((n, k) => k === 0 || n === sorted[k - 1] + 1);
    parts.push(paid.length === 1 ? `quita a parcela ${sorted[0]}`
      : contiguous ? `quita as parcelas ${sorted[0]} a ${sorted[sorted.length - 1]} (${paid.length})`
      : `quita ${paid.length} parcelas`);
  }
  if (red.length === 1) parts.push(`abate R$ ${red[0].amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} da parcela ${num(red[0].idx)}`);
  else if (red.length > 1) parts.push(`reduz ${red.length} parcelas em ~R$ ${red[0].amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} cada`);
  if (plan.leftover > 0.009) parts.push(`sobra R$ ${plan.leftover.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} sem parcela para abater`);
  return parts.join(' e ');
}
