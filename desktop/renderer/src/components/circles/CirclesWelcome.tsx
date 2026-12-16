import { ArrowRight, BookOpen, ClipboardList, Search, Users } from "lucide-react";
import { Button } from "../ui/button";
import { CIRCLE_STARTERS, type CircleStarter } from "./circle-starters";

const icons = { project: ClipboardList, research: Search, study: BookOpen };

export function CirclesWelcome({
  onStart,
  onJoin,
}: {
  onStart: (starter: CircleStarter) => void;
  onJoin: () => void;
}) {
  return (
    <section className="flex-1 min-w-0 overflow-y-auto p-6 sm:p-10">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center gap-8 py-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-circle-you">
            <Users className="size-4" aria-hidden="true" /> Circles
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">Make progress together.</h1>
          <p className="max-w-xl text-muted-foreground">
            A shared place for your group and its agents. Keep the conversation, decisions, and
            useful work together. Start on your own, then invite people when you are ready.
          </p>
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          {CIRCLE_STARTERS.map((starter) => {
            const Icon = icons[starter.id];
            return (
              <button
                key={starter.id}
                type="button"
                onClick={() => onStart(starter)}
                className="group flex flex-col items-start gap-3 rounded-xl border bg-card p-5 text-left transition-colors hover:border-circle-you/50 hover:bg-circle-you-soft/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-circle-you"
              >
                <Icon className="size-5 text-circle-you" aria-hidden="true" />
                <span className="font-semibold">{starter.name}</span>
                <span className="flex-1 text-sm text-muted-foreground">{starter.description}</span>
                <span className="flex items-center gap-2 text-sm font-medium text-circle-you">
                  Set up circle <ArrowRight className="size-4" aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-5">
          <p className="max-w-md text-sm text-muted-foreground">
            Each starter adds an editable canvas card. Ask your agent for help when you need it;
            review its drafts before sharing them.
          </p>
          <Button variant="outline" onClick={onJoin}>
            Have an invite?
          </Button>
        </div>
      </div>
    </section>
  );
}
