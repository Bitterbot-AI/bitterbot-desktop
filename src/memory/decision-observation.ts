import { AsyncLocalStorage } from "node:async_hooks";

type Context = { agentId: string; sessionKey: string; uses: Map<string, string>; open: boolean };
const turns = new AsyncLocalStorage<Context>();

// Do not infer which tool answered a question from the last tool on the
// session. Parallel dispatch, retries or subagents must not cross-credit it.
export function recordDecisionUse(
  agentId: string,
  sessionKey: string,
  key: string,
  revision: string,
) {
  const turn = turns.getStore();
  if (
    turn?.open &&
    turn.agentId === agentId &&
    turn.sessionKey === sessionKey &&
    turn.uses.size < 2
  ) {
    if (turn.uses.has(key) && turn.uses.get(key) !== revision) {
      turn.open = false;
      turn.uses.clear();
      return;
    }
    turn.uses.set(key, revision);
  }
}

export async function observeDecisionUse(
  agentId: string,
  sessionKey: string,
  dispatch: () => Promise<unknown>,
) {
  const turn: Context = { agentId, sessionKey, uses: new Map(), open: true };
  try {
    await turns.run(turn, dispatch);
    if (turn.uses.size === 1) return turn.uses.entries().next().value;
  } finally {
    turn.open = false;
  }
  return undefined;
}
