import { NextResponse }   from 'next/server';
import { connectDB }      from '@/lib/mongodb';
import { Activity }       from '@/lib/models/Activity';
import { restoreBackup }  from '@/lib/backup';

// POST /api/backup/restore — substitui os dados do tenant logado pelo conteúdo do backup
export async function POST(request) {
  await connectDB();
  const tenant = request.headers.get('x-tenant') || 'default';
  let data;
  try { data = await request.json(); }
  catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }); }

  try {
    const result = await restoreBackup(tenant, data);
    await Activity.create({
      tenant,
      text: `Backup restaurado: <strong>${result.debts}</strong> dívidas recuperadas${data.exportedAt ? ` (backup de ${new Date(data.exportedAt).toLocaleDateString('pt-BR')})` : ''}`,
      type: 'warning',
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
