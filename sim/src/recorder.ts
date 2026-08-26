// Observation surfaces for every sim command: state changes, emitted events,
// and external calls — the exact shape the golden fixtures assert on.

export interface StateChange {
  entity: string;
  field: string;
  from: unknown;
  to: unknown;
}

export type SimEvent = { type: string } & Record<string, unknown>;

export type ExternalCall = Record<string, unknown>;

export interface CommandOutcome<R = unknown> {
  result: R;
  stateChanges: StateChange[];
  events: SimEvent[];
  externalCalls: ExternalCall[];
}

function deepClone<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  return JSON.parse(JSON.stringify(v)) as T;
}

export class Recorder {
  readonly stateChanges: StateChange[] = [];
  readonly events: SimEvent[] = [];
  readonly externalCalls: ExternalCall[] = [];

  change(entity: string, field: string, from: unknown, to: unknown): void {
    this.stateChanges.push({ entity, field, from: deepClone(from), to: deepClone(to) });
  }

  emit(event: SimEvent): void {
    this.events.push(deepClone(event));
  }

  external(call: ExternalCall): void {
    this.externalCalls.push(deepClone(call));
  }

  outcome<R>(result: R): CommandOutcome<R> {
    return {
      result,
      stateChanges: this.stateChanges,
      events: this.events,
      externalCalls: this.externalCalls,
    };
  }
}
