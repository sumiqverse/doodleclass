import { auth } from '@/lib/auth/server';
import { getUserRuntime } from '@/server/user-runtime';
import type { TutorEvent } from '@living-canvas/protocol';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user?.id) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const runtimeInstance = await getUserRuntime({
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
  });

  const encoder = new TextEncoder();
  let cleanup: (() => void) | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: TutorEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          cleanup?.();
        }
      };

      runtimeInstance.listeners.add(send);
      controller.enqueue(encoder.encode(': connected\n\n'));

      const heartbeat = setInterval(() => {
        try { controller.enqueue(encoder.encode(': ping\n\n')); } catch { cleanup?.(); }
      }, 20_000);

      cleanup = () => {
        clearInterval(heartbeat);
        runtimeInstance.listeners.delete(send);
        try { controller.close(); } catch { /* already closed */ }
      };

      request.signal.addEventListener('abort', cleanup, { once: true });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
