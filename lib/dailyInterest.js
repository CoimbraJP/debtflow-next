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
