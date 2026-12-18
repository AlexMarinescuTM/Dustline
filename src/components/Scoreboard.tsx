import { memo } from 'react';
import type { BotSkill } from '../../shared/constants';
import { hex } from './util';

interface Row {
  id: string;
  name: string;
  color: number;
  kills: number;
  deaths: number;
  bot: boolean;
  skill?: BotSkill;
  alive?: boolean;
}

interface Props {
  players: Row[];
  myId: string;
  embedded?: boolean;
}

/** Memoised: it redraws only when its rows change (the engine keeps the same array until they do). */
export const Scoreboard = memo(function Scoreboard({ players, myId, embedded }: Props) {
  const rows = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  return (
    <div className={embedded ? 'scoreboard embedded' : 'scoreboard'}>
      {!embedded && <div className="sb-title">FREE FOR ALL</div>}
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th className="name">SOLDIER</th>
            <th>K</th>
            <th>D</th>
            <th>K/D</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.id} className={p.id === myId ? 'me' : ''}>
              <td>{i + 1}</td>
              <td className="name">
                <i className="dot" style={{ background: hex(p.color) }} />
                {p.name}
                {p.bot && <span className={`tag ${p.skill ?? ''}`}>{p.skill ? `${p.skill.toUpperCase()} BOT` : 'BOT'}</span>}
                {p.id === myId && <span className="tag you">YOU</span>}
                {p.alive === false && <span className="tag dead">KIA</span>}
              </td>
              <td>{p.kills}</td>
              <td>{p.deaths}</td>
              <td>{(p.kills / Math.max(1, p.deaths)).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});
