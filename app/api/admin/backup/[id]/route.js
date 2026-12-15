import { NextResponse } from 'next/server';
import { connectDB }    from '@/lib/mongodb';
import { Tenant }       from '@/lib/models/Tenant';
import { buildBackup }  from '@/lib/backup';

// GET /api/admin/backup/[id] — baixa o backup completo de um tenant (somente master)
export async function GET(request, { params }) {
  if (request.headers.get('x-role') !== 'master') {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
  }
  await connectDB();
  const { id } = await params;
  const t = await Tenant.findById(id);
  if (!t) return NextResponse.json({ error: 'Tenant não encontrado' }, { status: 404 });

  const backup = await buildBackup(t.tenant);
  const date   = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(backup, null, 2), {
    headers: {
      'Content-Type':        'application/json',
      'Content-Disposition': `attachment; filename="debtflow-backup-${t.tenant}-${date}.json"`,
    },
  });
}
