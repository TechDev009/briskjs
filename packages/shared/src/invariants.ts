export class EngineInvariantError extends Error {
  public override readonly name: string = "EngineInvariantError";
}

export function assertNever(value: never, context = "Unexpected value"): never {
  throw new EngineInvariantError(`${context}: ${String(value)}`);
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new EngineInvariantError(message);
  }
}
