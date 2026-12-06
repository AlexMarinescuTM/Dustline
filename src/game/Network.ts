// Thin WebSocket wrapper. Messages that arrive before the game view attaches are queued.
import type { ClientMsg, ServerMsg } from '../../shared/protocol';

export interface Welcome {
  id: string;
  killLimit: number;
}

export class Network {
  private handler: ((m: ServerMsg) => void) | null = null;
  private queue: ServerMsg[] = [];
  onClose: (() => void) | null = null;
  private closedByUs = false;

  private constructor(private ws: WebSocket) {
    ws.addEventListener('message', (e) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (this.handler) this.handler(msg);
      else if (this.queue.length < 2000) this.queue.push(msg);
    });
    ws.addEventListener('close', () => {
      if (!this.closedByUs) this.onClose?.();
    });
  }

  /** Connects and joins. `server` is an optional "host:port"; default is the page's own host. */
  static connect(name: string, server?: string): Promise<{ net: Network; welcome: Welcome }> {
    const secure = location.protocol === 'https:';
    let url: string;
    if (server && server.trim()) {
      const s = server.trim().replace(/\/+$/, '');
      url = /^wss?:\/\//.test(s) ? s : `${secure ? 'wss' : 'ws'}://${s}`;
      if (!/\/ws$/.test(url)) url += '/ws';
    } else {
      url = `${secure ? 'wss' : 'ws'}://${location.host}/ws`;
    }

    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        reject(new Error(`Invalid server address: ${url}`));
        return;
      }
      const net = new Network(ws);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Could not reach the game server (timed out). Is it running?'));
      }, 6000);
      const onError = () => {
        clearTimeout(timer);
        reject(new Error(`Could not connect to ${url}. Make sure the server is running ("npm run dev").`));
      };
      ws.addEventListener('error', onError);
      ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'join', name } satisfies ClientMsg)));
      net.handler = (m) => {
        if (m.t === 'welcome') {
          clearTimeout(timer);
          ws.removeEventListener('error', onError);
          net.handler = null;
          resolve({ net, welcome: { id: m.id, killLimit: m.killLimit } });
        } else if (m.t === 'full') {
          clearTimeout(timer);
          reject(new Error('Server is full (4 players max).'));
        }
      };
    });
  }

  setHandler(h: ((m: ServerMsg) => void) | null) {
    this.handler = h;
    if (h) {
      const q = this.queue;
      this.queue = [];
      for (const m of q) h(m);
    }
  }

  send(msg: ClientMsg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.closedByUs = true;
    this.ws.close();
  }
}
