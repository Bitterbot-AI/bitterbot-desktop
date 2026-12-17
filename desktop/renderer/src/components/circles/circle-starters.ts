export interface CircleStarter {
  id: "project" | "research" | "study";
  name: string;
  description: string;
  cardTitle: string;
  cardType: "note" | "study";
  text: string;
}

/** Starters use existing canvas cards; they do not schedule work or enable agents. */
export const CIRCLE_STARTERS: readonly CircleStarter[] = [
  {
    id: "project",
    name: "Project sprint",
    description: "Agree on the outcome, divide the work, and keep a shared record.",
    cardTitle: "Sprint brief",
    cardType: "note",
    text: "## Outcome\nWhat will we deliver, and by when?\n\n## Work and owners\n- [ ] First task — owner\n- [ ] Second task — owner\n\n## Evidence of completion\nLinks, checks, or deliverables that show the work is done.\n\n## Next time\nWhat worked? What should we reuse or change?",
  },
  {
    id: "research",
    name: "Research brief",
    description: "Bring sources together and turn open questions into a decision.",
    cardTitle: "Research brief",
    cardType: "note",
    text: "## Question\nWhat decision will this research help us make?\n\n## Sources and findings\nAdd a source link, its date, and what it supports.\n\n## Uncertainties\nWhat is still unknown or disputed?\n\n## Recommendation\nWhat should we do, and what evidence would change our minds?\n\n## Follow-up\nWho will check the outcome, and when?",
  },
  {
    id: "study",
    name: "Study group",
    description: "Build a guide together, contribute sections, and practise recall.",
    cardTitle: "Shared study guide",
    cardType: "study",
    text: "Key concepts\nWorked examples\nQuestions to practise\nCommon mistakes",
  },
];
