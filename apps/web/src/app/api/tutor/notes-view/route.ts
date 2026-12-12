import { auth } from '@/lib/auth/server';
import { getUserRuntime } from '@/server/user-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user?.id) {
    return new Response('Unauthorized', { status: 401 });
  }

  const url = new URL(request.url);
  const sessionId = url.searchParams.get('sessionId');
  const notesId = url.searchParams.get('notesId') ?? undefined;
  const download = url.searchParams.get('download') === '1';

  if (!sessionId) {
    return new Response('Missing sessionId', { status: 400 });
  }

  try {
    const rt = await getUserRuntime({
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    });
    const { html, title } = await rt.getNoteHtml(sessionId, notesId);
    const printableHtml = download
      ? html
      : html.replace('</body>', '<script>window.addEventListener("load", () => setTimeout(() => window.print(), 250));</script></body>');
    const safeName = (title || 'DoodleClass-Notes').replace(/[^\w\s-]/g, '').trim() || 'DoodleClass-Notes';
    return new Response(printableHtml, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        ...(download ? { 'Content-Disposition': `attachment; filename="${safeName}.html"` } : {}),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Notes not found.';
    return new Response(message, { status: 404 });
  }
}
