import nodemailer   from 'nodemailer';
import { Debt }     from '@/lib/models/Debt';
import { Activity } from '@/lib/models/Activity';
import { Settings } from '@/lib/models/Settings';
import { buildBackup } from '@/lib/backup';

// ── Backup diário por e-mail ─────────────────────────────────────────────
// Requer na Vercel: BACKUP_EMAIL (Gmail que envia/recebe) e BACKUP_EMAIL_PASS (senha de app).
// Opcional: BACKUP_EMAIL_TO (destinatário diferente do remetente).
// Sem as variáveis, não faz nada. Falhas nunca interrompem o scheduler.
export async function sendDailyBackup() {
  const user = process.env.BACKUP_EMAIL;
  const pass = process.env.BACKUP_EMAIL_PASS;
  if (!user || !pass) return { skipped: 'BACKUP_EMAIL/BACKUP_EMAIL_PASS não configurados' };

  // Todos os tenants que têm algum dado
  const tenants = [...new Set([
    ...(await Debt.distinct('tenant')),
    ...(await Activity.distinct('tenant')),
    ...(await Settings.distinct('tenant')),
  ])].sort();

  const date = new Date().toISOString().slice(0, 10);
  const attachments = [];
  const lines = [];
  for (const t of tenants) {
    const b = await buildBackup(t);
    attachments.push({
      filename:    `debtflow-backup-${t}-${date}.json`,
      content:     JSON.stringify(b, null, 2),
      contentType: 'application/json',
    });
    lines.push(`• ${t}: ${b.debts.length} dívidas, ${b.activity.length} atividades`);
  }

  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user, pass: pass.replace(/\s/g, '') } });
  const [y, m, d] = date.split('-');
  await transporter.sendMail({
    from:    `DebtFlow Backup <${user}>`,
    to:      process.env.BACKUP_EMAIL_TO || user,
    subject: `Backup DebtFlow – ${d}/${m}/${y}`,
    text:    `Backup automático diário do DebtFlow.\n\n${lines.join('\n')}\n\nPara restaurar: entre no usuário, vá em Configurações → Dados do Sistema → Recuperar Backup e selecione o arquivo correspondente.`,
    attachments,
  });
  return { sent: tenants.length };
}
