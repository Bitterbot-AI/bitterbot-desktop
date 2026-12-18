import wordmark from "./assets/soapbox-wordmark.png";

/** Preserve the original brand colours and contrast in either app theme. */
export function SoapboxLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-[#f5f5f7] px-2 py-1">
      <img
        src={wordmark}
        alt={compact ? "" : "Soapbox"}
        width={1575}
        height={355}
        className={compact ? "h-auto w-24" : "h-auto w-40 sm:w-48"}
        draggable={false}
      />
    </span>
  );
}
