import { Globe, LockKeyhole, Wallet, Cpu } from "lucide-react";
import { useId } from "react";

export type Contribution = "private" | "donate" | "sell";

export type OnboardingChoice = Contribution | "use";
export function ContributionChoices({
  choice,
  onChange,
  onboarding = false,
  disabled = false,
}: {
  disabled?: boolean;
} & (
  | { onboarding: true; choice: OnboardingChoice; onChange: (choice: OnboardingChoice) => void }
  | { onboarding?: false; choice: Contribution; onChange: (choice: Contribution) => void }
)) {
  const name = useId();
  const options = [
    {
      id: "private",
      icon: LockKeyhole,
      title: onboarding ? "Keep private" : "Selected peers",
      detail: onboarding
        ? "Skip sharing. You can decide later in Compute."
        : "Only people you approve can use this computer.",
    },
    ...(onboarding
      ? ([
          {
            id: "use",
            icon: Cpu,
            title: "Use donated compute",
            detail:
              "Use free community CPUs and GPUs. Choose what your agent may send, without sharing this computer.",
          },
        ] as const)
      : []),
    {
      id: "donate",
      icon: Globe,
      title: "Donate to the network",
      detail: "Add spare capacity to the free community pool. Anyone on the mesh can use it.",
    },
    {
      id: "sell",
      icon: Wallet,
      title: "Sell compute",
      detail: "Join a paid coordinator with an enrollment file. Test USDC only, no real earnings.",
    },
  ] as const;
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="font-medium text-sm">
        {onboarding
          ? "How would you like to use Soapbox? (Optional)"
          : "Who can use this computer?"}
      </legend>
      <div className={onboarding ? "grid gap-2 sm:grid-cols-2" : "grid gap-2 sm:grid-cols-3"}>
        {options.map(({ id, icon: Icon, title, detail }) => (
          <label
            key={id}
            className={
              "flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border p-3 text-sm focus-within:ring-2 focus-within:ring-brand " +
              (id === choice ? "border-brand bg-brand/5" : "border-border hover:bg-muted/30")
            }
          >
            <span className="flex items-center justify-between">
              <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
              <input
                type="radio"
                name={name}
                aria-label={title}
                aria-describedby={name + id}
                value={id}
                checked={choice === id}
                onChange={() => {
                  if (id !== "use") onChange(id);
                  else if (onboarding) (onChange as (choice: OnboardingChoice) => void)(id);
                }}
              />
            </span>
            <span className="font-medium">{title}</span>
            <span className="text-xs leading-relaxed text-muted-foreground" id={name + id}>
              {detail}
            </span>
          </label>
        ))}
      </div>
      {onboarding && (
        <p className="text-xs text-muted-foreground">
          Sharing starts only after you confirm in Compute. You can choose idle-only sharing and
          pause at any time.
        </p>
      )}
    </fieldset>
  );
}
