import { useState, useEffect, useRef } from "react";
import type { CircleMessage } from "../../stores/circles-store";
import { useGatewayStore } from "../../stores/gateway-store";

const PAGE = 40;
export function useHistorySearch(circleId: string, input: string, threadRoot?: string | null) {
  const query = input.trim();
  const [rows, setRows] = useState<CircleMessage[]>([]);
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState("");
  const generation = useRef(0);
  const pending = useRef(false);
  async function page(previous: CircleMessage[], token: number) {
    if (pending.current || generation.current !== token) return 0;
    pending.current = true;
    setStatus("Searching…");
    const cursor = previous[0];
    try {
      const result = await useGatewayStore
        .getState()
        .request<{ messages: CircleMessage[]; searched?: boolean; threaded?: boolean }>(
          "circles.messages",
          {
            circleId,
            ...(threadRoot ? { threadRoot } : { query }),
            limit: PAGE,
            ...(cursor ? { before: cursor.createdAt, beforeId: cursor.messageId } : {}),
          },
        );
      if (generation.current !== token) return 0;
      if (threadRoot ? !result.threaded : !result.searched) {
        setStatus("Update your gateway to search all messages.");
        return 0;
      }
      setRows([...result.messages.toReversed(), ...previous]);
      setMore(result.messages.length === PAGE);
      setStatus("");
      return result.messages.length;
    } catch {
      if (generation.current === token) setStatus("Search failed. Try again.");
      return 0;
    } finally {
      if (generation.current === token) pending.current = false;
    }
  }
  useEffect(() => {
    const token = ++generation.current;
    pending.current = false;
    setRows([]);
    setMore(false);
    setStatus("");
    if (!query && !threadRoot) return;
    setStatus("Searching…");
    const timer = setTimeout(() => void page([], token), 220);
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [query, circleId, threadRoot]);
  return { rows, more, status, load: () => page(rows, generation.current) };
}
