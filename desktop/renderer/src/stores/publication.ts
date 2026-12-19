import { create } from "zustand";
export type PublicationPreview = {
  name: string;
  circleId: string;
  target: string;
  text: string;
  members: Array<{ key: string; name: string | null; you: boolean }>;
  references: string[];
  handoff?: boolean;
  edited: boolean;
  removedLines: number;
  expires: number;
  token: string;
};
type Pending = { preview: PublicationPreview; finish: (decision: boolean) => void };
export const usePublication = create<{ pending: Pending | null }>(() => ({ pending: null }));
export function reviewPublication(preview: PublicationPreview) {
  return new Promise<boolean>((resolve) => {
    usePublication.getState().pending?.finish(false);
    const pending = {
      preview,
      finish(decision: boolean) {
        if (usePublication.getState().pending !== pending) return;
        usePublication.setState({ pending: null });
        resolve(decision && Date.now() < preview.expires);
      },
    };
    usePublication.setState({ pending });
  });
}

export function verifyAudience(preview: PublicationPreview, reviewedAudience?: readonly string[]) {
  if (
    reviewedAudience &&
    JSON.stringify(preview.members.map((m) => m.key).toSorted()) !==
      JSON.stringify(reviewedAudience.toSorted())
  ) {
    throw new Error("The membership changed. Refresh the circle and review the audience again.");
  }
}
