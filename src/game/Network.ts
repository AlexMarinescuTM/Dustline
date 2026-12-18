// Thin WebSocket wrapper. Messages that arrive before the game view attaches are queued.
import type { BotSkill, MatchRules, PrimaryId } from '../../shared/constants';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';

export interface Welcome {
  id: string;
  killLimit: number;
}

export class Network {
  private handler: ((m: ServerMsg) => void) | null = null;
  private queue: ServerMsg[] = [];
  private closeHandler: (() => void) | null = null;
  private closed = false;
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
      this.closed = true;
      if (!this.closedByUs) this.closeHandler?.();
    });
  }

  /**
   * Called when the server drops the connection. If it already dropped before a handler was
   * attached (e.g. between joining and the game view mounting), the handler runs right away,
   * so the player is never left on a dead game screen.
   */
  get onClose() {
    return this.closeHandler;
  }
  set onClose(h: (() => void) | null) {
    this.closeHandler = h;
    if (h && this.closed && !this.closedByUs) h();
  }

  /**
   * Connects and joins. `server` is an optional "host:port"; default is the page's own host.
   * `bots` and `rules` are the bot list and match rules (length, kill limit) to ask for; the server
   * uses them only if nobody else is playing yet.
   */
  static connect(
    name: string,
    server?: string,
    bots?: BotSkill[],
    rules?: MatchRules,
    primary?: PrimaryId,
  ): Promise<{ net: Network; welcome: Welcome }> {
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
      ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'join', name, bots, rules, primary } satisfies ClientMsg)));
      net.handler = (m) => {
        if (m.t === 'welcome') {
          clearTimeout(timer);
          ws.removeEventListener('error', onError);
          net.handler = null;
          resolve({ net, welcome: { id: m.id, killLimit: m.killLimit } });
        } else if (m.t === 'full') {
          clearTimeout(timer);
          reject(new Error(m.max ? `Server is full (${m.max} players max).` : 'Server is full.'));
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
