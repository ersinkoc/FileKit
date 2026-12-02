/**
 * Merge options over defaults, skipping options that are `undefined`: a
 * component that forwards its props (`{ maxWidth: props.maxWidth, ... }`) must
 * get the default for a prop it was not given, not `undefined`.
 */
export function withDefaults<T extends object>(defaults: Required<T>, options: T): Required<T> {
  const merged = { ...defaults }
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined) (merged as Record<string, unknown>)[key] = value
  }
  return merged
}
