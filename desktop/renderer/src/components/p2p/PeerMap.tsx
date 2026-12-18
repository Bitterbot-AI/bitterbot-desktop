import { Network } from "lucide-react";

// One spoke per live connection, up to the number that fits at mobile size.
// Only direct connections are known. Never infer links between remote peers.
export function PeerMap({ connectedPeers }: { connectedPeers: number }) {
  const count = Math.min(connectedPeers, 16);
  return (
    <div
      className="relative grid size-32 shrink-0 place-items-center text-brand"
      aria-hidden="true"
    >
      <svg
        viewBox="-64 -64 128 128"
        className="absolute inset-0 size-full"
        fill="none"
        stroke="currentColor"
      >
        <circle r="58" strokeOpacity="0.2" strokeDasharray="1 4" />
        <circle r="44" strokeOpacity="0.15" />
        {Array.from({ length: count }, (_, index) => {
          const angle = (index / count) * 2 * Math.PI - Math.PI / 4;
          const x = Math.cos(angle) * 44;
          const y = Math.sin(angle) * 44;
          return (
            <g key={index}>
              <line x2={x} y2={y} strokeWidth="1.5" strokeOpacity="0.5" />
              <circle cx={x} cy={y} r="7" fill="currentColor" fillOpacity="0.12" stroke="none" />
              <circle
                cx={x}
                cy={y}
                r="4"
                fill="currentColor"
                className="stroke-card"
                strokeWidth="1.5"
              />
            </g>
          );
        })}
      </svg>
      <span className="relative grid size-9 place-items-center rounded-full bg-brand text-brand-foreground ring-4 ring-brand/15">
        <Network size={18} />
      </span>
      {connectedPeers > count && (
        <span className="absolute bottom-0 rounded-full bg-card px-2 text-xs">
          +{connectedPeers - count}
        </span>
      )}
    </div>
  );
}
