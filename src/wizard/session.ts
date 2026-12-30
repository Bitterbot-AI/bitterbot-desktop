import { randomUUID } from "node:crypto";
import {
  WizardCancelledError,
  type WizardProgress,
  type WizardPrompter,
  type WizardSectionInfo,
} from "./prompts.js";

export type WizardStepOption = {
  value: unknown;
  label: string;
  hint?: string;
};

export type WizardStep = {
  id: string;
  type: "note" | "select" | "text" | "confirm" | "multiselect" | "progress" | "action";
  title?: string;
  message?: string;
  options?: WizardStepOption[];
  initialValue?: unknown;
  placeholder?: string;
  sensitive?: boolean;
  executor?: "gateway" | "client";
  section?: WizardSectionInfo;
  data?: unknown;
};

export type WizardSessionStatus = "running" | "done" | "cancelled" | "error";

export type WizardNextResult = {
  done: boolean;
  step?: WizardStep;
  status: WizardSessionStatus;
  error?: string;
};

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class WizardSessionPrompter implements WizardPrompter {
  private currentSection: WizardSectionInfo | undefined;

  constructor(private session: WizardSession) {}
  get signal() {
    return this.session.signal;
  }

  section(info: WizardSectionInfo | null): void {
    this.currentSection = info ? { ...info } : undefined;
  }

  async intro(title: string): Promise<void> {
    await this.prompt({
      type: "note",
      title,
      message: "",
      executor: "client",
    });
  }

  async outro(message: string): Promise<void> {
    await this.prompt({
      type: "note",
      title: "Done",
      message,
      executor: "client",
    });
  }

  async note(message: string, title?: string, opts?: { data?: unknown }): Promise<void> {
    await this.prompt({
      type: "note",
      title,
      message,
      executor: "client",
      ...(opts?.data !== undefined ? { data: opts.data } : {}),
    });
  }

  async select<T>(params: {
    message: string;
    options: Array<{ value: T; label: string; hint?: string }>;
    initialValue?: T;
    data?: unknown;
  }): Promise<T> {
    const res = await this.prompt({
      type: "select",
      message: params.message,
      options: params.options.map((opt) => ({
        value: opt.value,
        label: opt.label,
        hint: opt.hint,
      })),
      initialValue: params.initialValue,
      executor: "client",
      ...(params.data !== undefined ? { data: params.data } : {}),
    });
    return res as T;
  }

  async multiselect<T>(params: {
    message: string;
    options: Array<{ value: T; label: string; hint?: string }>;
    initialValues?: T[];
  }): Promise<T[]> {
    const res = await this.prompt({
      type: "multiselect",
      message: params.message,
      options: params.options.map((opt) => ({
        value: opt.value,
        label: opt.label,
        hint: opt.hint,
      })),
      initialValue: params.initialValues,
      executor: "client",
    });
    return (Array.isArray(res) ? res : []) as T[];
  }

  async text(params: {
    message: string;
    initialValue?: string;
    placeholder?: string;
    validate?: (value: string) => string | undefined;
    sensitive?: boolean;
  }): Promise<string> {
    const res = await this.prompt({
      type: "text",
      message: params.message,
      initialValue: params.initialValue,
      placeholder: params.placeholder,
      executor: "client",
      ...(params.sensitive ? { sensitive: true } : {}),
    });
    const value =
      res === null || res === undefined
        ? ""
        : typeof res === "string"
          ? res
          : typeof res === "number" || typeof res === "boolean" || typeof res === "bigint"
            ? String(res)
            : "";
    const error = params.validate?.(value);
    if (error) {
      throw new Error(error);
    }
    return value;
  }

  async confirm(params: { message: string; initialValue?: boolean }): Promise<boolean> {
    const res = await this.prompt({
      type: "confirm",
      message: params.message,
      initialValue: params.initialValue,
      executor: "client",
    });
    return res === true;
  }

  progress(_label: string): WizardProgress {
    return {
      update: (_message) => {},
      stop: (_message) => {},
    };
  }

  private async prompt(step: Omit<WizardStep, "id">): Promise<unknown> {
    return await this.session.awaitAnswer({
      ...step,
      ...(this.currentSection ? { section: { ...this.currentSection } } : {}),
      id: randomUUID(),
    });
  }
}

function sameOptionValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Throws when a select/multiselect answer is not among the offered options. */
export function assertOfferedAnswer(step: WizardStep, value: unknown): void {
  const options = step.options ?? [];
  if (step.type === "select" && options.length > 0) {
    if (!options.some((o) => sameOptionValue(o.value, value))) {
      throw new Error("wizard: answer is not one of the offered options");
    }
  } else if (step.type === "multiselect" && options.length > 0) {
    const values = Array.isArray(value) ? value : [];
    if (
      !Array.isArray(value) ||
      !values.every((v) => options.some((o) => sameOptionValue(o.value, v)))
    ) {
      throw new Error("wizard: answer is not one of the offered options");
    }
  }
}

export class WizardSession {
  /**
   * Who may resume this session after a page reload (PLAN-56 Phase 4): a
   * setup token's hash, or "admin". Set by the wizard.start handler.
   */
  owner: string | undefined;
  /** Last time a client called next/answer (idle sessions are reaped). */
  lastActivityAt = Date.now();
  private currentStep: WizardStep | null = null;
  private pendingSteps = new Map<string, WizardStep>();
  private stepDeferred: Deferred<WizardStep | null> | null = null;
  private answerDeferred = new Map<string, Deferred<unknown>>();
  private readonly controller = new AbortController();
  get signal() {
    return this.controller.signal;
  }
  private status: WizardSessionStatus = "running";
  private error: string | undefined;

  constructor(private runner: (prompter: WizardPrompter) => Promise<void>) {
    const prompter = new WizardSessionPrompter(this);
    void this.run(prompter);
  }

  touch(now = Date.now()): void {
    this.lastActivityAt = now;
  }

  async next(): Promise<WizardNextResult> {
    this.touch();
    if (this.currentStep) {
      return { done: false, step: this.currentStep, status: this.status };
    }
    if (this.status !== "running") {
      return { done: true, status: this.status, error: this.error };
    }
    if (!this.stepDeferred) {
      this.stepDeferred = createDeferred();
    }
    const step = await this.stepDeferred.promise;
    if (step) {
      return { done: false, step, status: this.status };
    }
    return { done: true, status: this.status, error: this.error };
  }

  async answer(stepId: string, value: unknown): Promise<void> {
    const deferred = this.answerDeferred.get(stepId);
    if (!deferred) {
      throw new Error("wizard: no pending step");
    }
    this.touch();
    // A select answer must be one of the options this step offered (a
    // client cannot smuggle in a value the step never showed).
    const step = this.pendingSteps.get(stepId);
    if (step) {
      assertOfferedAnswer(step, value);
    }
    this.pendingSteps.delete(stepId);
    this.answerDeferred.delete(stepId);
    this.currentStep = null;
    deferred.resolve(value);
  }

  cancel() {
    if (this.status !== "running") {
      return;
    }
    this.controller.abort();
    this.status = "cancelled";
    this.error = "cancelled";
    this.currentStep = null;
    for (const [, deferred] of this.answerDeferred) {
      deferred.reject(new WizardCancelledError());
    }
    this.answerDeferred.clear();
    this.pendingSteps.clear();
    this.resolveStep(null);
  }

  pushStep(step: WizardStep) {
    this.currentStep = step;
    this.resolveStep(step);
  }

  private async run(prompter: WizardPrompter) {
    try {
      await this.runner(prompter);
      this.status = "done";
    } catch (err) {
      if (err instanceof WizardCancelledError) {
        this.status = "cancelled";
        this.error = err.message;
      } else {
        this.status = "error";
        this.error = String(err);
      }
    } finally {
      this.resolveStep(null);
    }
  }

  async awaitAnswer(step: WizardStep): Promise<unknown> {
    if (this.status !== "running") {
      if (this.status === "cancelled") throw new WizardCancelledError();
      throw new Error("wizard: session not running");
    }
    this.pushStep(step);
    const deferred = createDeferred<unknown>();
    this.answerDeferred.set(step.id, deferred);
    this.pendingSteps.set(step.id, step);
    return await deferred.promise;
  }

  private resolveStep(step: WizardStep | null) {
    if (!this.stepDeferred) {
      return;
    }
    const deferred = this.stepDeferred;
    this.stepDeferred = null;
    deferred.resolve(step);
  }

  /** A restart during a step can drop the final RPC and leave setup half committed.
   * Idle wizards waiting for a person must never hold up a gateway restart. */
  isAdvancing(): boolean {
    return this.status === "running" && this.currentStep === null;
  }

  getStatus(): WizardSessionStatus {
    return this.status;
  }

  getError(): string | undefined {
    return this.error;
  }
}
