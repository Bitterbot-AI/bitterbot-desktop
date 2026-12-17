import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/globals.css";

import { watchDraftRecovery } from "./stores/draft-recovery";
import { watchConversationOwner } from "./stores/reset-conversations";
watchConversationOwner();
watchDraftRecovery();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
