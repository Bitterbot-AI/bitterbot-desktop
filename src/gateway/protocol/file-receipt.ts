export type FileReceipt = {
  id: string;
  action: "save" | "restore" | "unchanged";
  before: string;
  revision: string;
  at: number;
  retained: boolean;
  bytes: number;
};
export type FileVersion = FileReceipt & { content: string };
