export interface VerifiedSupabaseUser {
  uid: string;
  email: string | null;
}

export async function verifySupabaseAccessToken(
  authHeader: string | undefined
): Promise<VerifiedSupabaseUser> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new Error('Missing access token.');
  }

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const apiKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !apiKey) {
    throw new Error('Supabase Auth is not configured on the server.');
  }

  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!resp.ok) {
    throw new Error('Invalid or expired Supabase session.');
  }

  const user = (await resp.json()) as { id?: string; email?: string | null };
  if (typeof user?.id !== 'string' || !user.id.trim()) {
    throw new Error('Token subject is invalid.');
  }

  return {
    uid: user.id.trim(),
    email: typeof user.email === 'string' ? user.email : null,
  };
}
