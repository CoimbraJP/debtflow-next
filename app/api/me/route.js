import { NextResponse } from 'next/server';
import { connectDB }    from '@/lib/mongodb';
import { Tenant }       from '@/lib/models/Tenant';

export async function GET(request) {
  const role   = request.headers.get('x-role')   || 'admin';
  const tenant = request.headers.get('x-tenant') || 'default';

  const NAMES = { miguel: 'Miguel', loja: 'Loja' };

  // Modo de juros do tenant (percentual por padrão)
  let interestMode = 'percent';
  try {
    await connectDB();
    const t = await Tenant.findOne({ tenant }).lean();
    if (t?.interestMode === 'daily') interestMode = 'daily';
  } catch { /* mantém padrão */ }

  return NextResponse.json({
    role,
    tenant,
    name: role === 'master' ? 'Master' : (NAMES[tenant] || tenant),
    interestMode,
  });
}
