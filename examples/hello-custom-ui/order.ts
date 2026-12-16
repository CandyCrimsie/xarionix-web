export function order<T extends { name: string }>(values: T[]) {
  return values.slice().sort((a, b) => a.name.localeCompare(b.name));
}
